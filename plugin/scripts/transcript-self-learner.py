#!/usr/bin/env python3
"""
Antigravity Transcript & Trajectory Self-Learner v3.0

Scans Antigravity session logs (`transcript.jsonl` + `transcript_full.jsonl`)
under `~/.gemini/antigravity*/brain/*/.system_generated/logs/` to mine:
  1. Specific root-cause tool execution failure signatures (stripping generic
     `Command exited with code N` headers, scanning `Command output:` bottom-to-top
     for concrete error indicators while ignoring benign status/JSON lines)
  2. Explicit user corrections (`USER_INPUT` matching bilingual correction signals)

Generates a structured Markdown digest or JSON output plus candidate `AGENTS.md`
rules (respecting the 24,000-byte per-file cap) and progressive `SKILL.md` drafts.
"""

from __future__ import annotations

import argparse
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
import sys
from typing import Any

MAX_RULE_BYTES = 24_000

CORRECTION_PATTERNS = [
    re.compile(
        r"\b(no|nope|wrong|instead|don't|do not|never|stop|actually|revert|fix that|not that)\b",
        re.I,
    ),
    re.compile(
        r"\b(bukan|salah|jangan|ganti|ulangi|koreksi|keliru|perbaiki|seharusnya)\b",
        re.I,
    ),
]

NON_ZERO_EXIT_RE = re.compile(r"Command exited with code ([1-9]\d*)")
SPECIFIC_ERROR_RE = re.compile(
    r"(CommandNotFoundException|ParserError|ParameterBindingException|UnauthorizedAccessException|"
    r"ItemNotFoundException|SyntaxError|TypeError|ReferenceError|ModuleNotFoundError|ImportError|"
    r"FileNotFoundError|PermissionError|AssertionError|EINVAL|ENOENT|EACCES|ECONNREFUSED|ETIMEDOUT|"
    r"TS\d{4}|ERR_[A-Z0-9_]+|RESOURCE_EXHAUSTED|\b429\b|The term '[^']+' is not recognized)"
)
ERROR_INDICATOR_RE = re.compile(
    r"(error|exception|fail|invalid|denied|cannot|not recognized|traceback)",
    re.I,
)
BENIGN_LINE_PREFIXES = (
    "Created At:",
    "Completed At:",
    "At line:",
    "+ ",
    "~~~",
    "OK ",
    "ALL ",
    "{",
    "[",
    '"',
    "---",
    "| ",
)
USER_REQUEST_BLOCK_RE = re.compile(
    r"<USER_REQUEST>\s*(.*?)\s*</USER_REQUEST>", re.DOTALL
)
NOISE_TAG_BLOCK_RE = re.compile(
    r"<(?:ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|SYSTEM_MESSAGE|EPHEMERAL_MESSAGE)\b[^>]*>.*?"
    r"</(?:ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|SYSTEM_MESSAGE|EPHEMERAL_MESSAGE)>",
    re.DOTALL,
)


@dataclass
class ToolFailure:
    conversation_id: str
    step_index: int
    tool_name: str
    signature: str
    snippet: str
    created_at: str


@dataclass
class UserCorrection:
    conversation_id: str
    step_index: int
    user_text: str
    preceding_tools: list[str] = field(default_factory=list)
    created_at: str = ""


def parse_iso_timestamp(ts: str | None) -> datetime | None:
    if not ts:
        return None
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return None


def load_full_lines(full_path: Path) -> dict[int, dict[str, Any]]:
    by_index: dict[int, dict[str, Any]] = {}
    if not full_path.is_file():
        return by_index
    with full_path.open("r", encoding="utf-8", errors="replace") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
                idx = obj.get("step_index")
                if isinstance(idx, int):
                    by_index[idx] = obj
            except json.JSONDecodeError:
                continue
    return by_index


def resolve_step(
    step: dict[str, Any], full_by_index: dict[int, dict[str, Any]]
) -> dict[str, Any]:
    if not step.get("truncated_fields"):
        return step
    idx = step.get("step_index")
    if isinstance(idx, int) and idx in full_by_index:
        return full_by_index[idx]
    return step


