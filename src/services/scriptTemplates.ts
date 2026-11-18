export type ScriptType = "PowerShell (.ps1)" | "Batch (.bat)" | "Shell 命令";

export interface TemplateMeta {
  key: string;
  nameZh: string;
  nameEn: string;
  category: "basic" | "analysis" | "advanced";
}

export const TEMPLATE_LIST: TemplateMeta[] = [
  { key: "em", nameZh: "能量最小化", nameEn: "Energy Minimization", category: "basic" },
  { key: "full_md", nameZh: "完整MD流程", nameEn: "Full MD Pipeline", category: "basic" },
  { key: "nvt", nameZh: "NVT 平衡", nameEn: "NVT Equilibration", category: "basic" },
  { key: "npt", nameZh: "NPT 平衡", nameEn: "NPT Equilibration", category: "basic" },
  { key: "md", nameZh: "生产 MD", nameEn: "Production MD", category: "basic" },

  { key: "rmsd", nameZh: "RMSD分析", nameEn: "RMSD Analysis", category: "analysis" },
  { key: "rdf", nameZh: "RDF分析", nameEn: "RDF Analysis", category: "analysis" },
  { key: "hbond", nameZh: "氢键分析", nameEn: "H-Bond Analysis", category: "analysis" },
  { key: "sasa", nameZh: "SASA分析", nameEn: "SASA Analysis", category: "analysis" },
  { key: "pca", nameZh: "PCA分析", nameEn: "PCA Analysis", category: "analysis" },

  { key: "clffcl_em_npt", nameZh: "ClFFCl EM+NPT", nameEn: "ClFFCl EM+NPT", category: "advanced" },
  { key: "clffcl_sa", nameZh: "ClFFCl SA蒸发", nameEn: "ClFFCl SA Evaporation", category: "advanced" },
  { key: "clffcl_md1", nameZh: "ClFFCl MD-1", nameEn: "ClFFCl MD-1", category: "advanced" },
  { key: "clffcl_evapdio", nameZh: "ClFFCl evapDIO", nameEn: "ClFFCl evapDIO", category: "advanced" },
];

