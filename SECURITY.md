# Security Policy

## Reporting a vulnerability

Please do not open a public GitHub issue for security vulnerabilities.

Email [security@peal.social](mailto:security@peal.social) with:

- A description of the issue and steps to reproduce it.
- The version of `peal-zapier` and Node.js you tested against.
- Any relevant logs or proof-of-concept payloads with real tokens and secrets removed.

We will acknowledge your report within two business days and coordinate a fix and disclosure timeline with you.

## Supported versions

Security fixes are released on the latest `1.x` version of `peal-zapier`, targeting Peal API v2 (`https://api.peal.social`) and Node.js 22+.

## Security design notes

- Authentication uses OAuth 2.1 with mandatory PKCE (`S256`) and single-use refresh-token rotation (`offline_access`).
- `beforeRequest` middleware attaches `Authorization: Bearer ...` only to requests whose origin is `https://api.peal.social` (excluding `/api/auth/oauth2/token`). Presigned storage PUTs and external media downloads never receive Peal credentials.
- External media download and upload errors are sanitized before reaching Zapier logs so signed URLs and query parameters are not exposed.
- All npm dependencies are pinned to exact versions and checked in CI against Zapier's INC-547 supply-chain blocklist.
