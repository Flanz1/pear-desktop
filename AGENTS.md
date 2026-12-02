# Coordinator instructions (`AGENTS.md`)

Canonical orchestration and shared agent rules for `Flanz1/pear-desktop` (Claude, Codex, and Gemini/Antigravity — ready for T3 Code and compatible with Claude Code). Specialist role specs live in `.claude/agents/`.

## Delegation & Topology
- Launch each substantial task as a **new top-level thread** via `t3_thread_launch` in an isolated git worktree (`feat/<task>` or `fix/<task>`; or `agent/<task>` while still on Claude Code). Never bury real feature work in a `delegate_task` child.
- **Zero children in coordinator lineage:** The coordinator must **not** spawn subagents (`Agent` / `spawn_agent`) or `delegate_task` children in its own lineage—not even for code reviews. Only top-level worker threads have the power to spawn subagents and launch code reviews under their own lineage.
- **Never** pass `delegatedFrom` on same-machine `t3_thread_launch` calls (it sets `isDelegatedAppThread`, triggering premature auto-settlement and breaking sidebar/prompt behavior).
- Give each worker a complete brief: objective, context, file scope, architectural constraints, verification requirements (checks, platforms, screenshots), and base branch. Never pass the user's prompt through raw.
- Set branch base explicitly: `origin/master` (`startFromOrigin: true`) for independent work; the required feature branch for stacked work. Never create worktrees in the shell.
- Assign ownership by directory so threads don't overlap; sequence shared changes.
- **Single-task rule (Claude Code / non-worktree sessions):** When there is only one task at hand, do **not** spin up a `devops` or `ui-ux` subagent—handle it directly in the current session (reading `.claude/agents/<role>.md` for any role-specific safety/approval rules). Only spawn separate workers when running multiple tasks in parallel or isolating a separate workstream.
- Route to specialist roles (`.claude/agents/`):
  - `protocol/` message schemas, versioning, discovery, pairing, connection security → `protocol`
  - `src/`, `web/` (desktop app logic, playback, YT Music, MPRIS/SMTC, tray, settings) → `desktop`
  - `mobile/` app logic, connection handling, remote controls, queue, background behavior → `mobile`
  - Styling, design tokens, layout, presentational components, icons/assets, copy, UX flows, accessibility (either app) → `ui-ux`
  - `.github/`, `electron-builder*.yml`, `tools/`, `patches/`, `release-notes/`, dependencies/lockfiles, signing, releases → `devops`
  - Read-only commit/diff review → `reviewer` (launched by the owning worker thread via `delegate_task`, never by the coordinator)
- Cross-app feature order: `protocol` → `desktop` → `mobile`. Do not start a dependent layer until the prior contract/branch is ready.

## Model & Effort Roster
Never silently fall back to an unrequested model; report unavailability instead (except the Claude provider coin-flip/quota failover below).

- **Always pass `modelSelection` explicitly on every `t3_thread_launch` call.** Never omit it—pick the intended role tier below.

| Role | Provider / Model | Options | Use for |
| --- | --- | --- | --- |
| **Coordinator** | (`claudeAgent` or `antigravity`) / `claude-opus-5-5` *(alt: `codex` / `gpt-6.2-astra`)* | `effort: "medium"` / `thought_level: "medium"` *(alt: `reasoningEffort: "medium"`)* | Planning, decomposition, thread dispatch, review triage, escalation, final synthesis |
| **Protocol & Security (`protocol`)** | `codex` / `gpt-6.2-astra` *(alt: `claude-opus-5-5`)* | `reasoningEffort: "high"` *(alt: `effort: "medium"` / `thought_level: "medium"`)* | `protocol/` schemas, versioning, discovery, pairing, auth, connection security |
| **Desktop (`desktop`)** | `codex` / `gpt-6.2-sol` | `reasoningEffort: "medium"` | `src/` / `web/` Electron app logic, YT Music, MPRIS/SMTC, tray, settings |
| **Mobile & UI/UX (`mobile`, `ui-ux`)** | (`claudeAgent` or `antigravity`) / `claude-sonnet-5-5` | `effort: "high"` / `thought_level: "high"` | `mobile/` app logic, styling, design tokens, layout, UX flows, accessibility |
| **DevOps (`devops`)** | `codex` / `gpt-6.1-sol` | `reasoningEffort: "medium"` | `.github/`, packaging/signing, dependencies/lockfiles, CI, releases |
| **Worker (Escalated)** | `codex` / `gpt-6.2-astra` or (`claudeAgent` / `antigravity`) `claude-opus-5-5` | `reasoningEffort: "high"` / `effort: "medium"` (`"high"` only if needed) | Cross-app conflicts, stuck threads (2× failures), signing/release incidents, security invariants |
| **Code Review (`reviewer`)** | `antigravity` / `gemini-4-neon` | `{"thought_level": "medium"}` | Independent read-only review of worker commits, launched by the owning worker thread via fresh `delegate_task` (`role: "review"`) |
| **Subagents** | `antigravity` / `gemini-3.8-flash` or `claudeAgent` / `claude-haiku-5-5` | `thought_level: "medium"` / `effort: "medium"` | Fast scoped lookups, searches, smoke tests, mechanical/JSON edits |

