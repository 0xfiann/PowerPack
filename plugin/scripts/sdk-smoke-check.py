#!/usr/bin/env python3
"""Smoke-check CLI for Python, google.antigravity SDK, and Extreme Powerpack CLI tools.

Checks:
- Python runtime version and executable path
- `google.antigravity` SDK availability, package version, exported symbols, and
  bundled `bin/localharness.exe` runtime presence.
  Verified status on this machine (2026-11-18): `google-antigravity==0.1.23`
  installed cleanly into Python 3.13 user site-packages; `import google.antigravity`
  succeeds, exports `Agent`, `LocalAgentConfig`, `CapabilitiesConfig`, and
  bundles `bin/localharness.exe`.
- CLI arsenal binaries: ruff, uv, rg, fd, ast-grep, jq, bun, pwsh
- `uv tool dir --bin` presence in active PATH vs persisted Windows User PATH

Outputs a structured JSON summary to stdout.
"""

from __future__ import annotations

import argparse
import importlib
import importlib.metadata
import json
import os
import platform
import shutil
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

TOOLS: tuple[str, ...] = (
    "ruff",
    "uv",
    "rg",
    "fd",
    "ast-grep",
    "jq",
    "bun",
    "pwsh",
)


def _read_windows_registry_paths() -> list[str]:
    """Read persisted User and Machine PATH entries from the Windows Registry."""
    if os.name != "nt":
        return []
    try:
        import winreg
    except ImportError:
        return []

    entries: list[str] = []
    locations = (
        (winreg.HKEY_CURRENT_USER, r"Environment"),
        (
            winreg.HKEY_LOCAL_MACHINE,
            r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
        ),
    )
    for hive, subkey in locations:
        try:
            with winreg.OpenKey(hive, subkey) as key:
                value, _ = winreg.QueryValueEx(key, "Path")
                if isinstance(value, str):
                    for part in value.split(";"):
                        expanded = os.path.expandvars(part.strip().strip('"'))
                        if expanded:
                            entries.append(expanded)
        except OSError:
            continue
    return entries


def _build_fallback_search_path(uv_bin_dir: str | None) -> str:
    """Build an augmented PATH string for locating installed tools outside current PATH."""
    candidates: list[str] = []
    local_bin = str(Path.home() / ".local" / "bin")
    bun_bin = str(Path.home() / ".bun" / "bin")
    for candidate in [uv_bin_dir, local_bin, bun_bin, *_read_windows_registry_paths()]:
        if candidate and candidate not in candidates and os.path.isdir(candidate):
            candidates.append(candidate)
    return os.pathsep.join(candidates)


