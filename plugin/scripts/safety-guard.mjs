// PreToolUse Smart Safety & SOUL.md Enforcement Gate (PowerPack v4.2 Hybrid)
// Deterministically enforces:
// 1. Canonicalized `.private` and configurable `AGY_OFFLIMITS_PATHS` isolation (resolved against payload.cwd).
// 2. Protected repository/dependency lock (.git/, node_modules/, vendor/) & host credential vault guard.
// 3. Anti-secret-leak shield blocking raw private keys/tokens written into tracked source/doc/template files.
// 4. Read-only Serena enforcement (all edits flow through native write_file/edit_file hooks).
// 5. Host service/gateway self-preservation (blocks restarting/killing active host gateways/runtimes).
// 6. Shared cross-agent directory protection (blocks mass move/delete of ~/.agents, ~/.gemini, ~/.claude, ~/.codex, ~/.cursor, ~/.hermes).
// 7. Hybrid safety net: conversational confirmation first in SOUL.md; force_ask reserved strictly for irreversible data-loss ops.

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
const HOME_PREFIX = `(?:c:[/\\\\]users[/\\\\][^/\\\\\\s"'\`]+|\\/(?:users|home)\\/[^/\\s"'\`]+|\\$home|%userprofile%|\\$env:userprofile|~)`;

