---
trigger: glob
globs: "**/*.py, **/pyproject.toml"
---

# Python & Fast Tooling Rules

1. **Modern `uv` + `ruff` Workflow**: Prefer `uv` (`uv run`, `uv sync`, `uvx`) for environment and dependency management unless the repository locks another tool (`poetry`, `conda`, etc.).
2. **Mandatory Syntax & Lint Checks**: Before concluding Python edits, run `python -m py_compile <files>` and `ruff check` (plus `ruff format --check` when formatting conventions exist). On Windows subshells with stale `PATH`, fall back to `%USERPROFILE%\.local\bin\ruff.exe` or `uvx ruff`.
3. **Clean Stdlib-First Design**: Favor Python 3.12+ standard library modules (`pathlib.Path`, `json`, `argparse`, `dataclasses`, `subprocess`) for CLI and automation scripts before adding third-party dependencies to `pyproject.toml`.
4. **Explicit UTF-8 & Safe Subprocesses**: Always specify `encoding="utf-8"` (or `"utf-8-sig"` when reading external JSON/JSONL) on file I/O, avoid bare `except:` clauses, and invoke external commands via argument lists (`subprocess.run([...], check=True)`) without `shell=True`.
5. **Typed Public Boundaries**: Annotate function signatures, return types, and configuration schemas clearly so static checkers and future agents can inspect contracts without guessing.
