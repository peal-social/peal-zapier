<p align="center">
  <img src="https://raw.githubusercontent.com/peal-social/peal-zapier/main/assets/peal-icon-512.png" alt="Peal" width="64" height="64" />
</p>

<h1 align="center">Peal for Zapier</h1>

<p align="center">
  Official <a href="https://peal.social">Peal</a> integration for <a href="https://zapier.com">Zapier</a>. Publish across eight social networks from one Zap, upload images, videos, and PDFs, collect client sign-off, track organic post analytics, and propose paid ad changes for owner approval.
</p>

<p align="center">
  <a href="https://github.com/peal-social/peal-zapier/actions/workflows/ci.yml"><img src="https://github.com/peal-social/peal-zapier/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/peal-social/peal-zapier/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="Apache-2.0 license" /></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen" alt="Node.js 22+" /></a>
  <a href="https://docs.zapier.com/integrations"><img src="https://img.shields.io/badge/zapier--platform-19.4.0-ff4f00" alt="Zapier Platform 19.4.0" /></a>
</p>

<p align="center">
  <a href="#getting-started">Getting started</a> ·
  <a href="#authentication">Authentication</a> ·
  <a href="#triggers">Triggers</a> ·
  <a href="#actions">Actions</a> ·
  <a href="#searches">Searches</a> ·
  <a href="#example-zaps">Example Zaps</a> ·
  <a href="#troubleshooting">Troubleshooting</a> ·
  <a href="#resources">Resources</a>
</p>

---

