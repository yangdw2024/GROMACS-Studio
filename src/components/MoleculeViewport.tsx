import React, { useEffect, useMemo, useRef, useState } from "react";
import { Box, Eye, Layers, RotateCcw } from "lucide-react";
import type { GroPreview, Language } from "../types/gromacs";

interface MoleculeViewportProps {
  preview: GroPreview | null;
  lang: Language;
  zSliceRatio: number;
  onZSliceChange?: (val: number) => void;
}

export const MoleculeViewport: React.FC<MoleculeViewportProps> = ({
  preview,
  lang,
  zSliceRatio,
  onZSliceChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [backend, setBackend] = useState<"WebGPU" | "Canvas3D">("Canvas3D");
  const [yaw, setYaw] = useState(0.65);
  const [pitch, setPitch] = useState(0.45);
  const [zoom, setZoom] = useState(1.0);
  const [showSolvent, setShowSolvent] = useState(true);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const gpuRef = useRef<{
    device: GPUDevice;
    context: GPUCanvasContext;
    pipeline: GPURenderPipeline;
    uniformBuf: GPUBuffer;
    bindGroup: GPUBindGroup;
    format: GPUTextureFormat;
  } | null>(null);

  const filteredAtoms = useMemo(() => {
    if (!preview) return [];
    return showSolvent
      ? preview.atoms
      : preview.atoms.filter((a) => !["SOL", "HOH", "WAT", "TIP3"].includes(a.res_name.toUpperCase()));
  }, [preview, showSolvent]);

  // Detect WebGPU & initialize WGSL pipeline if supported
  useEffect(() => {
    let cancelled = false;
    async function initWebGpu() {
      const navGpu = (navigator as Navigator & { gpu?: GPU }).gpu;
      const canvas = canvasRef.current;
      if (!navGpu || !canvas) return;
      try {
        const adapter = await navGpu.requestAdapter();
        if (!adapter || cancelled) return;
        const device = await adapter.requestDevice();
        if (cancelled) return;
        const context = canvas.getContext("webgpu");
        if (!context) return;

        const format = navGpu.getPreferredCanvasFormat();
        context.configure({ device, format, alphaMode: "premultiplied" });

        const wgsl = `
          struct Uniforms {
            center: vec4<f32>,
            rot: vec4<f32>, // cosYaw, sinYaw, cosPitch, sinPitch
            params: vec4<f32>, // scale, aspect, zSliceWorld, boxZ
          };
          @group(0) @binding(0) var<uniform> u: Uniforms;

          struct VsOut {
            @builtin(position) pos: vec4<f32>,
            @location(0) color: vec3<f32>,
            @location(1) uv: vec2<f32>,
          };

          @vertex
          fn vs_main(
            @builtin(vertex_index) vid: u32,
            @location(0) atomPos: vec3<f32>,
            @location(1) atomColor: vec3<f32>
          ) -> VsOut {
            var corners = array<vec2<f32>, 6>(
              vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(-1.0, 1.0),
              vec2<f32>(-1.0, 1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0)
            );
            let p = atomPos - u.center.xyz;
            let cy = u.rot.x; let sy = u.rot.y;
            let cp = u.rot.z; let sp = u.rot.w;
            let x1 = p.x * cy - p.y * sy;
            let y1 = p.x * sy + p.y * cy;
            let y2 = y1 * cp - p.z * sp;
            let z2 = y1 * sp + p.z * cp;

            let depth = max(0.35, 1.0 + z2 * 0.03);
            let ndcX = (x1 * u.params.x) / (u.params.y * depth);
            let ndcY = (y2 * u.params.x) / depth;
            let size = 0.016 / depth;
            let c = corners[vid];

            var out: VsOut;
            out.pos = vec4<f32>(ndcX + c.x * size / u.params.y, ndcY + c.y * size, clamp(0.5 - z2 * 0.02, 0.01, 0.99), 1.0);
            let highlight = select(1.0, 1.35, atomPos.z >= u.params.z);
            out.color = atomColor * highlight;
            out.uv = c;
            return out;
          }

          @fragment
          fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
            let r2 = dot(in.uv, in.uv);
            if (r2 > 1.0) { discard; }
            let shade = 0.6 + 0.4 * sqrt(1.0 - r2);
            return vec4<f32>(in.color * shade, 0.92);
          }
        `;

        const module = device.createShaderModule({ code: wgsl });
        const pipeline = device.createRenderPipeline({
          layout: "auto",
          vertex: {
            module,
            entryPoint: "vs_main",
            buffers: [
              {
                arrayStride: 24,
                stepMode: "instance",
                attributes: [
                  { shaderLocation: 0, offset: 0, format: "float32x3" },
                  { shaderLocation: 1, offset: 12, format: "float32x3" },
                ],
              },
            ],
          },
          fragment: {
            module,
            entryPoint: "fs_main",
            targets: [{ format }],
          },
          primitive: { topology: "triangle-list" },
          depthStencil: {
            depthWriteEnabled: true,
            depthCompare: "less",
            format: "depth24plus",
          },
        });

        const uniformBuf = device.createBuffer({
          size: 48,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        const bindGroup = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: uniformBuf } }],
        });

        gpuRef.current = { device, context, pipeline, uniformBuf, bindGroup, format };
        setBackend("WebGPU");
      } catch {
        setBackend("Canvas3D");
      }
    }
    initWebGpu();
    return () => {
      cancelled = true;
    };
  }, []);

  // Render loop for WebGPU or Canvas3D fallback
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !preview) return;

    const w = canvas.clientWidth || 360;
    const h = canvas.clientHeight || 260;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);

    const cx = preview.box_dims[0] * 0.5;
    const cy = preview.box_dims[1] * 0.5;
    const cz = preview.box_dims[2] * 0.5;
    const maxDim = Math.max(preview.box_dims[0], preview.box_dims[1], preview.box_dims[2], 1);
    const zSliceWorld = preview.z_min + (preview.z_max - preview.z_min) * zSliceRatio;

    if (backend === "WebGPU" && gpuRef.current && filteredAtoms.length > 0) {
      const { device, context, pipeline, uniformBuf, bindGroup } = gpuRef.current;
      const uniforms = new Float32Array([
        cx,
        cy,
        cz,
        0,
        Math.cos(yaw),
        Math.sin(yaw),
        Math.cos(pitch),
        Math.sin(pitch),
        (1.35 * zoom) / maxDim,
        w / Math.max(h, 1),
        zSliceWorld,
        preview.box_dims[2],
      ]);
      device.queue.writeBuffer(uniformBuf, 0, uniforms);

      const instData = new Float32Array(filteredAtoms.length * 6);
      for (let i = 0; i < filteredAtoms.length; i++) {
        const a = filteredAtoms[i];
        const base = i * 6;
        instData[base] = a.x;
        instData[base + 1] = a.y;
        instData[base + 2] = a.z;
        const isSolv = ["SOL", "HOH", "WAT", "TIP3"].includes(a.res_name.toUpperCase());
        if (isSolv) {
          instData[base + 3] = 0.22;
          instData[base + 4] = 0.68;
          instData[base + 5] = 0.98;
        } else if (a.res_name.toUpperCase() === "LIG") {
          instData[base + 3] = 0.96;
          instData[base + 4] = 0.68;
          instData[base + 5] = 0.22;
        } else {
          instData[base + 3] = 0.22;
          instData[base + 4] = 0.85;
          instData[base + 5] = 0.58;
        }
      }

      const instBuf = device.createBuffer({
        size: Math.max(24, instData.byteLength),
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(instBuf, 0, instData);

      const depthTex = device.createTexture({
        size: [canvas.width, canvas.height],
        format: "depth24plus",
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });

      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: context.getCurrentTexture().createView(),
            clearValue: { r: 0.04, g: 0.06, b: 0.11, a: 1.0 },
            loadOp: "clear",
            storeOp: "store",
          },
        ],
        depthStencilAttachment: {
          view: depthTex.createView(),
          depthClearValue: 1.0,
          depthLoadOp: "clear",
          depthStoreOp: "store",
        },
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.setVertexBuffer(0, instBuf);
      pass.draw(6, filteredAtoms.length, 0, 0);
      pass.end();
      device.queue.submit([encoder.finish()]);
      return;
    }

    // Canvas 2D Isometric 3D Fallback
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#090f1d";
    ctx.fillRect(0, 0, w, h);

    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const scale = (Math.min(w, h) * 0.62 * zoom) / maxDim;

    const project = (x: number, y: number, z: number) => {
      const dx = x - cx;
      const dy = y - cy;
      const dz = z - cz;
      const x1 = dx * cosY - dy * sinY;
      const y1 = dx * sinY + dy * cosY;
      const y2 = y1 * cosP - dz * sinP;
      const z2 = y1 * sinP + dz * cosP;
      return {
        sx: w / 2 + x1 * scale,
        sy: h / 2 - y2 * scale,
        depth: z2,
      };
    };

    // Draw simulation box wireframe
    const [bx, by, bz] = preview.box_dims;
    const corners = [
      [0, 0, 0],
      [bx, 0, 0],
      [bx, by, 0],
      [0, by, 0],
      [0, 0, bz],
      [bx, 0, bz],
      [bx, by, bz],
      [0, by, bz],
    ].map(([x, y, z]) => project(x, y, z));

    const edges = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
    ctx.lineWidth = 1;
    for (const [i, j] of edges) {
      ctx.beginPath();
      ctx.moveTo(corners[i].sx, corners[i].sy);
      ctx.lineTo(corners[j].sx, corners[j].sy);
      ctx.stroke();
    }

    // Draw SA Z-slice plane
    const zp = [
      project(0, 0, zSliceWorld),
      project(bx, 0, zSliceWorld),
      project(bx, by, zSliceWorld),
      project(0, by, zSliceWorld),
    ];
    ctx.fillStyle = "rgba(244, 63, 94, 0.14)";
    ctx.strokeStyle = "rgba(244, 63, 94, 0.7)";
    ctx.beginPath();
    ctx.moveTo(zp[0].sx, zp[0].sy);
    ctx.lineTo(zp[1].sx, zp[1].sy);
    ctx.lineTo(zp[2].sx, zp[2].sy);
    ctx.lineTo(zp[3].sx, zp[3].sy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Depth-sorted atoms
    const projected = filteredAtoms
      .map((a) => ({ a, ...project(a.x, a.y, a.z) }))
      .sort((u, v) => u.depth - v.depth);

    for (const p of projected) {
      const isSolv = ["SOL", "HOH", "WAT", "TIP3"].includes(p.a.res_name.toUpperCase());
      const aboveSlice = p.a.z >= zSliceWorld;
      if (isSolv) {
        ctx.fillStyle = aboveSlice ? "rgba(56, 189, 248, 0.9)" : "rgba(56, 189, 248, 0.45)";
      } else if (p.a.res_name.toUpperCase() === "LIG") {
        ctx.fillStyle = "rgba(251, 191, 36, 0.95)";
      } else {
        ctx.fillStyle = "rgba(52, 211, 153, 0.92)";
      }
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, isSolv ? 2.2 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [preview, filteredAtoms, backend, yaw, pitch, zoom, zSliceRatio]);

  return (
    <div
      className="flex flex-col rounded-xl overflow-hidden"
      style={{
        backgroundColor: "var(--bg-panel)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      <div
        className="flex items-center justify-between px-3 py-2"
        style={{
          backgroundColor: "var(--bg-subtle)",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <div
          className="flex items-center gap-2 text-xs font-medium"
          style={{ color: "var(--text-primary)" }}
        >
          <Box className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
          <span>{lang === "zh" ? "3D 分子与 Z-切片视口" : "3D Molecule & Z-Slice"}</span>
          <span
            className="px-1.5 py-0.5 rounded text-[10px] font-mono"
            style={{
              backgroundColor: backend === "WebGPU" ? "var(--ok-soft)" : "var(--accent-soft)",
              color: backend === "WebGPU" ? "var(--ok)" : "var(--accent)",
              border: `1px solid ${backend === "WebGPU" ? "var(--ok)" : "var(--accent-border)"}`,
            }}
          >
            {backend}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowSolvent((s) => !s)}
            className="gmx-btn gmx-btn-sm"
            style={
              showSolvent
                ? {
                    backgroundColor: "var(--accent-soft)",
                    borderColor: "var(--accent)",
                    color: "var(--accent)",
                  }
                : undefined
            }
            title={lang === "zh" ? "显示/隐藏溶剂分子" : "Toggle Solvent"}
          >
            <Eye className="w-3 h-3" />
            SOL
          </button>
          <button
            type="button"
            onClick={() => {
              setYaw(0.65);
              setPitch(0.45);
              setZoom(1.0);
            }}
            className="p-1 rounded hover:bg-[var(--bg-hover)]"
            style={{ color: "var(--text-secondary)" }}
            title={lang === "zh" ? "重置视角" : "Reset Camera"}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div
        className="relative h-56 w-full cursor-grab active:cursor-grabbing select-none"
        onMouseDown={(e) => {
          dragRef.current = { x: e.clientX, y: e.clientY };
        }}
        onMouseMove={(e) => {
          if (!dragRef.current) return;
          const dx = e.clientX - dragRef.current.x;
          const dy = e.clientY - dragRef.current.y;
          dragRef.current = { x: e.clientX, y: e.clientY };
          setYaw((v) => v + dx * 0.01);
          setPitch((v) => Math.max(-1.4, Math.min(1.4, v + dy * 0.01)));
        }}
        onMouseUp={() => {
          dragRef.current = null;
        }}
        onMouseLeave={() => {
          dragRef.current = null;
        }}
        onWheel={(e) => {
          e.preventDefault();
          setZoom((z) => Math.max(0.4, Math.min(3.0, z - e.deltaY * 0.001)));
        }}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
        {preview && (
          <div
            className="pointer-events-none absolute bottom-2 left-2 right-2 flex items-center justify-between text-[10px] font-mono px-2 py-1 rounded"
            style={{
              backgroundColor: "rgba(15, 23, 42, 0.78)",
              color: "#e2e8f0",
              border: "1px solid rgba(148, 163, 184, 0.25)",
            }}
          >
            <span>
              {preview.total_atoms} atoms · Box {preview.box_dims.map((d) => d.toFixed(2)).join("×")} nm
            </span>
            <span style={{ color: "#fda4af" }}>
              Z-cut: {(preview.z_min + (preview.z_max - preview.z_min) * zSliceRatio).toFixed(2)} nm
            </span>
          </div>
        )}
      </div>

      {onZSliceChange && (
        <div
          className="px-3 py-2 flex items-center gap-2 text-xs"
          style={{
            backgroundColor: "var(--bg-subtle)",
            borderTop: "1px solid var(--border-subtle)",
          }}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--danger)" }} />
          <span className="whitespace-nowrap" style={{ color: "var(--text-secondary)" }}>
            {lang === "zh" ? "SA Z-切片:" : "Z-Slice:"}
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={zSliceRatio}
            onChange={(e) => onZSliceChange(parseFloat(e.target.value))}
            className="w-full accent-rose-500"
          />
          <span
            className="font-mono text-[11px] w-10 text-right"
            style={{ color: "var(--text-primary)" }}
          >
            {Math.round(zSliceRatio * 100)}%
          </span>
        </div>
      )}
    </div>
  );
};
