# peal-zapier

Official Apache-2.0 Zapier Platform CLI integration for Peal v2 (`https://api.peal.social`), built with `zapier-platform-cli` and `zapier-platform-core` (`v19.4.0`, Node.js `>= 22`, TypeScript + ESM).

## Rules

- Keep every dependency and devDependency pinned to an exact version (zero `^` or `~`). Never install INC-547 affected Zapier packages (`18.0.2`–`18.0.4`).
- Never commit secrets, `.env` files, `.zapierapprc` credentials, real accounts, or competitor names. Use clearly synthetic test values (`tok_test_synthetic_...`).
- Never add inline lint or type suppressions (`@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `as any`, `eslint-disable`, `oxlint-disable`).
- Production HTTPS endpoints only (`https://api.peal.social` and `https://app.peal.social`). Never send Peal bearer tokens to non-Peal URLs (such as presigned S3 upload URLs or external file URLs).
- Keep `flags.cleanInputData = false` and explicitly parse/normalize all inputs (`""`, `null`, `undefined`, stringified numbers/booleans, arrays).
- Static `sample` objects must contain ONLY universally present, non-null keys matching every live run (`T004`), with ISO-8601 UTC date-times (`D023`/`T003`) and strict `outputFields` type parity (`D024`/`T005`).
- Run `npm run verify` (`typecheck`, `build`, `test`, `validate`, `build:zapier`, `check:auth-template`) before committing or opening any PR.
- Never run `zapier-platform promote`, `zapier-platform migrate`, public Zapier Directory submission, or `integration-testing@zapier.com` provisioning without explicit owner approval.
