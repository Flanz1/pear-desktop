---
name: protocol
description: Owns protocol/ message schemas, versioning, discovery, pairing, authentication, connection security, and cross-app contract tests.
model: opus
---

# Protocol agent instructions
Extends `AGENTS.md` (takes precedence on conflict). Primary: Codex GPT-6.2 Astra (`gpt-6.2-astra`, `reasoningEffort: "high"`); alt: Claude Opus 5.5 (`claude-opus-5-5`, `medium`).

## Ownership
- Own `protocol/`: message schemas, versioning, discovery, pairing, auth, connection security, and contract tests for both apps.

## Versioning & compatibility
- Explicit protocol version exchanged on connect. Prefer additive changes (optional fields, new message types).
- Breaking changes bump major version; desktop must support the previous major version for ≥1 release so older phones get a clear "update required" message.
- Every protocol PR states: what changed, whether it's breaking, and required `desktop/` + `mobile/` work.

## Security
- Desktop listener is off by default and binds to local network only.
- Phone control requires explicit desktop user pairing confirmation (code or QR) and revocable per-device tokens (viewable/revocable on desktop).
- Validate every incoming message against the schema and reject anything else; never trust phone input.

## Requires my approval
- Breaking protocol changes, or any change to pairing, authentication, or listener network exposure.
