# Threat model

Assets: Gemini API key and quota, client conversations, review decisions.
Trust boundaries: browser ↔ server, server ↔ Google. The browser is untrusted.

| Threat | Current control | Residual |
| --- | --- | --- |
| Anonymous quota abuse | Access gate, throttles | Shared password can leak; no spending cap |
| Password guessing | 5 per client, 30 per process per minute | Spoofable address; lockout possible |
| Forged evidence or approval | Local checks only | Not prevented |
| Prompt injection | Untrusted-data instructions, schema validation, human approval | Model not tested |
| Cross-site requests | Origin checks, SameSite | Depends on the proxy preserving Host |
| Device access | None in app | Local data readable and editable |
