# Contributing to GROMACS Studio

Thank you for contributing! Before opening a pull request, please ensure all checks pass:

```bash
npm ci
npm run build
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
python -m unittest discover -s tests -p "test_*.py" -v
```

## Engineering Standards

1. **Zero local hardcoding**: Never commit drive-letter paths, personal directories, usernames, private IPs, or fake server defaults.
2. **Theme tokens only**: Use semantic CSS variables (`var(--bg-panel)`, `var(--text-primary)`, etc.) instead of hardcoded dark Tailwind classes (`bg-slate-900`, `text-slate-100`).
3. **Scientific honesty**: Do not silently swallow errors, fabricate missing observables, or equate exit code `0` with scientific convergence.
4. **Windows ClearType**: Keep `-webkit-font-smoothing: auto` (do not re-introduce `antialiased`).
5. **No `uppercase` on scientific symbols**: Avoid CSS `uppercase` on physical/math labels.
6. **Version alignment**: Keep `Cargo.toml`, `crates/gmx-mcp/Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `package.json`, and `CITATION.cff` synchronized on every release.
