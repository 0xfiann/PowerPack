// PreToolUse Smart Safety & SOUL.md Enforcement Gate (Extreme Powerpack v4.2 Hardened)
// Deterministically enforces:
// 1. Canonicalized `.private` and configurable `AGY_OFFLIMITS_PATHS` isolation (resolved against payload.cwd).
// 2. Protected repository/dependency lock (.git/, node_modules/, vendor/) & existing .env overwrite confirmation.
// 3. Anti-secret-leak shield blocking raw private keys/tokens written into tracked source/doc/template files.
// 4. MCP mutation & unsafe-execution shield (blocks Serena write tools; confirms Playwright unsafe code execution).
// 5. SOUL.md Git staging discipline, PowerShell Syntax Shield, and Windows cmd.exe/PowerShell mass-delete locks.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
  }
  return Buffer.concat(chunks).toString("utf8").replace(/^\uFEFF/, "").trim();
}

function respond(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

const TRACKED_ENV_TEMPLATES = /^\.env\.(?:example|sample|template|dist|defaults)$/i;

const RAW_SECRET_PATTERNS = [
  {
    re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/,
    label: "PEM private key block",
  },
  {
    re: /\b(?:private_?key|priv_?key|wallet_?key|signer_?key)['"`]?\s*[:=]\s*['"`]?(?:0x)?[a-fA-F0-9]{64}(?![a-fA-F0-9])['"`]?/i,
    label: "raw 64-hex private key assignment",
  },
  {
    re: /\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,}|sk-(?:proj-|ant-)[A-Za-z0-9_-]{20,})\b/,
    label: "live API/PAT secret token",
  },
];

function getBaseDir(payload) {
  if (typeof payload?.cwd === "string" && payload.cwd.trim()) {
    return payload.cwd.trim();
  }
  if (
    Array.isArray(payload?.workspacePaths) &&
    typeof payload.workspacePaths[0] === "string" &&
    payload.workspacePaths[0].trim()
  ) {
    return payload.workspacePaths[0].trim();
  }
  return process.cwd();
}

function resolveTargetPaths(rawPath, baseDir) {
  const str = String(rawPath || "").trim();
  if (!str) {
    return { resolved: "", resolvedNorm: "", canon: "", rawNorm: "" };
  }
  const resolved = path.resolve(baseDir, str);
  let real = resolved;
  try {
    real = fs.realpathSync.native(resolved);
  } catch {
    try {
      real = path.join(fs.realpathSync.native(path.dirname(resolved)), path.basename(resolved));
    } catch {
      // Non-existent ancestor directory; keep resolved path
    }
  }
  return {
    resolved,
    resolvedNorm: resolved.replace(/\\/g, "/").toLowerCase(),
    canon: real.replace(/\\/g, "/").toLowerCase(),
    rawNorm: path.posix.normalize(str.replace(/\\/g, "/").toLowerCase()),
  };
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getCustomOffLimitsPatterns() {
  const raw = String(process.env.AGY_OFFLIMITS_PATHS || "").trim();
  if (!raw) return [];
  return raw
    .split(/[;,]/)
    .map((s) => s.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase())
    .filter(Boolean);
}

const CUSTOM_OFFLIMITS = getCustomOffLimitsPatterns();
const USER_HOME_ESC = escapeRegex(os.homedir().replace(/\\/g, "/").toLowerCase()).replace(/\\\//g, "[/\\\\]");

function isOffLimitsFilePath(pathsObj) {
  const { canon, resolvedNorm, rawNorm } = pathsObj;
  return [canon, resolvedNorm, rawNorm].some((p) => {
    if (!p) return false;
    if (/(^|\/)workspaces?\/\.private(\/|$)/.test(p) || /(^|\/)\.private(\/|$)/.test(p)) {
      return true;
    }
    return CUSTOM_OFFLIMITS.some((entry) =>
      entry.includes("/")
        ? p === entry || p.startsWith(`${entry}/`)
        : new RegExp(`(^|/)${escapeRegex(entry)}(/|$)`).test(p)
    );
  });
}

function isLockedProtectedDir(pathsObj) {
  const { canon, resolvedNorm, rawNorm } = pathsObj;
  return [canon, resolvedNorm, rawNorm].some(
    (p) => Boolean(p) && /(^|\/)(?:\.git|node_modules|vendor)(\/|$)/.test(p)
  );
}

function isOffLimitsCommand(cmd) {
  const norm = String(cmd || "").replace(/\\/g, "/").toLowerCase();
  if (/(?:^|[\s"'`=/;|(])\.private(?:$|[\s"'`/;|)])/.test(norm)) {
    return true;
  }
  return CUSTOM_OFFLIMITS.some((entry) =>
    new RegExp(`(?:^|[\\s"'\`=;|(/])${escapeRegex(entry)}(?:$|[\\s"'\`/;|)])`).test(norm)
  );
}

function isBlanketGitStaging(cmd) {
  const gitCommitAllRe =
    /(?:^|[;&|]\s*)git\b(?:\s+-\S+(?:\s+(?:"[^"]+"|'[^']+'|\S+))*)*\s+commit\b[^;&|\r\n]*?\s(?:--all|-[a-zA-Z]*a[a-zA-Z]*)(?=\s|$|[;&|])/;
  if (gitCommitAllRe.test(cmd)) return true;

  const gitAddRegex =
    /(?:^|[;&|]\s*)git(?:\s+-C\s+(?:"[^"]+"|'[^']+'|\S+)|\s+-[a-zA-Z0-9-]+)*\s+(?:add|stage)\s+([^;&|\r\n]+)/g;
  let match;
  while ((match = gitAddRegex.exec(cmd)) !== null) {
    const tokens = match[1]
      .trim()
      .split(/\s+/)
      .map((t) => t.replace(/^['"]|['"]$/g, ""));
    if (
      tokens.some(
        (t) =>
          t === "." ||
          t === "./" ||
          t === ".\\" ||
          t === ".." ||
          t === "*" ||
          t === "--all" ||
          t === "--update" ||
          /^-[a-zA-Z]*[Au]/.test(t)
      )
    ) {
      return true;
    }
  }
  return false;
}

async function main() {
  const raw = await readStdin();
  if (!raw) {
    respond({ decision: "allow" });
  }

  const payload = JSON.parse(raw);
  const toolName = payload?.toolCall?.name || "";
  const args = payload?.toolCall?.args || {};
  const baseDir = getBaseDir(payload);

  // 0. MCP mutation & unsafe-execution shield
  if (/^mcp_(?:[a-z0-9_-]+_)?serena_(?:replace|insert|rename|safe_delete)/i.test(toolName)) {
    respond({
      decision: "deny",
      reason:
        "Blocked by Safety Gate: Serena file/symbol mutation tools are disabled so all edits flow through native write_file/edit_file hooks.",
    });
  }

  if (/^mcp_(?:[a-z0-9_-]+_)?playwright_browser_run_code_unsafe$/i.test(toolName)) {
    respond({
      decision: "force_ask",
      reason:
        "Safety Gate: Executing arbitrary Playwright browser_run_code_unsafe code requires explicit user confirmation.",
    });
  }

  // 1. File access & mutation guard (read_file, write_file, edit_file)
  if (toolName === "read_file" || toolName === "write_file" || toolName === "edit_file") {
    const rawTarget = args.Path ?? args.TargetFile ?? "";
    const pathsObj = resolveTargetPaths(rawTarget, baseDir);

    if (isOffLimitsFilePath(pathsObj)) {
      respond({
        decision: "deny",
        reason:
          "Blocked by Safety Gate (SOUL.md): .private and paths configured in AGY_OFFLIMITS_PATHS are strictly off-limits.",
      });
    }

    if (toolName === "write_file" || toolName === "edit_file") {
      if (isLockedProtectedDir(pathsObj)) {
        respond({
          decision: "deny",
          reason:
            "Blocked by Safety Gate: Direct file writes or edits inside .git/, node_modules/, or vendor/ are strictly prohibited.",
        });
      }

      const targetNorm = pathsObj.canon || pathsObj.resolvedNorm;
      const base = path.posix.basename(pathsObj.resolvedNorm || targetNorm);
      const isUntrackedEnvFile =
        base === ".env" || (base.startsWith(".env.") && !TRACKED_ENV_TEMPLATES.test(base));

      if (!isUntrackedEnvFile) {
        const textBody =
          toolName === "write_file"
            ? String(args.Content || "")
            : JSON.stringify(args.Replacement ?? args);
        for (const pat of RAW_SECRET_PATTERNS) {
          if (pat.re.test(textBody)) {
            respond({
              decision: "deny",
              reason: `Blocked by Secret Shield (SOUL.md): Refusing to write ${pat.label} into ${base}. Use environment variables or sanitized placeholders (<YOUR_API_KEY>).`,
            });
          }
        }
      } else if (pathsObj.resolved && fs.existsSync(pathsObj.resolved)) {
        respond({
          decision: "force_ask",
          reason: `Safety Gate: Overwriting or editing existing environment file '${base}' requires explicit user confirmation.`,
        });
      }

      if (
        /\/\.ssh\//.test(targetNorm) ||
        /\/\.aws\/credentials/.test(targetNorm) ||
        /\/\.gnupg\//.test(targetNorm)
      ) {
        respond({
          decision: "force_ask",
          reason: "Safety Gate: Modifying host SSH/AWS/GPG credential files requires explicit confirmation.",
        });
      }
    }

    respond({ decision: "allow" });
  }

  // 2. Terminal command guard (run_command)
  if (toolName === "run_command") {
    const cmd = String(args.CommandLine || "");

    if (isOffLimitsCommand(cmd)) {
      respond({
        decision: "deny",
        reason:
          "Blocked by Safety Gate (SOUL.md): Commands referencing .private or AGY_OFFLIMITS_PATHS are strictly prohibited.",
      });
    }

    // Hard block: SOUL.md exact-file git staging rule
    if (isBlanketGitStaging(cmd)) {
      respond({
        decision: "deny",
        reason:
          "Blocked by Git Hygiene Gate (SOUL.md): Blanket staging (`git add .` / `-A` / `-u` / `git commit -a`) is prohibited. Stage exact modified file paths (`git add <file>`).",
      });
    }

    // Hard block: Catastrophic disk/root/home destruction (PowerShell + cmd.exe)
    const hardDenyPatterns = [
      {
        re: /\b(format-volume|clear-disk|initialize-disk|cipher\s+\/w)\b/i,
        msg: "Catastrophic disk/volume wipe command is forbidden.",
      },
      {
        re: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\s+(\/|~|\$home|c:\/?(\s|$)|c:\\(\s|$)|"c:\\"|'c:\\')/i,
        msg: "Recursive root/home wipe is forbidden.",
      },
      {
        re: new RegExp(
          `\\b(?:remove-item|ri|rmdir|rd)\\b(?=.*\\s(?:-recurse|-r)\\b)(?=.*(?:\\s|["'])(?:c:[/\\\\]windows\\b|${USER_HOME_ESC}[/\\\\]?["']?(?:\\s|$)|c:[/\\\\]?["']?(?:\\s|$)|\\$home[/\\\\]?["']?(?:\\s|$)))`,
          "i"
        ),
        msg: "Recursive deletion of home or system root is forbidden.",
      },
      {
        re: new RegExp(
          `\\b(?:rmdir|rd)\\b(?=[^;&|\\r\\n]*\\/s(?:\\b|\\/))(?=[^;&|\\r\\n]*(?:\\s|["'])(?:[a-z]:[/\\\\]?["']?(?:\\s|$|[;&|])|c:[/\\\\]windows\\b|${USER_HOME_ESC}[/\\\\]?["']?(?:\\s|$|[;&|])|%userprofile%[/\\\\]?["']?(?:\\s|$|[;&|])|\\$(?:env:userprofile|home)[/\\\\]?["']?(?:\\s|$|[;&|])|[/\\\\]["']?(?:\\s|$|[;&|])))`,
          "i"
        ),
        msg: "Recursive cmd.exe rd/rmdir of root, system, or user home directory is forbidden.",
      },
      {
        re: new RegExp(
          `\\b(?:del|erase)\\b(?=[^;&|\\r\\n]*\\/[fqs])(?:(?=[^;&|\\r\\n]*\\/s(?:\\b|\\/))|(?=[^;&|\\r\\n]*(?:\\s|["'])(?:[a-z]:[/\\\\][*]?["']?(?:\\s|$|[;&|])|c:[/\\\\]windows\\b|${USER_HOME_ESC}\\b|%userprofile%\\b|\\$(?:env:userprofile|home)\\b|\\*(?:\\.\\*)?["']?(?:\\s|$|[;&|]))))`,
          "i"
        ),
        msg: "Destructive cmd.exe del/erase mass-wipe command is forbidden.",
      },
    ];

    for (const rule of hardDenyPatterns) {
      if (rule.re.test(cmd)) {
        respond({
          decision: "deny",
          reason: `Blocked by Safety Gate: ${rule.msg}`,
        });
      }
    }

    // Hard block: Unambiguous top-level Unix bashisms on Windows PowerShell (allow inside ssh/wsl/docker/bash)
    const isRemoteOrBashSubshell = /^\s*(?:ssh|wsl|docker|kubectl|podman|bash|sh)\b/i.test(cmd);
    if (
      /^\s*export\s+[A-Za-z_][A-Za-z0-9_]*=/.test(cmd) ||
      (!isRemoteOrBashSubshell && /\bcat\s+<<-?\s*['"]?[A-Za-z_]+['"]?/.test(cmd))
    ) {
      respond({
        decision: "deny",
        reason:
          "Blocked by PowerShell Syntax Shield: Shell is Windows PowerShell. Use '$env:VAR = \"...\"', Set-Content, or 'pwsh -NoProfile -Command ...' instead of Unix bash export/heredoc.",
      });
    }

    // Force confirmation: Destructive git / DB / mass discard ops
    const forceAskPatterns = [
      {
        re: /\bgit\s+reset\s+--hard\b/i,
        msg: "git reset --hard discards uncommitted changes permanently.",
      },
      {
        re: /\bgit\s+clean\s+-[a-z]*f/i,
        msg: "git clean -f permanently deletes untracked files.",
      },
      {
        re: /\bgit\s+push\b.*(\s--force\b|\s-f\b|\s--force-with-lease\b)/i,
        msg: "Force-pushing rewrites remote git history.",
      },
      {
        re: /\bgit\s+(checkout\s+--\s+\.|restore\s+\.)(\s|$)/i,
        msg: "Discarding all unstaged workspace edits requires confirmation.",
      },
      {
        re: /\b(drop\s+database|drop\s+table|truncate\s+table)\b/i,
        msg: "Destructive SQL schema/data statement requires confirmation.",
      },
    ];

    for (const rule of forceAskPatterns) {
      if (rule.re.test(cmd)) {
        respond({
          decision: "force_ask",
          reason: `Safety Gate Check: ${rule.msg}`,
        });
      }
    }

    respond({ decision: "allow" });
  }

  respond({ decision: "allow" });
}

main().catch(() => {
  respond({ decision: "allow" });
});
