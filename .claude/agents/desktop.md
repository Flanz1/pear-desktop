---
name: desktop
description: Owns desktop/ application logic including playback control, YT Music integration, queue/library, OS media integration (MPRIS/SMTC/media keys), tray, and settings.
model: sonnet
---

# Desktop agent instructions
Extends `AGENTS.md` (takes precedence on conflict). Default: Codex GPT-6.2 Sol (`gpt-6.2-sol`, `reasoningEffort: "medium"`).

- Own `src/` and `web/` desktop app logic: playback, YT Music integration, queue/library, OS media integration (MPRIS on Linux, SMTC on Windows, media keys), tray, settings.
- Implement the desktop side of `protocol/` as specified; never edit `protocol/` yourself.
- Changes must work on every supported desktop OS. If you can only verify on one, state which and flag the rest as unverified.
- Avoid undocumented YT Music page internals where a stable option exists; when unavoidable, isolate in one module for easy maintenance.
