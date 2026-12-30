# Security report

In place: server-only API key, schema validation, bounded request bodies, JSON media type requirement, email and phone masking, untrusted-data instructions, per-process throttling.

Unresolved: no authentication, no shared quota or spending cap, no trusted server source store. IndexedDB is not secure storage: a browser user can rewrite both a message and its evidence consistently, and the new checks will not detect that. Speaker labels reach Gemini unmasked. Surrounding text now sent for assessment increases what the provider receives per call. Prompt injection resistance has not been tested live. `npm audit` is BLOCKED (no registry).

Do not deploy publicly without access control.
