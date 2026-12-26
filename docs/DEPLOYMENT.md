# Deployment & Zapier Review Runbook

This guide is for Peal maintainers deploying `peal-zapier` to the Zapier Developer Platform and submitting updates for Zapier Integration Review.

## 1. One-time Zapier registration & OAuth 2.1 setup

1. **Authenticate the Zapier CLI** using a `@peal.social` Admin Zapier account:

   ```bash
   npx zapier-platform login
   ```

2. **Register the private integration and push `1.0.0` to get its OAuth redirect URI**:

   ```bash
   npx zapier-platform register "Peal" --audience private
   npm run verify
   npx zapier-platform push
   npx zapier-platform describe
   ```

   Record the numeric **App ID** (from `.zapierapprc`) and the OAuth2 redirect URL (`https://zapier.com/dashboard/auth/oauth/return/App<ID>CLIAPI/`) printed by `describe` after the initial push. Do not commit `.zapierapprc` to git.

3. **Register a multi-tenant Peal OAuth 2.1 PKCE client via RFC 7591 Dynamic Client Registration**.
   Workspace OAuth apps created in **Settings → OAuth** are locked to one workspace, so the public Zapier integration must use Dynamic Client Registration:

   ```bash
   curl -X POST https://api.peal.social/api/auth/oauth2/register \
     -H "Content-Type: application/json" \
     -d '{
       "client_name": "Zapier",
       "redirect_uris": ["https://zapier.com/dashboard/auth/oauth/return/App<ID>CLIAPI/"],
       "grant_types": ["authorization_code", "refresh_token"],
       "response_types": ["code"],
       "token_endpoint_auth_method": "client_secret_post",
       "scope": "openid offline_access workspace:read workspace:write workspace:publish ads:read ads:propose"
     }'
   ```

   `token_endpoint_auth_method` must be `"client_secret_post"` to match `src/authentication.ts`. Peal enforces PKCE `S256` on every client and rotates refresh tokens with zero replay grace.

4. **Set version-scoped Zapier environment variables on `1.0.0`**:

   ```bash
   npx zapier-platform env:set 1.0.0 CLIENT_ID=<client_id> CLIENT_SECRET=<client_secret>
   npx zapier-platform validate
   ```

   Run `npx zapier-platform validate --fail-for-publishing` once all live Admin Zaps and Developer Platform branding items below are in place.

## 2. Automatic CI / CD setup

This repository ships two GitHub Actions workflows, both SHA-pinned and checked with `actionlint` and `zizmor`:

- **`.github/workflows/ci.yml`** runs on every pull request and push to `main`: workflow linting (`actionlint` + `zizmor`), `npm ci`, `typecheck`, `build`, `vitest`, `zapier-platform test`, `zapier-platform validate --fail-for-publishing`, `build/build.zip` verification, and `zapier-platform invoke auth template` check.
- **`.github/workflows/deploy.yml`** pushes verified builds to Zapier and creates GitHub Releases from `CHANGELOG.md`.

### Required GitHub repository secrets & variables

Configure these in **Settings → Secrets and variables → Actions** (or inside a protected `zapier-production` environment):

| Type     | Name                        | Required for       | Description                                                                |
| -------- | --------------------------- | ------------------ | -------------------------------------------------------------------------- |
| Secret   | `ZAPIER_DEPLOY_KEY`         | `snapshot`, `release` | Zapier CLI deploy key (`npx zapier-platform login` → copy deploy key)      |
| Variable | `ZAPIER_APP_ID`             | `snapshot`, `release` | Numeric Zapier integration App ID from `zapier-platform register`          |
| Secret   | `PEAL_OAUTH_CLIENT_ID`      | Optional           | Auto-synced to the pushed version via `zapier-platform env:set` when set   |
| Secret   | `PEAL_OAUTH_CLIENT_SECRET`  | Optional           | Auto-synced to the pushed version via `zapier-platform env:set` when set   |

### Releasing a new version

1. Bump `"version"` in `package.json` following Zapier's sequential semver rules (for example `1.0.0` → `1.0.1` or `1.1.0`; never skip numbers or backfill behind newer lines).
2. Add a matching `## <version>` section to `CHANGELOG.md` (keep `# Peal for Zapier` as line 1).
3. Merge the release PR to `main`, then push the matching tag:

   ```bash
   git tag v1.0.1
   git push origin v1.0.1
   ```

   `deploy.yml` verifies tag/package parity and `main` ancestry, runs the full `verify` gate, pushes the version to Zapier as **Private**, syncs OAuth env vars if configured, runs online `zapier-platform validate` (printing any remaining publishing checklist items without blocking the initial private release), and publishes the GitHub Release with the exact pushed `build.zip` and its SHA-256 checksum.

4. **Promote manually after testing**: `deploy.yml` never runs `zapier-platform promote` or `zapier-platform migrate` automatically. Test the pushed private version in live Zaps first, then promote through the Zapier Developer Platform UI (which also links changelog notes to resolved user issues). If Zapier maintenance engineers ever push a patch to your integration, run `npx zapier-platform pull` locally before pushing again.

### Manual dry runs & PR snapshots

From **Actions → Deploy to Zapier → Run workflow**:

- **`dry-run`** (default): runs every gate, builds `build/build.zip`, extracts release notes, and checks package/CHANGELOG integrity without touching Zapier or requiring `ZAPIER_DEPLOY_KEY`.
- **`snapshot`**: pushes `0.0.0-<label>` (max 12 lowercase alphanumeric/dash chars) to Zapier for internal team dogfooding without affecting semver numbering.
- **`release`**: runs the full `main` push + GitHub Release flow manually.

## 3. Zapier Public Directory review checklist

Complete these owner-gated steps in the [Zapier Developer Platform](https://developer.zapier.com/) before submitting for public review:

1. **Branding & ownership (`M001`–`M007`, `U001`)**:
   - **Name**: `Peal`
   - **Description**: `Peal is a social media publishing, client review, analytics, and paid ads control plane for marketing teams and AI agents.` (122 chars; satisfies `M002` 40–140 chars, starts with `Peal is a `, zero mentions of Zapier, sync, or URLs)
   - **Logo**: upload `assets/peal-icon-512.png` (512×512 RGBA transparent PNG, 144 DPI, no text)
   - **Primary Color**: `#415eee`
   - **Homepage URL**: `https://peal.social`
   - **Category**: `Marketing > Social Media Marketing`
   - **Role**: `Employee` or `Contractor` (`M003`)
   - **Admin email (`M005`)**: at least one **Admin** (not Collaborator) has an `@peal.social` address
   - **Developer Terms (`U001`)**: accepted in the Developer Platform
2. **Non-expiring demo account (§7.1)**:
   - Provision `integration-testing@zapier.com` on production Peal with non-expiring Pro/Agency access, connected test social accounts and a read-only test ad account, a changeable password, and no internal super-admin privileges.
3. **Live usage & Admin Zap History (`A001`, `S001`, `S002`, `T001`–`T005`)**:
   - Have at least 3 distinct users turn on a Zap with at least 1 recent successful run (`S001`).
   - Keep live Admin Zaps running with at least 1 successful run in Admin Zap History covering every visible trigger (6), action (10), and search (4) through review.
   - Confirm `npx zapier-platform validate --fail-for-publishing` reports 0 errors and 0 incomplete publishing tasks.
