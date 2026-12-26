# Peal for Zapier

Official Apache-2.0 Zapier Platform CLI integration for [Peal](https://peal.social) (API v2), built with `zapier-platform-cli` and `zapier-platform-core` (`v19.4.0`, Node.js `>= 22`, TypeScript + ESM).

- **API Base URL**: `https://api.peal.social`
- **Authentication**: OAuth 2.1 with mandatory PKCE (`S256`), `offline_access`, single-use refresh-token rotation, and automatic workspace resolution via `GET /v1/usage`
- **Triggers**: Polling triggers with reverse-chronological ordering and stable deduplication keys (no static webhooks; respects Peal's `HumanSessionRequired` boundary on webhook CRUD)
- **License**: Apache-2.0 (see [LICENSE](LICENSE) and [NOTICE](NOTICE))

## Supported Operations (v1.0.0)

### Polling Triggers (6 visible + 5 hidden dynamic-dropdown triggers)
- **New Post** (`new_post`) — new workspace posts with optional status and platform filters
- **Post Status Changed** (`post_status_changed`) — triggers when a post reaches `published`, `failed`, `partialFailure`, `scheduled`, `inReview`, `approved`, `unconfirmed`, or `cancelled`
- **Review Batch Status Changed** (`review_batch_updated`) — client review batch status transitions and re-review decisions
- **Social Account Status Changed** (`social_account_status_changed`) — `needsReconnect`, `expiringSoon`, `paused`, and `active` connection alerts
- **Ad Change Proposal Status Changed** (`ad_proposal_status_changed`) — paid ad proposal lifecycle (`pendingApproval`, `approved`, `executing`, `verified`, `failed`, `rejected`, `rolledBack`)
- **New Organic Post Analytics Update** (`new_analytics_snapshot`) — strictly organic post performance updates (`organic_and_paid_never_blended`)
- *Hidden dropdown triggers*: `list_social_accounts`, `list_profiles` (cursor-paginated), `list_posts`, `list_review_batches`, `list_ad_accounts`

### Actions (10)
- **Create Post** (`create_post`) — creates a draft (with optional media file/URL upload, follow-up thread parts, collapsed per-platform options, and optional immediate submit-for-review or schedule; pre-flight blocks unapproved YouTube scheduling and paused accounts)
- **Update Post** (`update_post`) — updates editable posts while preserving blank titles and existing target options
- **Schedule Post** (`schedule_post`) — schedules an existing post in UTC + IANA time zone
- **Submit Post for Review** (`submit_post_for_review`) — moves a draft into human review (required before scheduling YouTube posts)
- **Cancel Post** (`cancel_post`) — permanently cancels an unpublished post (`HaltedError` if already published)
- **Upload Media** (`upload_media`) — uploads images (<= 50 MiB), videos/PDFs (<= 80 MiB via direct presigned PUT or <= 100 MiB via public HTTPS URL) with magic-byte validation
- **Create Review Batch** (`create_review_batch`) — generates a shareable no-login client review link (up to 30 days)
- **Create Profile** (`create_profile`) — idempotently creates or updates a customer profile by external identifier
- **Create Connect Session** (`create_connect_session`) — generates a single-use customer OAuth connect link (workspace owner connection required)
- **Propose Ad Change** (`propose_ad_change`) — submits a draft paid ad Change Sheet for manual human owner review and approval (never executes spend)

### Searches (4) & Find-or-Create Pairs (2)
- **Find Post** (`find_post`) + **Find or Create Post**
- **Find Profile** (`find_profile`) + **Find or Create Profile**
- **Find Social Account** (`find_social_account`)
- **Find Ad Change Proposal** (`find_ad_change_sheet`)

---

## Local Development & Verification

```bash
npm ci
npm run verify        # typecheck + build + vitest + zapier-platform validate --fail-for-publishing
npm run zapier:test   # zapier-platform test (AppTester + validation)
```

---

## Private Dogfooding & OAuth 2.1 DCR Setup Runbook

1. **Authenticate the Zapier CLI** (using a `@peal.social` Admin Zapier account):
   ```bash
   npx zapier-platform login
   # or set ZAPIER_DEPLOY_KEY in CI
   ```
2. **Register the private integration & copy its OAuth redirect URI**:
   ```bash
   npx zapier-platform register "Peal" --private
   npx zapier-platform describe
   ```
   Copy the OAuth2 redirect URL (`https://zapier.com/dashboard/auth/oauth/return/App<ID>CLIAPI/`).
3. **Register a multi-tenant Peal OAuth 2.1 PKCE client via RFC 7591 Dynamic Client Registration** *(workspace-scoped apps in Settings > OAuth are locked to a single workspace)*:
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
   *(Note: `token_endpoint_auth_method` MUST be `"client_secret_post"` to match `src/authentication.ts`. Peal unconditionally enforces PKCE `S256` and rotates refresh tokens with zero replay grace.)*
4. **Set version-scoped Zapier environment variables & push `1.0.0`**:
   ```bash
   npx zapier-platform env:set 1.0.0 CLIENT_ID=<client_id>
   npx zapier-platform env:set 1.0.0 CLIENT_SECRET=<client_secret>
   npm run verify
   npx zapier-platform push
   npx zapier-platform invoke auth template
   ```

---

## Zapier Public Directory Review Checklist

Complete these owner-gated steps in the [Zapier Developer Platform](https://developer.zapier.com/) before submitting for public review:

1. **Branding (`M001`–`M007`)**:
   - **Name**: `Peal`
   - **Description**: `Peal is a social media publishing, client review, analytics, and paid ads control plane for marketing teams and AI agents.` (122 chars)
   - **Logo**: Upload `assets/peal-icon-512.png` (512×512 RGBA transparent PNG, 144 DPI)
   - **Primary Color**: `#415eee`
   - **Homepage URL**: `https://peal.social`
   - **Category**: `Marketing > Social Media Marketing`
   - **Role**: `Employee` or `Contractor` (`M003`)
   - **Team Admin (`M005`)**: Ensure at least one **Admin** (not Collaborator) has an `@peal.social` email address.
2. **Non-Expiring Demo Account (§7.1)**:
   - Provision `integration-testing@zapier.com` in production Peal with non-expiring Pro/Agency access, connected test social + read-only ad accounts, changeable password, and no internal super-admin privileges.
3. **Live Admin Zaps & Usage (`A001`, `S001`, `S002`, `T001`–`T005`)**:
   - Have >= 3 distinct users turn on a Zap with >= 1 successful run (`S001`).
   - Turn on live Admin Zaps covering every visible trigger (6), create (10), and search (4) with >= 1 successful run in Admin Zap History, and keep those Zaps intact through review.
   - Verify `npx zapier-platform validate --fail-for-publishing` reports **0 errors** and **0 incomplete publishing tasks** before submitting.
