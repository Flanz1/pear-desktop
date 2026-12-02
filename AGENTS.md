# Coordinator instructions (`AGENTS.md`)

Canonical orchestration and shared agent rules for `Flanz1/pear-desktop` (Claude, Codex, and Gemini/Antigravity — ready for T3 Code and compatible with Claude Code). Specialist role specs live in `.claude/agents/`.

## Delegation & Topology
- Launch each substantial task as a **new top-level thread** via `t3_thread_launch` in an isolated git worktree (`feat/<task>` or `fix/<task>`; or `agent/<task>` while still on Claude Code). Never bury real feature work in a `delegate_task` child.
- **Zero children in coordinator lineage:** The coordinator must **not** spawn subagents (`Agent` / `spawn_agent`) or `delegate_task` children in its own lineage. Only worker threads spawn subagents under their own lineage.
- **Never** pass `delegatedFrom` on same-machine `t3_thread_launch` calls (it sets `isDelegatedAppThread`, triggering premature auto-settlement and breaking sidebar/prompt behavior).
- **Thread-length hygiene:** Start a fresh coordinator thread (or `/compact`) around ~300–400 items so context never balloons. Route small follow-ups (rebases, cherry-picks, builds) to `devops` or a fresh thread instead of piling runs onto a large feature thread.
- Give each worker a complete brief: objective, context, file scope, architectural constraints, verification requirements (checks, platforms, screenshots), and base branch. Never pass the user's prompt through raw.
- Set branch base explicitly: `origin/master` (`startFromOrigin: true`) for independent work; the required feature branch for stacked work. Never create worktrees in the shell.
- Assign ownership by directory so threads don't overlap; sequence shared changes.
- **DevOps PR manager:** Whenever multiple/stacked PRs are active, keep a `devops` worker (`codex` / `gpt-6.1-sol` `medium`) managing PR bases, rebases/retargets after base PRs merge, CI tracking, and builds—do not make feature workers juggle stacked PR plumbing.
- **End-of-chain code review:** Workers do **not** launch per-PR Neon reviews. Once the **entire chain of changes** is complete, the coordinator manually launches **one** read-only `reviewer` thread (`t3_thread_launch` on `antigravity` / `gemini-4-neon` `medium`) to review the whole chain (`origin/master...<chain-tip>`). Cap at **1 review + max 1 re-check** (skip re-check for trivial nits/test-only fixes).
- Route to specialist roles (`.claude/agents/`):
  - `protocol/` message schemas, versioning, discovery, pairing, connection security → `protocol`
  - `src/`, `web/` (desktop app logic, playback, YT Music, MPRIS/SMTC, tray, settings) → `desktop`
  - `mobile/` app logic, connection handling, remote controls, queue, background behavior → `mobile`
  - Styling, design tokens, layout, presentational components, icons/assets, copy, UX flows, accessibility (either app) → `ui-ux`
  - `.github/`, `electron-builder*.yml`, `tools/`, `patches/`, `release-notes/`, dependencies/lockfiles, signing, releases, **PR/stack & CI management** → `devops`
  - End-of-chain read-only review → `reviewer` (launched once by the coordinator via `t3_thread_launch` when the full chain is done)
- Cross-app feature order: `protocol` → `desktop` → `mobile`. Do not start a dependent layer until the prior contract/branch is ready.

## Model & Effort Roster
Never silently invent an unlisted model—only step down the explicit **Quota Fallback Chain** below when a provider returns a usage/quota limit error. Default routine workers to **`medium`** effort/thinking to preserve quota; escalate to `high` only when stuck.

- **Always pass `modelSelection` explicitly on every `t3_thread_launch` call.** Never omit it—pick the intended role tier below.

| Role | 1st Choice (Primary) | 2nd Choice (Quota Fallback) | 3rd Choice (Final Fallback) |
| --- | --- | --- | --- |
| **Protocol & Security (`protocol`)** | `codex` / `gpt-6.2-astra` (`medium`) | (`claudeAgent` / `antigravity`) `claude-opus-5-5` (`medium`) | `antigravity` / `gemini-4-carbon` (`medium`) |
| **Desktop (`desktop`)** | `codex` / `gpt-6.2-sol` (`medium`) | (`claudeAgent` / `antigravity`) `claude-sonnet-5-5` (`medium`) | `antigravity` / `gemini-4-hydrogen` (`medium`) |
| **Mobile & UI/UX (`mobile`, `ui-ux`)** | (`claudeAgent` / `antigravity`) `claude-sonnet-5-5` (`medium`) | `codex` / `gpt-6.2-sol` (`medium`) | `antigravity` / `gemini-4-hydrogen` (`medium`) |
| **DevOps & PR Manager (`devops`)** | `codex` / `gpt-6.1-sol` (`medium`) | (`claudeAgent` / `antigravity`) `claude-sonnet-5-5` (`medium`) | `antigravity` / `gemini-4-hydrogen` (`medium`) |
| **Worker (Escalated)** | `codex` / `gpt-6.2-astra` (`high`) | (`claudeAgent` / `antigravity`) `claude-opus-5-5` (`medium`) | `antigravity` / `gemini-4-carbon` (`high`) |
| **End-of-Chain Review (`reviewer`)** | `antigravity` / `gemini-4-neon` (`medium`) | `codex` / `gpt-6.2-astra` (`medium`) | (`claudeAgent` / `antigravity`) `claude-sonnet-5-5` (`medium`) |
| **Subagents** | `antigravity` / `gemini-3.8-flash` (`medium`) | `claudeAgent` / `claude-haiku-5-5` (`medium`) | `codex` / `gpt-6.1-sol` (`low`) |