[Peal](https://peal.social) connects LinkedIn, X, Instagram, Facebook, TikTok, YouTube, Threads, Bluesky, Meta Ads, Google Ads, TikTok Ads, and X Ads in one workspace. This integration runs against Peal Cloud (`https://api.peal.social`) and works in standard Zaps as well as Zapier MCP and AI tools.

## Prerequisites

- A Peal workspace on [peal.social](https://app.peal.social/onboarding/welcome) (free or paid).
- A Zapier account.

## Getting started

1. In Zapier, create a new Zap and search for **Peal**.
2. Choose a trigger or action, then select **Sign in**.
3. Sign in to Peal in the popup window, review the requested permissions, pick the workspace you want to connect, and select **Allow access**.

Zapier tests the connection against `GET /v1/usage`, loads your workspace automatically, and labels the account as `Workspace Name (Plan)`.

## Authentication

The integration uses OAuth 2.1 with PKCE (`S256`) and automatic token refresh (`offline_access`). Each connection requests these scopes:

`openid` · `offline_access` · `workspace:read` · `workspace:write` · `workspace:publish` · `ads:read` · `ads:propose`

### One workspace per connection

Each connection is scoped to the single workspace you picked on the Peal consent screen. To automate a second workspace, add another Peal connection in Zapier and pick that workspace.

### Workspace roles

Zapier runs with your live Peal role:

| Role     | What Zapier can do                                                                 |
| -------- | ---------------------------------------------------------------------------------- |
| Owner    | Every trigger, search, and action, including **Create Connect Session**            |
| Editor   | Every trigger, search, and action except **Create Connect Session**                |
| Approver | Read-only triggers and searches only; cannot write posts, upload media, or propose |

### Revoking access

- To disconnect your own account, open **Account settings → Security** in Peal, find Zapier under **Connected apps**, and select **Revoke access**.
- Workspace owners can revoke any member's connection from **Settings → OAuth**.

Revocation takes effect immediately. Removing a member from a workspace also revokes their Zapier connections.

## Triggers

Peal requires a signed-in browser session to create or delete webhook endpoints, so all six Zapier triggers poll your workspace on your Zapier plan's interval (1 to 15 minutes). Each poll returns newest-first records with a stable deduplication key so unchanged records do not fire your Zap twice, and turning a Zap on seeds the full deduplication table automatically.

| Trigger                              | Fires when                                                                                                                                                           | Optional filters                               |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| **New Post**                         | A new post is created in your workspace                                                                                                                              | Status, Platform                               |
| **Post Status Changed**              | A post reaches a chosen state (`published`, `failed`, `partialFailure`, `scheduled`, `inReview`, `approved`, `unconfirmed`, or `cancelled`; defaults to `published`) | Platform                                       |
| **Review Batch Status Changed**      | A client review batch changes status (`open`, `completed`, `revoked`) or receives a new decision or re-review                                                        | Status                                         |
| **Social Account Status Changed**    | A connected social account needs reconnection, has a token expiring soon, is paused, or becomes active                                                               | Status, Platform, Profile                      |
| **Ad Change Proposal Status Changed** | A paid ad Change Sheet is created or changes status (`pendingApproval`, `approved`, `executing`, `verified`, `failed`, `rejected`, or `rolledBack`)                  | Status, Ad Account                             |
| **New Organic Post Analytics Update** | Fresh organic post metrics are recorded (impressions, views, likes, comments, shares, saves; never mixed with paid ad metrics)                                       | Platform, Social Account                       |

## Actions

| Action                     | What it does                                                                                                                                                                                                                             |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Create Post**            | Creates a draft across 1 to 100 connected accounts, with optional caption text (blank allowed for media-only posts and Stories), internal title, up to 24 follow-up thread parts, media upload or existing media IDs, alt text, first comment, and collapsed platform options. Can save as draft, submit for review, or schedule right away. |
| **Update Post**            | Updates an editable post (draft, in-review, approved, scheduled, or failed). Leaving **Post Text**, **Social Accounts**, **Internal Title**, **Follow-Up Thread Parts**, **Media IDs**, or **First Comment** blank keeps the post's existing values and per-platform overrides. |
| **Schedule Post**          | Schedules an existing post at an ISO-8601 date and time with an IANA time zone (such as `America/New_York` or `UTC`) and optional revision check.                                                                                        |
| **Submit Post for Review** | Moves a draft into review for team approval (required before scheduling YouTube posts).                                                                                                                                                  |
| **Cancel Post**            | Permanently cancels an unpublished post. Halts cleanly without erroring if the post is already published.                                                                                                                                |
| **Upload Media**           | Uploads a JPEG, PNG, WebP, GIF, MP4, MOV, or PDF from a Zapier **File** (up to 50 MiB for images, 80 MiB for videos and PDFs) or a public HTTPS **Source URL** (up to 100 MiB for videos and PDFs) and returns a `media_id`.               |
| **Create Review Batch**    | Creates a shareable, no-login client review link for 1 to 100 posts, expiring in 1 to 30 days (defaults to 7 days).                                                                                                                      |
| **Create Profile**         | Creates or updates a customer profile by your **External Key**, with display name, optional IANA time zone, and up to 50 metadata key-value pairs.                                                                                       |
| **Create Connect Session** | Generates a single-use OAuth connect link for one customer profile and one social platform (60 to 3,600 seconds; requires a workspace **Owner** connection).                                                                             |
| **Propose Ad Change**      | Submits a draft paid ad Change Sheet (`pauseCampaign`, `resumeCampaign`, `updateBudget`, `createPausedCampaign`, `boostOrganicPost`, or `addNegativeKeyword`) in currency minor units for manual owner approval in Peal. Never executes spend on its own. |

### Safety boundaries enforced by Peal

- **YouTube posts need human approval first:** Scheduling an unapproved YouTube post from Zapier is blocked before media uploads run. Set **Publish Action** to **Submit for Review**, approve the post in Peal, and schedule it afterward.
- **TikTok Direct Posts need an explicit privacy level:** When scheduling to TikTok, pick a **TikTok Privacy Level** under **Platform-Specific Options**, or switch **TikTok Delivery Mode** to **Draft Inbox**.
- **Paid ad changes never spend without a person:** **Propose Ad Change** only queues a draft Change Sheet in Peal **Ads → Approvals**. For `updateBudget`, `resumeCampaign`, and `boostOrganicPost`, supply a positive **Proposed Daily Budget (Minor Units)** (for example `5000` for `$50.00` USD) so Peal can verify spend caps on approval.
- **Browser-only actions stay in Peal:** Approving posts, approving or rolling back paid ads, registering webhooks, connecting or disconnecting OAuth social and ad accounts, changing team roles, and billing require an interactive browser session in Peal and are excluded by design.

## Searches

Every search requires at least one query or filter so blank inputs never return an arbitrary record.

| Search                      | Matches on                                                                                       | Optional filters               |
| --------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------ |
| **Find Post**               | Post title, preview text, or post ID (exact ID or title matches rank first, then newest posts)   | Publishing Status, Platform    |
| **Find Profile**            | **External Key** (also accepts Peal `prf_...` IDs) or **Display Name** (scans up to 1,000 items) | None                           |
| **Find Social Account**     | Handle (with or without `@`), display name, or account ID (active accounts rank ahead of paused) | Platform, Customer Profile, Connection Status |
| **Find Ad Change Proposal** | Target reference, campaign ID, field, rationale, values, ad account name, or proposal ID         | Ad Account, Proposal Status                   |

Two searches are paired as **Find-or-Create** steps:

- **Find or Create Post** searches with **Find Post** and falls back to **Create Post**.
- **Find or Create Profile** searches with **Find Profile** and falls back to **Create Profile**.

## Use Peal with Zapier MCP and AI tools

Authentication runs in `beforeRequest` middleware and passes Zapier's Auth Outside Zaps check (`zapier-platform invoke auth template`), so Peal connections work directly in Zapier MCP and AI agent steps. Peal's human-approval boundaries still apply, so an AI agent can draft posts, upload media, read organic metrics, and propose ad Change Sheets without spending ad budget or publishing unapproved YouTube videos.

## Example Zaps

### Upload media from cloud storage and schedule a post

1. Trigger when a new image or video lands in a folder in your cloud storage app.
2. Add **Peal → Create Post**, pick your LinkedIn and Bluesky accounts, map the file into **Media File** (or map a public link into **Media URL**), add **Media Alt Text**, set **Publish Action** to **Schedule Immediately**, and supply an ISO-8601 **Scheduled At** timestamp and IANA **Time Zone** (for example `America/New_York`).

### Send drafts to a client and schedule once approved

1. Add **Peal → Create Post** with **Publish Action** set to **Save as Draft**, followed by **Peal → Create Review Batch** using the returned `post_id`.
2. Send the `review_url` to your client by email or chat.
3. In a second Zap, trigger on **Peal → Review Batch Status Changed** (filtered to `completed`), find the approved post with **Peal → Find Post** (filtered to `approved`), and schedule it with **Peal → Schedule Post**.

### Watch organic posts and propose a paid boost

1. Trigger on **Peal → New Organic Post Analytics Update**.
2. Add a Zapier **Filter** step (for example `impressions` greater than `5000`).
3. Add **Peal → Propose Ad Change** with `kind = boostOrganicPost`, a positive **Proposed Daily Budget (Minor Units)**, and your rationale. A workspace owner reviews and approves it in Peal **Ads → Approvals**.

## Compatibility

| Requirement        | Supported                                    |
| ------------------ | -------------------------------------------- |
| **Zapier Platform** | `zapier-platform-core` `19.4.0` (Node.js 22) |
| **Hosting**        | Zapier Cloud and Zapier MCP                  |
| **Peal API**       | Peal Cloud v2 (`https://api.peal.social`)    |
| **Authentication** | OAuth 2.1 with PKCE (`S256`) and auto-refresh |

## Troubleshooting

- **YouTube post fails to schedule (`HumanSessionRequired`):** Switch **Publish Action** to **Submit for Review**, approve the post in Peal, and schedule it afterward.
- **TikTok schedule fails pre-flight:** Open **Platform-Specific Options** on **Create Post** and choose a **TikTok Privacy Level**, or set **TikTok Delivery Mode** to **Draft Inbox**.
- **Paused or disconnected social account:** Resume a paused account or reconnect a disconnected account in Peal **Settings → Connections** before scheduling.
- **Invalid time zone error:** Use a canonical IANA identifier such as `America/New_York`, `Europe/Paris`, or `UTC`, rather than abbreviations like `PST` or offsets like `+01:00`.
- **Media upload rejected for size or format:** Keep images at 50 MiB or smaller, direct file uploads at 80 MiB or smaller, and public HTTPS URL imports at 100 MiB or smaller. Convert AVIF or HEIC/HEIF images to JPEG, PNG, WebP, or GIF, and make sure URLs point directly to binary media rather than a login or preview page.
- **Expired or revoked OAuth connection:** Peal rotates refresh tokens on every refresh with no reuse window. Reconnect your Peal account in Zapier **Apps** and select the workspace again.
- **`Forbidden` error:** Your Peal workspace role does not allow that action (for example an Editor calling **Create Connect Session**, or an Approver creating a post). Reconnect with an account that has the required role.
- **Rate limits (`429`, `503`, `408`):** Zapier retries automatically using Peal's `Retry-After` header.

## Resources

- [Peal Zapier Integration Guide](https://peal.social/docs/guides/zapier)
- [Peal API Authentication](https://peal.social/docs/developers/authentication)
- [Peal Media Library & Upload Limits](https://peal.social/docs/guides/media)
- [Zapier Developer Platform Documentation](https://docs.zapier.com/integrations)
- [Deployment & Review Runbook](docs/DEPLOYMENT.md)
- [Report a bug or request a feature](https://github.com/peal-social/peal-zapier/issues)
- [Security Policy](SECURITY.md)

## Version history

See [CHANGELOG.md](CHANGELOG.md) for full release notes.

- **1.0.0**: Initial Peal v2 release with OAuth 2.1 PKCE, 6 polling triggers, 10 actions, 4 searches, 2 Find-or-Create pairs, presigned media uploads, and Zapier MCP auth support.

## Local development

Requires Node.js 22+. See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for OAuth client registration, Zapier CLI pushes, and Public Directory submission.

```bash
npm ci
npm run verify              # typecheck, build, vitest, validate, build.zip, auth template
npm run zapier:test         # zapier-platform test (AppTester + validation)
npm run check:auth-template # verify Zapier MCP / Auth Outside Zaps template
```

## License

[Apache-2.0](LICENSE) (see [NOTICE](NOTICE)).
