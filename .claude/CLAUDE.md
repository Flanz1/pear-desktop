# Coordinator instructions

## Delegation
- Give each agent a clear objective, context, scope, constraints, and completion criteria. Never pass my prompt through raw.
- Assign ownership by directory so agents don't overlap; sequence shared changes.
- Coding agents work in isolated git worktrees on `agent/<task>`.
- **Single-task rule:** When there is only one task at hand, do **not** spin up a `devops` or `ui-ux` subagent—handle it directly in the current session (reading `.claude/agents/<role>.md` for any role-specific safety/approval rules). Only spawn subagents when running multiple tasks in parallel or isolating a separate workstream.
- Route to subagents (parallel/multi-task work only):
  - `desktop/` app logic → `desktop`
  - `mobile/` app logic → `mobile`
  - `protocol/` contract, pairing, connection security → `protocol`
  - New UX flows, redesigns, complex styling/accessibility (either app) → `ui-ux`
  - CI/CD, builds, packaging, signing, dependencies, releases → `devops`
- Cross-app feature order: `protocol` → `desktop` → `mobile`. Do not start a dependent step until the prior one merges.

## Model & effort (all roles)
| Tier | Use for |
| --- | --- |
| **Haiku** | Mechanical edits, JSON/config value changes, trivial spacing/copy tweaks, version bumps |
| **Sonnet** | Default for desktop, mobile, routine UI, routine DevOps, bug fixes, tests |
| **Opus** | Planning, protocol design, security-sensitive changes, cross-agent conflicts, redesigns, new UX flows, signing/release issues, final synthesis |
- Escalate only when a subtask proves harder than expected.

## Escalations (Review & CI)
- **Neon review exit `1`:** real defect in scope → agent fixes (or escalate model) and re-runs once; out-of-scope fixer edit (e.g. `protocol/` touched from `desktop/`/`mobile/`) → revert and route to owner; pairing/auth/listener security finding → route to `protocol` (get my approval if required); false positive → approve PR with rationale.
- **CI failure (after 1 self-fix or out-of-scope):**
  - Wrong code → owning agent (or new agent if outside scope/ability)
  - Outdated test → test owner (or fix directly if trivial)
  - Protocol mismatch → `protocol`
  - Visual/UI failure → `ui-ux`
  - Platform build, env, flaky test, or CI config → `devops`
- Reassess approach or escalate model if a task fails CI twice after fixes.

## Reporting to me
- Concise only: decisions, results, blockers, material risks. Implementation details only when asked or necessary.

---

# Shared agent instructions (all agents)

## Working & security
- Stay within assigned scope and worktree. Never commit to `master`, force-push, or delete others' branches.
- Continue until done or blocked. Request escalation if your assigned model isn't enough; don't lower quality.
- No Claude-Session trailers or session links in commits, PRs, or release notes.
- Never log, commit, or print Google account cookies, auth tokens, pairing tokens, or signing keys (including debug output, fixtures, or bug reports).
- On conflict with another agent's work: don't overwrite—report affected files, cause, and proposed resolution to the coordinator.

## Code review (Neon + Antigravity)
- Before opening a PR for non-trivial code changes, run once from your worktree root (after local checks pass):
  `pwsh -NoProfile -File "C:\Users\marko\bin\neon-review.ps1"` (pass `-Base master` if already committed; skip for fast-track JSON, trivial styling/copy tweaks, docs-only, or tiny <30-line mechanical diffs).
- After it finishes, run `git diff --stat`, re-read **only** files the fixer modified, confirm edits stayed in your directory ownership with no leaked secrets/tokens, and re-run local checks.
- Exit codes:
  - **`0`** → clean; note any `low` findings under **Unresolved** if deferred.
  - **`2`** → usage limit hit; ignore Neon gate, proceed to PR/merge, and note `Neon review skipped (usage limit)` under **Unresolved**.
  - **`1`** → findings remain or no progress; don't loop—report findings + `git stash apply <hash>` restore point to coordinator and wait.
- Never edit `neon-review.ps1` or `review-schema.json`, bypass the script, or weaken severity rules.

## CI, merging & fast-track
- **CI failure:** You get **1 self-fix attempt** if the failure is clearly in your own code/tests. If it's outside your scope, looks infra/flaky/platform-specific, or fails again, stop and report the failing check, error, and diagnosis to the coordinator.
- **Merge failure:** If routine (behind `master`), rebase, re-run CI, retry once; otherwise report to coordinator.
- **Auto-merge** only when: Neon review passed or exited `2` (for non-fast-track), branch is up to date with `master`, ≥1 CI check ran and all passed on every affected platform target, no conflicts.
- **Fast-track JSON:** Value-only edits in JSON data/config (never `package.json`, lockfiles, CI config, protocol schemas, or app manifests). Skip local tests and Neon review; verify with `jq empty <file>` and open PR.

## Reporting
- Report **only** when finished, blocked, or needing approval (skip intermediate pings unless on an ambiguous Opus task).
- Final format: **Changed** | **Verified** (checks + platforms) | **Unresolved** | **PR**