def extract_error_signature(text: str) -> str:
    """Extracts specific root-cause error signature inside Command output before generic exit code."""
    marker = "Command output:"
    if marker in text:
        header, body = text.split(marker, 1)
    else:
        header, body = text, text

    match = SPECIFIC_ERROR_RE.search(body)
    if match:
        return match.group(1)

    match_top = SPECIFIC_ERROR_RE.search(text)
    if match_top:
        return match_top.group(1)

    for line in reversed(body.splitlines()):
        clean = line.strip()
        if (
            clean
            and len(clean) > 4
            and not clean.startswith(BENIGN_LINE_PREFIXES)
            and ERROR_INDICATOR_RE.search(clean)
        ):
            return clean[:85]

    exit_match = NON_ZERO_EXIT_RE.search(header) or NON_ZERO_EXIT_RE.search(text)
    if exit_match:
        return f"ExitCode({exit_match.group(1)})"

    for line in reversed(text.splitlines()):
        clean = line.strip()
        if (
            clean
            and len(clean) > 4
            and not clean.startswith(BENIGN_LINE_PREFIXES)
            and ERROR_INDICATOR_RE.search(clean)
        ):
            return clean[:85]

    for line in reversed(text.splitlines()):
        clean = line.strip()
        if clean and len(clean) > 4 and not clean.startswith(BENIGN_LINE_PREFIXES):
            return clean[:85]
    return "UnknownError"


def redact_secrets(text: str) -> str:
    if not text:
        return text
    out = re.sub(
        r"\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,}|sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,})\b",
        "<REDACTED_TOKEN>",
        text,
    )
    out = re.sub(r"\b0x[a-fA-F0-9]{64}\b", "<REDACTED_HEX64>", out)
    out = re.sub(r"(?i)(bearer\s+)[A-Za-z0-9._-]{20,}", r"\1<REDACTED_BEARER>", out)
    return out


def extract_user_request_text(raw_text: str) -> str:
    cleaned = NOISE_TAG_BLOCK_RE.sub("", raw_text)
    user_blocks = USER_REQUEST_BLOCK_RE.findall(cleaned)
    if user_blocks:
        cleaned = "\n".join(b.strip() for b in user_blocks if b.strip())
    return cleaned.strip()


def extract_user_correction(raw_text: str) -> str | None:
    cleaned = extract_user_request_text(raw_text)
    if not cleaned or len(cleaned) > 4000:
        return None
    return cleaned if any(p.search(cleaned) for p in CORRECTION_PATTERNS) else None


def analyze_transcript_file(
    transcript_path: Path,
    cutoff: datetime | None = None,
) -> tuple[list[ToolFailure], list[UserCorrection]]:
    conv_id = transcript_path.parent.parent.parent.name
    full_path = transcript_path.with_name("transcript_full.jsonl")
    full_cache: dict[int, dict[str, Any]] | None = None

    failures: list[ToolFailure] = []
    corrections: list[UserCorrection] = []
    pending_tool_names: list[str] = []
    last_tools: list[str] = []

    with transcript_path.open("r", encoding="utf-8", errors="replace") as fh:
        for raw_line in fh:
            raw_line = raw_line.strip()
            if not raw_line:
                continue
            try:
                step = json.loads(raw_line)
            except json.JSONDecodeError:
                continue

            created_at_str = str(step.get("created_at") or "")
            if cutoff is not None:
                dt = parse_iso_timestamp(created_at_str)
                if dt is not None and dt < cutoff:
                    continue

            step_type = step.get("type", "")
            status = step.get("status", "")
            source = step.get("source", "")
            step_idx = int(step.get("step_index", -1))

            if step_type == "PLANNER_RESPONSE":
                tool_calls = step.get("tool_calls") or []
                names = [
                    str(tc.get("name", "unknown"))
                    for tc in tool_calls
                    if isinstance(tc, dict)
                ]
                if names:
                    pending_tool_names = list(names)
                    last_tools = list(names)
                continue

            if step_type == "GENERIC":
                tool_name = (
                    pending_tool_names.pop(0) if pending_tool_names else "unknown_tool"
                )
                content = str(step.get("content") or "")
                content_head = content.split("Command output:", 1)[0]
                is_failed = status == "ERROR" or bool(
                    NON_ZERO_EXIT_RE.search(content_head)
                )
                if is_failed:
                    if step.get("truncated_fields"):
                        if full_cache is None:
                            full_cache = load_full_lines(full_path)
                        step = resolve_step(step, full_cache)
                        content = str(step.get("content") or "")
                    sig = extract_error_signature(content)
                    snippet_lines = [
                        ln.strip()
                        for ln in content.splitlines()
                        if ln.strip()
                        and not ln.startswith(("Created At:", "Completed At:"))
                    ]
                    snippet = " | ".join(snippet_lines[:4])[:240]
                    failures.append(
                        ToolFailure(
                            conversation_id=conv_id,
                            step_index=step_idx,
                            tool_name=tool_name,
                            signature=redact_secrets(sig),
                            snippet=redact_secrets(snippet),
                            created_at=created_at_str,
                        )
                    )
                continue

            if step_type == "USER_INPUT" or source == "USER_EXPLICIT":
                if step.get("truncated_fields"):
                    if full_cache is None:
                        full_cache = load_full_lines(full_path)
                    step = resolve_step(step, full_cache)
                cleaned_text = extract_user_correction(str(step.get("content") or ""))
                if cleaned_text is not None:
                    corrections.append(
                        UserCorrection(
                            conversation_id=conv_id,
                            step_index=step_idx,
                            user_text=redact_secrets(
                                cleaned_text[:300].replace("\n", " ")
                            ),
                            preceding_tools=list(last_tools),
                            created_at=created_at_str,
                        )
                    )

    return failures, corrections