def _run_version_cmd(executable: str, timeout: float = 5.0) -> str | None:
    """Run `<executable> --version` and return the first non-empty output line."""
    try:
        proc = subprocess.run(
            [executable, "--version"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None

    combined = "\n".join(part for part in (proc.stdout, proc.stderr) if part)
    for line in combined.splitlines():
        stripped = line.strip()
        if stripped:
            return stripped
    return None


def _check_uv_tool_bin() -> dict[str, Any]:
    """Inspect `uv tool dir --bin` and whether it is present in active/persisted PATH."""
    uv_exe = shutil.which("uv")
    if not uv_exe:
        fallback = _build_fallback_search_path(None)
        uv_exe = shutil.which("uv", path=fallback) if fallback else None

    bin_dir: str | None = None
    if uv_exe:
        try:
            proc = subprocess.run(
                [uv_exe, "tool", "dir", "--bin"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=5.0,
                check=False,
            )
            if proc.returncode == 0:
                candidate = proc.stdout.strip()
                if candidate:
                    bin_dir = candidate
        except (OSError, subprocess.TimeoutExpired):
            bin_dir = None

    if not bin_dir:
        bin_dir = str(Path.home() / ".local" / "bin")

    norm_bin = os.path.normcase(os.path.normpath(bin_dir))
    active_parts = [
        os.path.normcase(os.path.normpath(p.strip().strip('"')))
        for p in os.environ.get("PATH", "").split(os.pathsep)
        if p.strip()
    ]
    registry_parts = [
        os.path.normcase(os.path.normpath(p)) for p in _read_windows_registry_paths()
    ]

    return {
        "bin_dir": bin_dir,
        "exists": os.path.isdir(bin_dir),
        "in_current_path": norm_bin in active_parts,
        "in_registry_path": norm_bin in registry_parts,
    }


def check_python() -> dict[str, Any]:
    """Return Python runtime version and path details."""
    return {
        "version": platform.python_version(),
        "version_info": [
            sys.version_info.major,
            sys.version_info.minor,
            sys.version_info.micro,
        ],
        "executable": sys.executable,
        "supported": sys.version_info >= (3, 10),
    }


def check_antigravity_sdk() -> dict[str, Any]:
    """Verify `google-antigravity` package installation and `google.antigravity` import."""
    dist_version: str | None = None
    try:
        dist_version = importlib.metadata.version("google-antigravity")
    except importlib.metadata.PackageNotFoundError:
        dist_version = None

    try:
        mod = importlib.import_module("google.antigravity")
    except Exception as exc:  # noqa: BLE001 - report exact import failure in JSON
        return {
            "package": "google-antigravity",
            "module": "google.antigravity",
            "available": False,
            "package_version": dist_version,
            "module_path": None,
            "exports": {},
            "status": "import_failed",
            "error": f"{type(exc).__name__}: {exc}",
        }

    expected_exports = ("Agent", "LocalAgentConfig", "CapabilitiesConfig")
    exports = {name: hasattr(mod, name) for name in expected_exports}
    module_file = getattr(mod, "__file__", None)
    bundled_bin: str | None = None
    if module_file:
        pkg_dir = Path(module_file).parent
        candidate = (
            pkg_dir
            / "bin"
            / ("localharness.exe" if os.name == "nt" else "localharness")
        )
        if candidate.is_file():
            bundled_bin = str(candidate)

    return {
        "package": "google-antigravity",
        "module": "google.antigravity",
        "available": True,
        "package_version": dist_version,
        "module_path": str(module_file) if module_file else None,
        "bundled_runtime_present": bundled_bin is not None,
        "bundled_runtime_path": bundled_bin,
        "exports": exports,
        "status": "ok" if all(exports.values()) else "partial_exports",
        "error": None,
    }


def check_tools(uv_bin_dir: str | None) -> dict[str, dict[str, Any]]:
    """Locate each CLI binary and query its version."""
    fallback_path = _build_fallback_search_path(uv_bin_dir)
    results: dict[str, dict[str, Any]] = {}

    for tool in TOOLS:
        current_hit = shutil.which(tool)
        if current_hit:
            results[tool] = {
                "found": True,
                "in_current_path": True,
                "path_source": "current_path",
                "path": current_hit,
                "version": _run_version_cmd(current_hit),
            }
            continue

        fallback_hit = shutil.which(tool, path=fallback_path) if fallback_path else None
        if fallback_hit:
            results[tool] = {
                "found": True,
                "in_current_path": False,
                "path_source": "persisted_or_local_bin",
                "path": fallback_hit,
                "version": _run_version_cmd(fallback_hit),
            }
            continue

        results[tool] = {
            "found": False,
            "in_current_path": False,
            "path_source": "not_found",
            "path": None,
            "version": None,
        }

    return results


def build_report() -> dict[str, Any]:
    """Run all checks and assemble the JSON-serializable summary payload."""
    python_info = check_python()
    sdk_info = check_antigravity_sdk()
    uv_tool_bin = _check_uv_tool_bin()
    tools_info = check_tools(uv_tool_bin.get("bin_dir"))

    missing_tools = [name for name, info in tools_info.items() if not info["found"]]
    tools_found = len(TOOLS) - len(missing_tools)
    all_tools_found = len(missing_tools) == 0
    ready = bool(python_info["supported"] and sdk_info["available"] and all_tools_found)

    return {
        "timestamp_utc": datetime.now(UTC).isoformat(),
        "platform": platform.platform(),
        "python": python_info,
        "sdk": sdk_info,
        "uv_tool_bin": uv_tool_bin,
        "tools": tools_info,
        "summary": {
            "tools_found": tools_found,
            "tools_total": len(TOOLS),
            "missing_tools": missing_tools,
            "all_tools_found": all_tools_found,
            "sdk_available": bool(sdk_info["available"]),
            "ready": ready,
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify Python, google.antigravity SDK, and CLI toolchain availability."
    )
    parser.add_argument(
        "--compact",
        action="store_true",
        help="Emit compact single-line JSON instead of pretty-printed JSON.",
    )
    parser.add_argument(
        "--strict",
        action="store_true",
        help="Exit with code 1 if Python, google.antigravity SDK, or any CLI tool is missing.",
    )
    args = parser.parse_args(argv)

    report = build_report()
    indent = None if args.compact else 2
    sys.stdout.write(json.dumps(report, indent=indent) + "\n")

    if args.strict and not report["summary"]["ready"]:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