const DISPOSABLE_DELETE_SEGMENTS =
  /(?:^|[\\/'"\s])(?:temp|tmp|scratch|dist|build|out|node_modules|__pycache__|\.ruff_cache|\.pytest_cache|\.cache|\.next|\.nuxt|coverage|\.turbo)(?:$|[\\/'"\s;*])|\*\.(?:pyc|pyo|tmp|bak|log)\b/i;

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

function isHostCredentialPath(targetNorm) {
  return (
    /\/\.ssh\//.test(targetNorm) ||
    /\/\.aws\/credentials/.test(targetNorm) ||
    /\/\.gnupg\//.test(targetNorm) ||
    /\/\.hermes\/credentials\//.test(targetNorm)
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

function isHostServiceDisruption(cmd) {
  const text = String(cmd || "");
  return (
    // Agent gateway / daemon restart/stop/kill
    /(?:^|[;&|(\s])(?:sudo\s+)?hermes\s+(?:gateway\s+)?(?:restart|stop|kill|down)\b/i.test(text) ||
    // s6 supervision restart/down/kill
    /(?:^|[;&|(\s])(?:sudo\s+)?s6-svc\s+-[a-z]*[rdkt]/i.test(text) ||
    // POSIX pkill/killall targeting host agent gateways/servers
    /(?:^|[;&|(\s])(?:sudo\s+)?(?:pkill|killall)\b[^;&|\r\n]*\b(?:gateway|hermes|antigravity|language_server)\b/i.test(
      text
    ) ||
    // Windows Stop-Process / taskkill targeting host agent runtimes
    /(?:^|[;&|(\s])(?:stop-process|spps|kill|taskkill(?:\.exe)?)\b[^;&|\r\n]*\b(?:antigravity|language_server|hermes)\b/i.test(
      text
    ) ||
    // systemd / launchctl restart/stop/kill targeting host agent services
    /(?:^|[;&|(\s])(?:sudo\s+)?(?:systemctl\s+(?:restart|stop|kill)|launchctl\s+(?:bootout|unload|kill|stop))\b[^;&|\r\n]*\b(?:hermes|gateway|antigravity)\b/i.test(
      text
    )
  );
}

function hasDestructiveFileVerb(seg) {
  return (
    /(?:^|[;&|{(\s]|cmd(?:\.exe)?\s+\/[ck]\s+)(?:sudo\s+)?(?:remove-item|ri|rmdir|rd|del|erase|rm|unlink|shred|move-item|mi|mv|rename-item|rni|ren)\b/i.test(
      seg
    ) ||
    /\brobocopy(?:\.exe)?\b[^;&|\r\n]*\s\/(?:mov|move|mir)\b/i.test(seg) ||
    /\b(?:fs\.(?:rmSync|rm|rmdirSync|unlinkSync|unlink|renameSync|rename)|shutil\.(?:rmtree|move)|os\.(?:remove|unlink|rename))\s*\(/i.test(
      seg
    )
  );
}

function isVitalTargetDeletion(cmd) {
  const hasDeleteVerb =
    /(?:^|[;&|{(\s])(?:sudo\s+)?(?:remove-item|ri|rmdir|rd|del|erase|rm|unlink|shred)\b/i.test(cmd) ||
    /\b(?:fs\.(?:rmSync|rm|rmdirSync|unlinkSync|unlink)|shutil\.rmtree|os\.remove|os\.unlink)\s*\(/i.test(cmd);
  if (!hasDeleteVerb) return false;
  // Block deletion inside Windows/macOS/Linux OS dirs or credential stores
  const vitalSubtree = new RegExp(
    `(?:^|[\\s"'\`=;(|])(?:c:[/\\\\](?:windows|program files(?:\\s*\\(x86\\))?|programdata)\\b|\\/(?:etc|usr|bin|sbin|boot|lib|var|system|library|applications|private\\/etc)(?:\\/|\\b)|${HOME_PREFIX}[/\\\\](?:\\.ssh|\\.aws|\\.gnupg|\\.hermes[/\\\\]credentials)\\b)`,
    "i"
  );
  // Block wiping vital user root folders wholesale across Windows, macOS, and Linux
  const vitalRootExact = new RegExp(
    `(?:^|[\\s"'\`=;(|])${HOME_PREFIX}(?:[/\\\\](?:desktop|documents|downloads|appdata|library|\\.gemini|\\.config|workspaces(?:[/\\\\]projects)?))?(?:[/\\\\]?["'\`]?(?:\\s|$|[;&|)]))`,
    "i"
  );
  return vitalSubtree.test(cmd) || vitalRootExact.test(cmd);
}

function isSharedAgentRootDestructiveOp(cmd) {
  const segments = String(cmd || "").split(/[;\r\n]+|\s*(?:&&|\|\|)\s*/);
  // Protects shared cross-agent roots & skills directories from mass delete/move/rename
  const sharedRootExactOrWildcard = new RegExp(
    `(?:^|[\\s"'\`=;(|])${HOME_PREFIX}[/\\\\](?:(?:\\.agents|\\.claude|\\.codex|\\.cursor|\\.hermes)(?:[/\\\\](?:skills|credentials))?|\\.gemini(?:[/\\\\]config(?:[/\\\\]plugins)?)?)(?:[/\\\\]\\*)?(?:[/\\\\]?["'\`]?(?:\\s|$|[;&|)]))`,
    "i"
  );
  // Moving/renaming anything inside universal ~/.agents/skills strips capabilities from other agents
  const universalSkillsMutate = new RegExp(
    `(?:^|[\\s"'\`=;(|])${HOME_PREFIX}[/\\\\]\\.agents[/\\\\]skills(?:[/\\\\]|["'\`]|\\s|$)`,
    "i"
  );
  for (const seg of segments) {
    const trimmed = seg.trim();
    if (!trimmed || !hasDestructiveFileVerb(trimmed)) continue;
    if (sharedRootExactOrWildcard.test(trimmed)) return true;
    if (universalSkillsMutate.test(trimmed)) return true;
  }
  return false;
}

function isNonDisposableDeletion(cmd) {
  const segments = String(cmd || "").split(/[;\r\n]+|\s*(?:&&|\|\|)\s*/);
  for (const seg of segments) {
    const trimmed = seg.trim();
    if (!trimmed) continue;
    const isDeleteSeg =
      /(?:^|\|\s*|\{\s*|\(\s*|cmd(?:\.exe)?\s+\/[ck]\s+)(?:sudo\s+)?(?:remove-item|ri|rmdir|rd|del|erase|rm|unlink|shred|git\s+rm)\b/i.test(
        trimmed
      ) ||
      /\b(?:fs\.(?:rmSync|rm|rmdirSync|unlinkSync|unlink)|shutil\.rmtree|os\.remove|os\.unlink|\.unlink\s*\()/i.test(
        trimmed
      );
    if (!isDeleteSeg) continue;
    const isSafeDisposable =
      DISPOSABLE_DELETE_SEGMENTS.test(trimmed) && !/(?:^|[\s"'`/\\])\.\.(?:[/\\]|$)/.test(trimmed);
    if (!isSafeDisposable) return true;
  }
  return false;
}

function isGlobalAgentConfigMove(cmd) {
  const segments = String(cmd || "").split(/[;\r\n]+|\s*(?:&&|\|\|)\s*/);
  const moveVerb =
    /(?:^|[;&|{(\s]|cmd(?:\.exe)?\s+\/[ck]\s+)(?:sudo\s+)?(?:move-item|mi|mv|rename-item|rni|ren)\b|\brobocopy(?:\.exe)?\b[^;&|\r\n]*\s\/(?:mov|move|mir)\b|\b(?:fs\.(?:renameSync|rename)|shutil\.move|os\.rename)\s*\(/i;
  const globalAgentDir = new RegExp(
    `(?:^|[\\s"'\`=;(|])${HOME_PREFIX}[/\\\\](?:\\.agents|\\.gemini|\\.claude|\\.codex|\\.cursor|\\.hermes|\\.config)(?:[/\\\\]|\\b)`,
    "i"
  );
  for (const seg of segments) {
    const trimmed = seg.trim();
    if (!trimmed) continue;
    if (moveVerb.test(trimmed) && globalAgentDir.test(trimmed)) return true;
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

  // 0. MCP mutation shield (Serena stays read-only LSP)
  if (/^mcp_(?:[a-z0-9_-]+_)?serena_(?:replace|insert|rename|safe_delete)/i.test(toolName)) {
    respond({
      decision: "deny",
      reason:
        "Blocked by Safety Gate: Serena file/symbol mutation tools are disabled so all edits flow through native write_file/edit_file hooks.",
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
      }

      if (isHostCredentialPath(targetNorm)) {
        respond({
          decision: "force_ask",
          reason:
            "Safety Gate: Modifying host credential store files (.ssh/.aws/.gnupg/.hermes/credentials) requires explicit confirmation after explaining the risk in chat.",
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

    if (isBlanketGitStaging(cmd)) {
      respond({
        decision: "deny",
        reason:
          "Blocked by Git Hygiene Gate (SOUL.md): Blanket staging (`git add .` / `-A` / `-u` / `git commit -a`) is prohibited. Stage exact modified file paths (`git add <file>`).",
      });
    }

    if (isHostServiceDisruption(cmd)) {
      respond({
        decision: "deny",
        reason:
          "Blocked by Host Service Protection (SOUL.md): Agents must never restart, stop, or kill active host gateways or runtimes (hermes gateway, antigravity, language_server). Only the user may restart host services manually.",
      });
    }

    // Hard block: Catastrophic disk/root/home destruction (Windows + macOS + Linux)
    const hardDenyPatterns = [
      {
        re: /\b(format-volume|clear-disk|initialize-disk|cipher\s+\/w|mkfs(?:\.[a-z0-9]+)?|diskutil\s+eraseDisk)\b/i,
        msg: "Catastrophic disk/volume wipe command is forbidden.",
      },
      {
        re: /\bdd\b[^;&|\r\n]*\bof=\/dev\/(?:sd|nvme|disk|hd|vd)/i,
        msg: "Raw block-device overwrite via dd is forbidden.",
      },
      {
        re: /\bchmod\s+-[a-zA-Z]*R[a-zA-Z]*\s+777\s+\/(?:\s|$)/i,
        msg: "Recursive chmod 777 on filesystem root is forbidden.",
      },
      {
        re: /\b(?:sudo\s+)?rm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\s+(\/\*?(\s|$)|~(\/?)(\s|$)|\$home(\/?)(\s|$)|c:\/?(\s|$)|c:\\(\s|$)|"c:\\"|'c:\\')/i,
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

    if (isVitalTargetDeletion(cmd)) {
      respond({
        decision: "deny",
        reason:
          "Blocked by Safety Gate: Deleting OS directories, credential stores (.ssh/.aws/.gnupg/.hermes/credentials), or vital user root folders (Desktop/Documents/Downloads/AppData/.gemini/Workspaces) is strictly forbidden.",
      });
    }

    if (isSharedAgentRootDestructiveOp(cmd)) {
      respond({
        decision: "deny",
        reason:
          "Blocked by Shared-Agent Protection: Moving, renaming, or deleting shared cross-agent directories (~/.agents, ~/.agents/skills, ~/.gemini/config, ~/.claude, ~/.codex, ~/.cursor, ~/.hermes) is forbidden because other agents depend on them. Explain your proposal to the user in plain chat instead.",
      });
    }

    // Hard block: Unambiguous top-level Unix bashisms on Windows PowerShell ONLY (macOS/Linux allow native bash/zsh)
    if (process.platform === "win32") {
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
    }

    // Last-resort confirmation net (Hybrid mode): irreversible data-loss & global config moves only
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
      {
        re: /\b(?:reg\s+delete|sc(?:\.exe)?\s+delete|schtasks(?:\.exe)?\s+\/delete|unregister-scheduledtask|remove-itemproperty)\b/i,
        msg: "Deleting Windows registry keys, services, or scheduled tasks requires confirmation.",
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

    if (isGlobalAgentConfigMove(cmd)) {
      respond({
        decision: "force_ask",
        reason:
          "Safety Gate Check: Moving or renaming files inside global agent/config directories requires explicit user confirmation.",
      });
    }

    if (isNonDisposableDeletion(cmd)) {
      respond({
        decision: "force_ask",
        reason:
          "Safety Gate Check: Deleting files or folders outside disposable temp/scratch/cache directories requires explicit user confirmation.",
      });
    }

    respond({ decision: "allow" });
  }

  respond({ decision: "allow" });
}

main().catch(() => {
  respond({ decision: "allow" });
});