def discover_transcripts(roots: list[Path], max_files: int) -> list[Path]:
    found: list[Path] = []
    for root in roots:
        if root.is_file() and root.name == "transcript.jsonl":
            found.append(root)
        elif root.is_dir():
            found.extend(root.glob("brain/*/.system_generated/logs/transcript.jsonl"))
            direct = root / "transcript.jsonl"
            if direct.is_file():
                found.append(direct)

    unique = list(dict.fromkeys(p.resolve() for p in found if p.is_file()))
    unique.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return unique[:max_files]


def build_markdown_report(
    transcript_count: int,
    failures: list[ToolFailure],
    corrections: list[UserCorrection],
) -> str:
    sig_counter = Counter((f.tool_name, f.signature) for f in failures)

    lines: list[str] = [
        "# Antigravity Self-Learning Digest (v3.0 Root-Cause Signatures)",
        "",
        f"- **Transcripts scanned**: {transcript_count}",
        f"- **Tool failures detected**: {len(failures)}",
        f"- **User correction turns detected**: {len(corrections)}",
        "",
        "## 1. Top Repeated Root-Cause Error Signatures",
        "",
    ]

    if sig_counter:
        lines.append("| Tool | Root-Cause Error Signature | Count |")
        lines.append("| :--- | :--- | ---: |")
        for (tool, sig), count in sig_counter.most_common(15):
            safe_sig = sig.replace("|", "\\|")
            lines.append(f"| `{tool}` | `{safe_sig}` | {count} |")
    else:
        lines.append("_No repeated tool failures found in scanned transcripts._")

    lines.extend(
        ["", "## 2. Recent User Corrections (High-Signal Learning Candidates)", ""]
    )
    if corrections:
        for corr in corrections[:10]:
            tools_str = (
                ", ".join(corr.preceding_tools) if corr.preceding_tools else "none"
            )
            lines.append(
                f"- **Conv `{corr.conversation_id[:8]}` (step {corr.step_index}, prior tools: `{tools_str}`)**: "
                f"{corr.user_text}"
            )
    else:
        lines.append("_No explicit user corrections matched heuristic patterns._")

    lines.extend(
        [
            "",
            "## 3. Candidate Rule / Skill Routing Recommendation",
            "",
            "- **1–2 line universal guardrail** -> Add to `~/.gemini/config/plugins/extreme-powerpack/rules/AGENTS.md` (keep total <= 10 KB; hard cap 24,000 bytes).",
            "- **File-type or repo-specific rule** -> Add to `<workspace>/.agents/rules/<topic>.md` with `trigger: glob` or `trigger: model_decision`.",
            "- **Multi-step recovery procedure (>15 lines)** -> Package into `~/.gemini/config/plugins/extreme-powerpack/skills/<skill-name>/SKILL.md`.",
            "",
            "```markdown",
            "## Candidate Anti-Regression Guardrails",
        ]
    )
    for (tool, sig), count in sig_counter.most_common(5):
        lines.append(
            f"- [{tool}] Prevent `{sig}` (observed {count}x across recent sessions)."
        )
    for corr in corrections[:3]:
        lines.append(f"- [User Correction] {corr.user_text[:150]}")
    lines.append("```")

    report = "\n".join(lines) + "\n"
    encoded = report.encode("utf-8")
    if len(encoded) > MAX_RULE_BYTES:
        trimmed_lines = []
        running = 0
        for ln in lines:
            cost = len((ln + "\n").encode("utf-8"))
            if running + cost > MAX_RULE_BYTES - 128:
                break
            trimmed_lines.append(ln)
            running += cost
        trimmed_lines.append(
            "\n<!-- Truncated to stay under 24,000-byte rule budget -->"
        )
        report = "\n".join(trimmed_lines) + "\n"
    return report


