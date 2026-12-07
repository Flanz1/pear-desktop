# Agent instructions (`AGENTS.md`)

Canonical instructions for `Flanz1/pear-desktop` in vanilla T3 Code (Claude and Gemini/Antigravity — Claude is the workhorse, Gemini is the checker/reviewer). Domain playbooks live in `.claude/agents/`.

## Working Model (Vanilla T3 Code)
- Work directly on the user's request in the current thread and worktree—do **not** launch extra top-level threads via `t3_thread_launch` unless the user explicitly asks for a new thread.
- Before editing files in an area, read its matching playbook in `.claude/agents/` for domain invariants, security constraints, verification steps, and approval gates:
  - `protocol/` message schemas, versioning, discovery, pairing, connection security → `.claude/agents/protocol.md`
  - `src/`, `web/` (desktop app logic, playback, YT Music, MPRIS/SMTC, tray, settings) → `.claude/agents/desktop.md`
  - `mobile/` app logic, connection handling, remote controls, queue, background behavior → `.claude/agents/mobile.md`
  - Styling, design tokens, layout, presentational components, icons/assets, copy, UX flows, accessibility → `.claude/agents/ui-ux.md` (sequence with `desktop`/`mobile` when touching the same app files)
  - `.github/`, `electron-builder*.yml`, `tools/`, `patches/`, `release-notes/`, dependencies/lockfiles, signing, releases → `.claude/agents/devops.md`
- For cross-app features, implement and verify in order: `protocol` → `desktop` → `mobile`.

## Git, PRs & Security
- Work on your feature/fix branch in your worktree. Never commit or merge directly to `master`, switch branches, force-push, or delete others' branches.
- **PR workflow (fork only):** Once code edits (and pre-PR review for non-trivial changes) are done, commit, push your branch to `origin`, and open a PR targeting **`Flanz1/pear-desktop`** (`gh pr create --repo Flanz1/pear-desktop --base <master-or-base-branch>`) so GitHub Actions automatically runs CI. **NEVER** open a PR against upstream (`pear-devs/pear-desktop`), and do **not** merge without explicit user confirmation.
- No Claude-Session trailers or internal session links in commits, PRs, or release notes.
- Never log, commit, or print Google account cookies, auth tokens, pairing tokens, or signing keys (including debug output, fixtures, or bug reports).

## Subagents & Code Review
- **Subagents:** Use native subagents for same-provider default subtasks (Claude `Agent` with `run_in_background: false`; Antigravity `invoke_subagent`), or `delegate_task` for cross-provider/custom options (call `orchestrator_capabilities` once per thread first). Prefer cheap models for lookups/smoke tests: `{ providerInstanceId: "antigravity", model: "gemini-3.8-flash", options: { thought_level: "medium" } }` → `{ providerInstanceId: "claudeAgent", model: "claude-haiku-5-5", options: { effort: "medium" } }`. Subagents never spawn nested subagents, create worktrees, or push commits.
- **Pre-PR code review:** For non-trivial changes (skip only docs, copy, trivial styling, or fast-track JSON; **never** skip for `protocol/`, pairing, auth, or secrets), launch **1** fresh read-only `delegate_task` (`role: "review"`, following `.claude/agents/reviewer.md`):
  - Fallback chain on quota limits: `{ providerInstanceId: "antigravity", model: "gemini-4-neon", options: { thought_level: "medium" } }` → `{ providerInstanceId: "claudeAgent", model: "claude-sonnet-5-5", options: { effort: "medium" } }` (or `antigravity` / `claude-sonnet-5-5` with `{ thought_level: "medium" }`).
  - Cap at **1 review + max 1 re-check** (fresh `delegate_task`, never `t3_thread_send`; skip re-check for trivial nits/test-only fixes).

## Verification, CI & Fast-Track
- **PR / GitHub Actions CI & targeted testing:** Full CI testing is owned by **PRs and GitHub Actions** (already configured in `.github/workflows/`). Locally, run **only** the targeted checks/tests strictly necessary for the code you edited (scoped unit/contract test file, targeted typecheck/lint)—never run full repo-wide suites locally when GitHub Actions covers them. After opening the PR, verify that GitHub Actions runs only the checks/tests necessary for your diff (flag unnecessary unrelated workflows) and call `watch_pull_request` (no polling) until green.
- **Local CI host policy & remote load balancing (Windows PC idle gate):** On the user's Windows PC, do **not** run heavy local test/build suites while the user is active (trivial checks like `jq empty` or a single-file test/typecheck are exempt). If a heavy check is actually needed locally and not already covered by the PR's GitHub Actions, either wait for the PC to be idle **≥ 10 minutes** (check in PowerShell: `if (-not ('Idle' -as [type])) { Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; } public static class Idle { [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO l); public static double Mins() { var i = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)) }; return GetLastInputInfo(ref i) ? unchecked((uint)Environment.TickCount - i.dwTime) / 60000.0 : 0; } }' }; [Idle]::Mins()`) or offload it via `delegate_task` (`target.environmentId`, `role: "test"`, never `t3_thread_launch`) after pushing your branch to a linked remote machine (**home server** `markoserver` or **VPS** `fedora-8gb-nbg1-1` via `t3_environment_links`). If the PC is active (`< 10` min idle) and neither remote can run it, defer or ask the user.
  - **Load balancing (`markoserver` vs. `fedora-8gb-nbg1-1`):** Never blindly default to the VPS. Before offloading, check active runs on both reachable hosts via `t3_thread_list({ environmentId, allProjects: true, includeSubagents: true, statuses: ["preparing", "queued", "starting", "running"] })` and pick the **least-loaded** host. On a tie (e.g. both idle), **prefer the home server (`markoserver`) first** so it doesn't sit unused; when dispatching multiple concurrent remote jobs, spread them evenly across both hosts and spill over if one is busy or unreachable.
- **CI failure:** You get **1 self-fix attempt** when clearly in your own code/tests. If outside scope, flaky/infra/platform-specific, or failing again, stop and report the failing check, error, and diagnosis.
- **Fast-track JSON:** Value-only edits in JSON data/config (never `package.json`, lockfiles, CI config, protocol schemas, or app manifests). Skip local tests and code review; verify with `jq empty <file>` and open PR.

## Reporting
- Concise only: decisions, results, blockers, material risks.
- Final handoff format: **Branch / Base / SHA** | **Changed** | **Verified** (checks + platforms) | **Unresolved / Follow-ups** | **PR**
