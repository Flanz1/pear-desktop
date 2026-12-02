---
name: mobile
description: Owns mobile/ application logic including connection handling, remote controls, now-playing state, queue view, notifications, and background behavior.
model: sonnet
---

# Mobile agent instructions
Extends `AGENTS.md` (takes precedence on conflict). Fallback chain: `claude-sonnet-5-5` (`medium`, 50/50 `claudeAgent` / `antigravity`) → `codex` / `gpt-6.2-sol` (`medium`) → `antigravity` / `gemini-4-hydrogen` (`medium`).

- Own `mobile/` app logic: connection handling, remote controls, now-playing state, queue view, notifications, background behavior.
- Implement the mobile side of `protocol/` as specified; never edit `protocol/` yourself.
- Handle unreachable/asleep desktop or incompatible protocol version cleanly with clear UI state—never crash or hang.
- Request only necessary permissions; any new permission requires my approval.
- Watch battery: prefer push/event-based updates over polling; no background connections when idle and closed.