def default_gemini_roots() -> list[Path]:
    home_gemini = Path.home() / ".gemini"
    if not home_gemini.is_dir():
        return []
    return [
        p
        for p in home_gemini.iterdir()
        if p.is_dir() and p.name.startswith("antigravity")
    ]


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass

    parser = argparse.ArgumentParser(
        description="Mine Antigravity transcript.jsonl logs for root-cause tool errors and user corrections."
    )
    parser.add_argument(
        "--root",
        action="append",
        type=Path,
        help="Custom antigravity root or transcript.jsonl path.",
    )
    parser.add_argument(
        "--days",
        type=int,
        default=14,
        help="Only include steps within the last N days (0 = all).",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=25,
        help="Max transcript files to scan (default: 25).",
    )
    parser.add_argument(
        "--out", type=Path, help="Optional output file path for the Markdown digest."
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Print structured JSON summary instead of Markdown.",
    )
    args = parser.parse_args(argv)

    roots = args.root if args.root else default_gemini_roots()
    transcripts = discover_transcripts(roots, max_files=max(1, args.limit))

    cutoff = None
    if args.days and args.days > 0:
        cutoff = datetime.now(timezone.utc) - timedelta(days=args.days)

    all_failures: list[ToolFailure] = []
    all_corrections: list[UserCorrection] = []
    for tpath in transcripts:
        f_list, c_list = analyze_transcript_file(tpath, cutoff=cutoff)
        all_failures.extend(f_list)
        all_corrections.extend(c_list)

    if args.json:
        payload = {
            "transcripts_scanned": len(transcripts),
            "tool_failures_count": len(all_failures),
            "user_corrections_count": len(all_corrections),
            "top_signatures": [
                {"tool": tool, "signature": sig, "count": cnt}
                for (tool, sig), cnt in Counter(
                    (f.tool_name, f.signature) for f in all_failures
                ).most_common(15)
            ],
            "user_corrections": [c.__dict__ for c in all_corrections[:15]],
        }
        output_text = json.dumps(payload, indent=2, ensure_ascii=False)
    else:
        output_text = build_markdown_report(
            len(transcripts), all_failures, all_corrections
        )

    if args.out:
        resolved_out = args.out.resolve()
        low_out = str(resolved_out).replace("\\", "/").lower()
        forbidden_parts = (
            "/.private/",
            "/.gemini/config/",
            "/.ssh/",
            "/.aws/",
            "/.gnupg/",
        )
        if any(
            p in (low_out + "/") for p in forbidden_parts
        ) or resolved_out.suffix.lower() not in (".md", ".json"):
            raise SystemExit(f"Refusing unsafe --out path: {resolved_out}")
        resolved_out.parent.mkdir(parents=True, exist_ok=True)
        resolved_out.write_text(output_text, encoding="utf-8")
    else:
        if hasattr(sys.stdout, "buffer"):
            sys.stdout.buffer.write(output_text.encode("utf-8", errors="replace"))
            sys.stdout.flush()
        else:
            sys.stdout.write(output_text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
