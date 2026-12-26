# Peal for Zapier

Official Apache-2.0 Zapier integration for [Peal](https://peal.social) (API v2), built with `zapier-platform-cli` and `zapier-platform-core`.

- **API Base URL**: `https://api.peal.social`
- **Authentication**: OAuth 2.1 with mandatory PKCE (`S256`) and automatic token refresh
- **Runtime**: Node.js `>= 22` (TypeScript + ESM)
- **License**: Apache-2.0 (see [LICENSE](LICENSE) and [NOTICE](NOTICE))

## Development

```bash
npm ci
npm run verify
```

`npm run verify` runs TypeScript typechecking, compilation, Vitest + `AppTester` + OpenAPI parity tests, and `zapier-platform validate`.
