# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `0.2.x` | Yes |
| `< 0.2.0` | No |

## Security Model & Fail-Closed Boundaries

- **Desktop & MCP Isolation**: `gmx-mcp` only accepts jobs inside an operator-configured `GMX_STUDIO_JOB_PROFILE` directory.
- **Executable Allowlist**: Local `gmx_path` must match known GROMACS executable basenames (`gmx`, `gmx.exe`, `gmx_d`, `gmx_mpi`, `mdrun`) and is blocked from pointing inside the active workspace directory.
- **Shell & Path Guards**: Control bytes (`\0`, `\r`, `\n`) are rejected across CLI args, paths, and SLURM directives; WSL2 prefers `bash -s` over stdin; SSH enforces `StrictHostKeyChecking=yes` and `BatchMode=yes` with POSIX single-quote escaping.
- **Bounded Parsing**: Text/GRO/XVG reads are capped at `64 MiB` (`MAX_GRO_ATOMS = 5_000_000`); huge MD logs use `16 MiB` tail scanning.
- **Tauri CSP**: Enforces a local-only Content Security Policy restricting scripts and connections to app origins and IPC.

## Reporting a Vulnerability

Please **do not** open public GitHub issues for security vulnerabilities. Report privately via GitHub Security Advisories on `yangdw2024/GROMACS-Studio`. Include reproduction steps, affected version, and impact.
