# Contributing to `peal-zapier`

Bug reports, documentation improvements, and pull requests are welcome.

## Local setup

You need Node.js 22 or newer and npm.

```bash
npm ci
npm run verify
```

## Checks to run before opening a pull request

```bash
npm run typecheck           # TypeScript strict checks
npm run build               # Compile ESM output to dist/
npm test                    # Vitest unit, AppTester, review compliance, and OpenAPI parity tests
npm run zapier:test         # zapier-platform test
npm run validate            # zapier-platform validate --fail-for-publishing
npm run build:zapier        # Build and smoke-test build/build.zip
npm run check:auth-template # Verify Auth Outside Zaps / MCP template
```

`npm run verify` runs `typecheck`, `build`, `test`, `validate`, `build:zapier`, and `check:auth-template` in one command.

## Guidelines

- Pin every dependency and devDependency to an exact version (no `^` or `~`). Never install INC-547 compromised Zapier package versions (`18.0.2`–`18.0.4`); `test/scaffold.test.ts` enforces this.
- Keep `flags.cleanInputData = false` and normalize all optional inputs (`""`, `null`, `undefined`, stringified integers and booleans, arrays) explicitly.
- Keep static `sample` objects limited to keys that are always present and non-null on every live run (`T004`), with ISO-8601 UTC date-times (`D023`/`T003`) and strict `outputFields` type parity (`D024`/`T005`).
- Never add inline lint or TypeScript suppressions (`@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `as any`, `eslint-disable`, `oxlint-disable`).
- Use production HTTPS endpoints only (`https://api.peal.social` and `https://app.peal.social`). Never forward Peal bearer tokens to non-Peal origins such as presigned S3 upload URLs or external file links.
- Use synthetic data in all tests and examples. Never commit secrets, `.env` files, `.zapierapprc` credentials, real customer accounts, or competitor names.
- Include regression tests for every bug fix or new operation, and update `README.md` and `CHANGELOG.md` whenever user-facing behavior changes.
- Keep the first line of `CHANGELOG.md` as `# Peal for Zapier` (not a version number) so automated release extraction and Changesets checks stay compatible.

## Pull request notice and license

This repository is licensed under the [Apache License 2.0](LICENSE) (see [NOTICE](NOTICE)). Keep the legal notice in [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md) intact in every pull request description.