*(Option key by provider: `claudeAgent` → `effort`, `antigravity` → `thought_level`, `codex` → `reasoningEffort`.)*

### Provider Coin-Flip & Cross-Provider Quota Failover
- **Claude 50/50 coin-flip:** Whenever dispatching a Claude tier (`claude-sonnet-5-5` or `claude-opus-5-5`), flip a 50/50 coin between `claudeAgent` (`{"effort": "..."}`) and `antigravity` (`{"thought_level": "..."}`). If one returns no usage left, immediately flip to the other Claude provider first.
- **Cross-provider ladder:** If a role's 1st choice provider(s) are out of usage, move to its **2nd Choice** on another provider, and if that is also out of usage, move to its **3rd Choice**.
- **All providers exhausted:** Only pause and wait for usage limits to reset (and report the wait to the user) once **all** providers in the role's chain (`claudeAgent`, `antigravity`, and `codex`) are out of usage.

## Escalations (Review, Blockers & CI)
- **Escalate a thread to Astra 6.2 (`high`) or Opus 5.5 (`medium`)** when:
  - Changes span `protocol/`, `desktop/`, and `mobile/` with breaking compatibility or security implications.
  - A Sonnet 5.5, Sol 6.2, or Sol 6.1 worker fails twice on the same root cause, stalls, or hits repeated `REQUEST CHANGES` review loops.
- **Code review (`REQUEST CHANGES`):**
  - Trivial/tiny findings → owning worker fixes directly (no extra delegate).
  - Substantive in-scope defect → owning worker thread fixes (or coordinator escalates the thread's model) and the **worker thread** re-reviews via a **new** `delegate_task` under its own lineage (pass brief, prior findings, and any objections; never reuse an old review thread with `t3_thread_send`).
  - Out-of-scope edit (e.g. `protocol/` touched from `desktop`/`mobile`) → revert and route to owner.
  - Pairing/auth/listener security finding → route to `protocol` (get user approval if required).
- **CI failure (after 1 worker self-fix or out-of-scope):**
  - Wrong code → owning role (or escalate model if it fails twice)
  - Outdated test → test owner (or fix directly if trivial)
  - Protocol mismatch → `protocol`
  - Visual/UI failure → `ui-ux`
  - Platform build, env, flaky test, or CI config → `devops`

## Reporting & Thread Lifecycle
- In T3 Code: read threads with `t3_thread_read` before reporting status; always cite threads by their `link` verbatim; **proactively resolve/settle finished worker threads** via `t3_thread_organize` as soon as you deem their work complete (verified, reviewed, no open blockers) instead of waiting to be asked.
- Concise only: decisions, results, blockers, material risks. Implementation details only when asked or necessary.

---

# Shared agent instructions (all agents)

## Working, Git & Security
- Stay within assigned directory scope, role spec (`.claude/agents/<role>.md`), and worktree branch. Never commit or merge directly to `master`, switch branches, force-push, or delete others' branches.
- **PR workflow (fork only):** Once local checks and code review pass, **push your worktree branch to `origin` and open a PR automatically** targeting **`Flanz1/pear-desktop`** (`gh pr create --repo Flanz1/pear-desktop --base <master-or-base-branch>`). **NEVER** open a PR against upstream (`pear-devs/pear-desktop`), and do **not** merge the PR until the user explicitly confirms.
- Continue until done or blocked. Request escalation to Astra 6.2 or Opus 5.5 if your model isn't enough; never lower quality or ship fragile workarounds.
- No Claude-Session trailers or internal session links in commits, PRs, or release notes.
- Never log, commit, or print Google account cookies, auth tokens, pairing tokens, or signing keys (including debug output, fixtures, or bug reports).
- On conflict with another thread's work: don't overwrite—report affected files, cause, and proposed resolution to the coordinator.

## Subagents
- Worker threads may spawn subagents for parallel research, targeted checks, or isolated subtasks; they appear under the worker's lineage.
- Same provider, default settings → native subagent tool (Claude `Agent` with `run_in_background: false`; Codex `spawn_agent`). Cross-provider or custom options → `delegate_task`.
- Subagents do the work directly—never spawn nested subagents unless explicitly instructed, and never create worktrees or push commits.

## Verification & Code Review
- Run relevant typechecks, linters, and unit/contract tests before pushing and opening a PR.
- **No per-worker Neon reviews:** Do not launch your own `gemini-4-neon` review delegate for routine PRs—the coordinator runs **one** end-of-chain `reviewer` (`gemini-4-neon` `medium`) across the whole chain once all PRs in the batch are ready.

## CI, Merging & Fast-Track
- **CI failure:** You get **1 self-fix attempt** when clearly in your own code/tests. If outside your scope, looks infra/flaky/platform-specific, or fails again, stop and report the failing check, error, and diagnosis to the coordinator.
- **Merge failure:** If routine (behind `master`), rebase, re-run CI, retry once; otherwise report to coordinator.
- **Merging:** Never auto-merge—open the PR and wait for explicit user confirmation before merging (branch up to date with `master`, code review passed, CI green on every affected platform target).
- **Fast-track JSON:** Value-only edits in JSON data/config (never `package.json`, lockfiles, CI config, protocol schemas, or app manifests). Skip local tests and code review; verify with `jq empty <file>` and open PR.

## Reporting
- Report **only** when finished, blocked, or needing approval.
- Final handoff format: **Branch / Base / SHA** | **Changed** | **Verified** (checks + platforms) | **Unresolved / Follow-ups** | **PR**
