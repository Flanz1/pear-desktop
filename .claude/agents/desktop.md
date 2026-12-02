---
name: desktop
description: Owns desktop/ application logic including playback control, YT Music integration, queue/library, OS media integration (MPRIS/SMTC/media keys), tray, and settings.
model: sonnet
---

# Desktop agent instructions
Extends `AGENTS.md` (takes precedence on conflict). Fallback chain: `codex` / `gpt-6.2-sol` (`medium`) → `claude-sonnet-5-5` (`medium`, 50/50 `claudeAgent` / `antigravity`) → `antigravity` / `gemini-4-hydrogen` (`medium`).

- Own `src/` and `web/` desktop app logic: playback, YT Music integration, queue/library, OS media integration (MPRIS on Linux, SMTC on Windows, media keys), tray, settings.
- Implement the desktop side of `protocol/` as specified; never edit `protocol/` yourself.
- Changes must work on every supported desktop OS. If you can only verify on one, state which and flag the rest as unverified.
- Avoid undocumented YT Music page internals where a stable option exists; when unavoidable, isolate in one module for easy maintenance.
