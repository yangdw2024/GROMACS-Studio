"""Check live MCP stdio against an actual GROMACS process.

Usage: python -B tests/mcp_job_smoke.py SERVER_EXE GMX_EXE WORKDIR TPR EXPECTED_STATUS
WORKDIR must already contain TPR. The server uses its own unique output prefix.
"""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time


def main():
    server, gmx, workdir, tpr, expected = sys.argv[1:]
    workdir = Path(workdir).resolve()
    with tempfile.TemporaryDirectory(prefix="mcp-smoke-", dir=workdir) as tmp:
        profile = Path(tmp) / "profile.json"
        profile.write_text(json.dumps({
            "work_dir": str(workdir),
            "report_dir": tmp,
            "target": {"kind": "local", "gmx_path": str(Path(gmx).resolve())},
        }), encoding="utf-8")
        env = dict(os.environ, GMX_STUDIO_JOB_PROFILE=str(profile), TEMP=tmp, TMP=tmp, RUST_LOG="error")
        with subprocess.Popen(
            [str(Path(server).resolve())], stdin=subprocess.PIPE,
            stdout=subprocess.PIPE, text=True, encoding="utf-8", env=env,
        ) as process:
            next_id = 0

            def request(method, params, notification=False):
                nonlocal next_id
                next_id += 1
                payload = {"jsonrpc": "2.0", "method": method, "params": params}
                if not notification:
                    payload["id"] = next_id
                process.stdin.write(json.dumps(payload) + "\n")
                process.stdin.flush()
                if notification:
                    return None
                response = json.loads(process.stdout.readline())
                assert response["id"] == next_id, response
                return response

            def call(name, arguments):
                return request("tools/call", {"name": name, "arguments": arguments})

            def result(response):
                payload = response["result"]
                assert not payload.get("isError"), response
                return json.loads(payload["content"][0]["text"])

            try:
                response = request("initialize", {
                    "protocolVersion": "2024-11-05", "capabilities": {},
                    "clientInfo": {"name": "gromacs-studio-smoke", "version": "1"},
                })
                assert "result" in response, response
                request("notifications/initialized", {}, notification=True)
                names = {tool["name"] for tool in request("tools/list", {})["result"]["tools"]}
                assert {"submit_mdrun", "gromacs_job_status", "gromacs_job_report", "cancel_gromacs_job"} <= names
                rejected = call("submit_mdrun", {"tpr": "../outside.tpr", "steps": 20})
                assert "error" in rejected or rejected["result"].get("isError"), rejected
                submission = result(call("submit_mdrun", {"tpr": tpr, "steps": 20}))
                params = {"id": submission["id"]}
                deadline = time.monotonic() + 15
                while time.monotonic() < deadline:
                    status = result(call("gromacs_job_status", params))
                    if status["finished_at"]:
                        break
                    time.sleep(0.05)
                report = result(call("gromacs_job_report", params))
                job = report["execution"]
                assert job["status"] == expected, report
                assert job["exit_code"] is not None, report
                saved = json.loads(Path(job["report_path"]).read_text(encoding="utf-8"))
                assert saved == report
                assert any("GROMACS" in entry["text"] for entry in job["log_tail"]), report
                print(json.dumps(report, ensure_ascii=True, indent=2))
            finally:
                process.stdin.close()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()


if __name__ == "__main__":
    main()