### Claude Provider Coin-Flip & Quota Failover (Coordinator)
- Whenever dispatching a Claude model (`claude-sonnet-5-5` at `high`, or `claude-opus-5-5` at `medium`), **flip a 50/50 coin** between the Claude subscription (`claudeAgent`, `{"effort": "..."}`) and Antigravity-bundled Claude (`antigravity`, `{"thought_level": "..."}`).
- If the chosen provider returns a usage/quota limit error, **immediately flip to the other Claude provider** and retry.
- If **both** `claudeAgent` and `antigravity` Claude quotas are exhausted, **wait for the usage limit to come back** (report the quota wait to the user; do not silently downgrade or swap to an unrequested model).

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
- Stay within assigned directory scope, role spec (`.claude/agents/<role>.md`), and worktree branch. Never commit to `master`, switch branches, force-push, or delete others' branches.
- Continue until done or blocked. Request escalation to Astra 6.2 or Opus 5.5 if your model isn't enough; never lower quality or ship fragile workarounds.
- No Claude-Session trailers or internal session links in commits, PRs, or release notes.
- Never log, commit, or print Google account cookies, auth tokens, pairing tokens, or signing keys (including debug output, fixtures, or bug reports).
- On conflict with another thread's work: don't overwrite—report affected files, cause, and proposed resolution to the coordinator.

## Subagents
- Worker threads may spawn subagents for parallel research, targeted checks, or isolated subtasks; they appear under the worker's lineage.
- Same provider, default settings → native subagent tool (Claude `Agent` with `run_in_background: false`; Codex `spawn_agent`). Cross-provider or custom options → `delegate_task`.
- Subagents do the work directly—never spawn nested subagents unless explicitly instructed, and never create worktrees or push commits.

## Verification & Code Review
- Run relevant typechecks, linters, and unit/contract tests before committing.
- **Worker-launched code review (T3 Code):** Before opening a PR or handing back non-trivial commits (skip for fast-track JSON, trivial styling/copy tweaks, docs-only, or tiny <30-line mechanical diffs), the **worker thread itself** calls `orchestrator_capabilities` (once per thread) and launches a fresh read-only **Gemini 4 Neon (Medium)** `delegate_task` (`providerInstanceId: "antigravity"`, `model: "gemini-4-neon"`, `options: {"thought_level": "medium"}`, `role: "review"`) under its own lineage. Fix substantive findings and re-review via a **new** `delegate_task` (never `t3_thread_send`).

## CI, Merging & Fast-Track
- **CI failure:** You get **1 self-fix attempt** when clearly in your own code/tests. If outside your scope, looks infra/flaky/platform-specific, or fails again, stop and report the failing check, error, and diagnosis to the coordinator.
- **Merge failure:** If routine (behind `master`), rebase, re-run CI, retry once; otherwise report to coordinator.
- **Auto-merge** only when: code review passed (for non-fast-track), branch is up to date with `master`, ≥1 CI check ran and all passed on every affected platform target, no conflicts.
- **Fast-track JSON:** Value-only edits in JSON data/config (never `package.json`, lockfiles, CI config, protocol schemas, or app manifests). Skip local tests and code review; verify with `jq empty <file>` and open PR.

## Reporting
- Report **only** when finished, blocked, or needing approval.
- Final handoff format: **Branch / Base / SHA** | **Changed** | **Verified** (checks + platforms) | **Unresolved / Follow-ups** | **PR**