export function getScriptTemplate(scriptType: ScriptType, key: string, gmxBin = "gmx"): string {
  const isPs = scriptType.includes("PowerShell");
  const isBat = scriptType.includes("Batch");

  if (isPs) {
    switch (key) {
      case "em":
        return `# 能量最小化脚本模板 (PowerShell)
$GMX = "${gmxBin}"
Set-Location $PSScriptRoot

# 1. 生成拓扑 (如果已有topol.top可跳过)
# & $GMX pdb2gmx -f protein.pdb -o protein.gro -p topol.top -ff amber99sb-ildn -water tip3p -ignh

# 2. 构建模拟盒子
& $GMX editconf -f protein.gro -o protein_box.gro -c -d 1.0 -bt cubic

# 3. 填充溶剂水分子
& $GMX solvate -cp protein_box.gro -o protein_solv.gro -p topol.top

# 4. grompp 预处理并执行能量最小化
& $GMX grompp -f em.mdp -c protein_solv.gro -p topol.top -o em.tpr -maxwarn 0
if ($LASTEXITCODE -ne 0) { Write-Error "grompp 校验失败，请检查 -maxwarn 与拓扑"; exit 1 }

& $GMX mdrun -deffnm em -v
Write-Host "能量最小化完成!" -ForegroundColor Green
`;

      case "full_md":
        return `# 完整MD流程脚本模板 (EM -> NVT -> NPT -> MD)
$GMX = "${gmxBin}"
Set-Location $PSScriptRoot

$steps = @(
    @{name='EM';  mdp='em.mdp';  prev='protein_solv.gro'; out='em';  with_r=$false},
    @{name='NVT'; mdp='nvt.mdp'; prev='em.gro';           out='nvt'; with_r=$true},
    @{name='NPT'; mdp='npt.mdp'; prev='nvt.gro';          out='npt'; with_r=$true},
    @{name='MD';  mdp='md.mdp';  prev='npt.gro';          out='md';  with_r=$true}
)

foreach ($s in $steps) {
    Write-Host "==== 运行 $($s.name) ====" -ForegroundColor Cyan
    if ($s.with_r) {
        & $GMX grompp -f $s.mdp -c $s.prev -r $s.prev -p topol.top -o "$($s.out).tpr" -maxwarn 0
    } else {
        & $GMX grompp -f $s.mdp -c $s.prev -p topol.top -o "$($s.out).tpr" -maxwarn 0
    }
    if ($LASTEXITCODE -ne 0) { Write-Error "$($s.name) grompp 失败"; exit 1 }
    & $GMX mdrun -deffnm $s.out -v
    if ($LASTEXITCODE -ne 0) { Write-Error "$($s.name) mdrun 失败"; exit 1 }
    Write-Host "$($s.name) 完成" -ForegroundColor Green
}

Write-Host "所有MD阶段全部顺利完成!" -ForegroundColor Green
`;

      case "clffcl_em_npt":
        return `# ClFFCl EM+NPT流程模板 (PowerShell)
# 流程: EM-1 (steep) -> EM-2 (cg) -> NPT-1 (1ns) -> NPT-2 (2ns)
$GMX = "${gmxBin}"
Set-Location $PSScriptRoot

Write-Host "==== Step 1: 运行 EM-1 (steep) ====" -ForegroundColor Cyan
& $GMX grompp -f ydw-em_01.mdp -c ydw-PM6-ClFFCl.pdb -p p4PM6-ClFFCl-mix.top -o ClFFCl_em1.tpr -maxwarn 0
if ($LASTEXITCODE -ne 0) { Write-Error "EM-1 grompp 失败"; exit 1 }
& $GMX mdrun -v -deffnm ClFFCl_em1 -nt 6 -pin on -nb gpu -pme cpu

Write-Host "==== Step 2: 运行 EM-2 (cg) ====" -ForegroundColor Cyan
& $GMX grompp -f ydw-em_02.mdp -c ClFFCl_em1.gro -p p4PM6-ClFFCl-mix.top -o ClFFCl_em2.tpr -maxwarn 0
& $GMX mdrun -v -deffnm ClFFCl_em2 -nt 6 -pin on -nb gpu -pme cpu

Write-Host "==== Step 3: NPT 平衡 1 (1ns) ====" -ForegroundColor Cyan
& $GMX grompp -f ydw-npt_01.mdp -c ClFFCl_em2.gro -p p4PM6-ClFFCl-mix.top -o ClFFCl_npt1.tpr -maxwarn 0
& $GMX mdrun -v -deffnm ClFFCl_npt1 -nt 6 -pin on -gpu_id 0 -nb gpu -pme gpu -bonded gpu -update gpu

Write-Host "==== Step 4: NPT 平衡 2 (2ns) ====" -ForegroundColor Cyan
& $GMX grompp -f ydw-npt_02.mdp -c ClFFCl_npt1.gro -p p4PM6-ClFFCl-mix.top -o ClFFCl_npt2.tpr -maxwarn 0
& $GMX mdrun -v -deffnm ClFFCl_npt2 -nt 6 -pin on -gpu_id 0 -nb gpu -pme gpu -bonded gpu -update gpu

Write-Host "ClFFCl EM+NPT 流程全部完成!" -ForegroundColor Green
`;

      case "clffcl_sa":
        return `# ClFFCl SA溶剂蒸发成膜循环 (PowerShell)
# 流程: 空间Z轴最高处逐轮删除CF溶剂分子，每轮运行10ps NPT
$GMX = "${gmxBin}"
Set-Location $PSScriptRoot

$inputGro = "ClFFCl_npt2.gro"
$topFile = "p4PM6-ClFFCl-mix.top"
$mdpFile = "ydw-npt-sa.mdp"
$prefix = "ClFFCl_sa"
$loops = 50
$deleteNum = 100

Copy-Item $inputGro "\${prefix}_work.gro" -Force
Copy-Item $topFile "\${prefix}_work.top" -Force

for ($i = 1; $i -le $loops; $i++) {
    Write-Host "==== SA 溶剂蒸发 第 $i/$loops 轮 ====" -ForegroundColor Cyan
    $newGro = "\${prefix}_new.gro"
    $newTop = "\${prefix}_new.top"

    # 执行空间真实 Z 坐标最高 (z_top) 溶剂分子删除
    gmx-studio-sa-delete --gro "\${prefix}_work.gro" --top "\${prefix}_work.top" --solvent CF --count $deleteNum --strategy z_top --out-gro $newGro --out-top $newTop

    Move-Item $newGro "\${prefix}_work.gro" -Force
    Move-Item $newTop "\${prefix}_work.top" -Force

    & $GMX grompp -f $mdpFile -c "\${prefix}_work.gro" -p "\${prefix}_work.top" -o "\${prefix}_$i.tpr" -maxwarn 0
    if ($LASTEXITCODE -ne 0) { Write-Error "SA 第 $i 轮 grompp 失败"; exit 1 }

    & $GMX mdrun -v -deffnm "\${prefix}_$i" -nt 6 -nb gpu -pme gpu -update gpu
    Copy-Item "\${prefix}_$i.gro" "\${prefix}_work.gro" -Force
}
Write-Host "SA 溶剂蒸发成膜全部循环完成!" -ForegroundColor Green
`;

      case "clffcl_evapdio":
        return `# ClFFCl evapDIO 连续蒸发添加剂流程模板 (PowerShell)
$GMX = "${gmxBin}"
Set-Location $PSScriptRoot

$inputGro = "ClFFCl_md.gro"
$inputTop = "ClFFCl_sa_current.top"
$mdpFile = "ydw-evapDIO.mdp"
$prefix = "ClFFCl_evapDIO"

Write-Host "==== Step 1: 删除 DIO 添加剂 ====" -ForegroundColor Cyan
gmx-studio-sa-delete --gro $inputGro --top $inputTop --solvent DIO --strategy z_top --out-gro "\${prefix}_DA.gro" --out-top "\${prefix}.top"

Write-Host "==== Step 2: 1ns NPT 平衡 ====" -ForegroundColor Cyan
& $GMX grompp -f $mdpFile -c "\${prefix}_DA.gro" -p "\${prefix}.top" -o "\${prefix}.tpr" -maxwarn 0
& $GMX mdrun -v -deffnm $prefix -nt 6 -pin on -nb gpu -pme gpu -bonded gpu -update gpu

Write-Host "==== Step 3: 退火过程 ====" -ForegroundColor Cyan
& $GMX grompp -f ydw-ta.mdp -c "\${prefix}.gro" -p "\${prefix}.top" -o "\${prefix}_anneal.tpr" -maxwarn 0
& $GMX mdrun -v -deffnm "\${prefix}_anneal" -nt 6 -pin on -nb gpu -pme gpu -update gpu

Write-Host "evapDIO+退火+MD2流程全部完成!" -ForegroundColor Green
`;

      case "rmsd":
        return `# RMSD / RMSF 分析脚本模板 (PowerShell)
$GMX = "${gmxBin}"
Set-Location $PSScriptRoot

# 1. 轨迹拟合 (消除整体平动与转动)
Write-Output "4" | & $GMX trjconv -s md.tpr -f md.xtc -o md_fit.xtc -fit rot+trans

# 2. 计算骨架 RMSD (单位: ns)
Write-Output "4 4" | & $GMX rms -s md.tpr -f md_fit.xtc -o rmsd.xvg -tu ns

# 3. 计算残基 RMSF
Write-Output "3" | & $GMX rmsf -s md.tpr -f md_fit.xtc -o rmsf.xvg -res

Write-Host "RMSD/RMSF 分析已完成，可在分析标签页中直接绘图查看!" -ForegroundColor Green
`;

      case "rdf":
        return `# 径向分布函数 (RDF) 分析模板 (PowerShell)
$GMX = "${gmxBin}"
Set-Location $PSScriptRoot
Write-Output "1 1" | & $GMX rdf -s md.tpr -f md.xtc -o rdf.xvg -bin 0.02
Write-Host "RDF 计算完成!" -ForegroundColor Green
`;

      case "hbond":
        return `# 氢键分析 (H-Bond) 模板 (PowerShell)
$GMX = "${gmxBin}"
Set-Location $PSScriptRoot
Write-Output "1 1" | & $GMX hbond -s md.tpr -f md.xtc -num hbond_num.xvg -dist hbond_dist.xvg
Write-Host "氢键数量与分布计算完成!" -ForegroundColor Green
`;

      case "sasa":
        return `# 溶剂可及表面积 (SASA) 模板 (PowerShell)
$GMX = "${gmxBin}"
Set-Location $PSScriptRoot
Write-Output "1" | & $GMX sasa -s md.tpr -f md.xtc -o sasa_total.xvg -or sasa_res.xvg
Write-Host "SASA 计算完成!" -ForegroundColor Green
`;

      case "pca":
        return `# 主成分分析 (PCA / Covariance) 模板 (PowerShell)
$GMX = "${gmxBin}"
Set-Location $PSScriptRoot
Write-Output "4 4" | & $GMX covar -s md.tpr -f md.xtc -o eigenvalues.xvg -v eigenvectors.trr
Write-Output "4 4" | & $GMX anaeig -s md.tpr -f md.xtc -v eigenvectors.trr -proj proj_pc12.xvg -first 1 -last 2
Write-Host "PCA 协方差与特征投影计算完成!" -ForegroundColor Green
`;

      default:
        return `# GROMACS 脚本模板 (${key})
$GMX = "${gmxBin}"
Set-Location $PSScriptRoot
& $GMX grompp -f ${key}.mdp -c input.gro -p topol.top -o ${key}.tpr -maxwarn 0
& $GMX mdrun -deffnm ${key} -v
`;
    }
  }

  // Shell / Linux Bash format
  if (!isBat) {
    switch (key) {
      case "em":
        return `#!/usr/bin/env bash
set -euo pipefail
GMX="${gmxBin}"

echo "==== 运行能量最小化 (EM) ===="
\${GMX} editconf -f protein.gro -o protein_box.gro -c -d 1.0 -bt cubic
\${GMX} solvate -cp protein_box.gro -o protein_solv.gro -p topol.top
\${GMX} grompp -f em.mdp -c protein_solv.gro -p topol.top -o em.tpr -maxwarn 0
\${GMX} mdrun -deffnm em -v
echo "能量最小化完成!"
`;
      case "full_md":
        return `#!/usr/bin/env bash
set -euo pipefail
GMX="${gmxBin}"

for step in "em:protein_solv.gro" "nvt:em.gro" "npt:nvt.gro" "md:npt.gro"; do
  name="\${step%%:*}"
  prev="\${step##*:}"
  echo "==== 运行 \${name} ===="
  \${GMX} grompp -f "\${name}.mdp" -c "\${prev}" -r "\${prev}" -p topol.top -o "\${name}.tpr" -maxwarn 0
  \${GMX} mdrun -deffnm "\${name}" -v
done
echo "所有MD步骤完成!"
`;
      default:
        return `#!/usr/bin/env bash
set -euo pipefail
GMX="${gmxBin}"
\${GMX} grompp -f ${key}.mdp -c input.gro -p topol.top -o ${key}.tpr -maxwarn 0
\${GMX} mdrun -deffnm ${key} -v
`;
    }
  }

  // Windows Batch (.bat) format
  return `@echo off
set GMX=${gmxBin}
echo ==== 运行 GROMACS 批处理 (${key}) ====
"%GMX%" grompp -f ${key}.mdp -c input.gro -p topol.top -o ${key}.tpr -maxwarn 0
if %ERRORLEVEL% neq 0 ( echo grompp 失败 & exit /b 1 )
"%GMX%" mdrun -deffnm ${key} -v
echo 完成!
`;
}
