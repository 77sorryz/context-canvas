# Security Policy

## Supported Versions

Security fixes are applied to the latest commit on `main`.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for suspected security vulnerabilities (such as SSRF, secret exposure, CORS bypasses, or remote code execution).

Instead, report vulnerabilities privately via **GitHub Security Advisories** (`Security` tab → **Report a vulnerability**). Include:
- Affected file(s) and endpoint(s)
- Minimal reproduction steps or proof-of-concept
- Potential impact and any suggested remediation

We aim to acknowledge reports within 48 hours and coordinate a fix before public disclosure.

## Deployment Notes

- Set `LOOM_ALLOWED_ORIGINS` to your exact frontend origin(s) in production rather than `*`.
- Do not expose unauthenticated instances backed by paid `GEMINI_API_KEY` or `GROQ_API_KEY` credentials to the public internet without an upstream reverse proxy enforcing authentication and rate limits.
- Mount a persistent volume at `/app/backend/data` (see `docker-compose.yml`) so SQLite ledger data persists across restarts.
