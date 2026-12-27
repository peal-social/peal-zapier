<p align="center">
  <a href="https://peal.social"><img src="https://raw.githubusercontent.com/peal-social/peal/main/.github/logo/peal-mark.svg" alt="Peal" width="64" height="64" /></a>
</p>

<h1 align="center">Peal for Zapier</h1>

<p align="center">
  Schedule social posts, collect client feedback, and propose ad changes in <a href="https://peal.social">Peal</a> from your Zaps.
</p>

<p align="center">
  <a href="https://github.com/peal-social/peal-zapier/actions/workflows/ci.yml"><img src="https://github.com/peal-social/peal-zapier/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="Apache-2.0 license" /></a>
</p>

Peal is the modern marketing infrastructure for teams and agents. This is its official Zapier integration, with 6 triggers, 10 actions, and 4 searches. It works with Peal Cloud and posts to LinkedIn, X, Instagram, Facebook, TikTok, YouTube, Threads, and Bluesky. Ad proposals cover Meta Ads and Google Ads.

**Peal isn't in Zapier's public app directory, so searching for it in the Zap editor won't find it.** To use it today, [run a private copy](#run-a-private-copy) in your own Zapier account.

[Run a private copy](#run-a-private-copy) · [Connect](#connect-your-workspace) · [Triggers](#triggers) · [Actions](#actions) · [Searches](#searches) · [Example Zaps](#example-zaps) · [Troubleshooting](#troubleshooting)

## Run a private copy

You need a Zapier account, [Node.js](https://nodejs.org/) 22 or newer, and a [Peal workspace](https://app.peal.social/onboarding/welcome) you own.

1. Get the code and sign in to Zapier:

   ```bash
   git clone https://github.com/peal-social/peal-zapier.git
   cd peal-zapier
   npm ci
   npx zapier-platform login
   ```

2. Register a private integration and upload this version. Answer the questions Zapier asks along the way.

   ```bash
   npx zapier-platform register "My Peal" --audience private
   npx zapier-platform push
   npx zapier-platform describe
   ```

   `describe` prints a **Redirect URI**, such as `https://zapier.com/dashboard/auth/oauth/return/App123CLIAPI/`. Copy it.

3. Register an OAuth client with Peal, using your redirect URI:

   ```bash
   curl -X POST https://api.peal.social/api/auth/oauth2/register \
     -H "Content-Type: application/json" \
     -d '{
       "client_name": "My Zapier",
       "redirect_uris": ["<your redirect URI>"],
       "grant_types": ["authorization_code", "refresh_token"],
       "response_types": ["code"],
       "token_endpoint_auth_method": "client_secret_post",
       "scope": "openid offline_access workspace:read workspace:write workspace:publish ads:read ads:propose"
     }'
   ```

4. Give Zapier the `client_id` and `client_secret` from the reply. The version is the one in `package.json`.

   ```bash
   npx zapier-platform env:set 1.0.0 CLIENT_ID=<client_id> CLIENT_SECRET=<client_secret>
   ```

Your integration now appears in the Zap editor under the name you gave it. Keep the client secret and the `.zapierapprc` file out of git. Zapier explains [who can use a private integration](https://docs.zapier.com/integrations/quickstart/private-vs-public-integrations).

## Connect your workspace

1. Add a Peal trigger or action to a Zap and sign in when Zapier asks.
2. In the Peal window, check the permissions and choose a workspace you own. Only workspace owners can connect an app. Peal marks the app **Unverified name** because you registered it yourself.
3. Select **Allow access**. The connection shows up in Zapier as your workspace name and plan.

Each connection works in one workspace. Add another connection for each extra workspace.

The integration signs in with OAuth 2.1 and PKCE, and asks for these scopes: `openid`, `offline_access`, `workspace:read`, `workspace:write`, `workspace:publish`, `ads:read`, and `ads:propose`.

To disconnect, open **Account settings > Security** in Peal, find the app under **Connected apps**, and revoke it. Owners can revoke anyone's connection in **Settings > OAuth**.

## Triggers

Triggers poll Peal, so a Zap runs at the interval your Zapier plan allows. Turning a Zap on doesn't fire it for items that already exist.

| Trigger | Fires when | Filters |
| --- | --- | --- |
| **New Post** | Someone creates a post | Status, platform |
| **Post Status Changed** | A post becomes `published` (the default), `failed`, `partialFailure`, `scheduled`, `inReview`, `approved`, `unconfirmed`, or `cancelled` | Platform |
| **Review Batch Status Changed** | A client review link becomes `open`, `completed`, or `revoked`, or gets a new answer | Status |
| **Social Account Status Changed** | An account becomes `needsReconnect`, `expiringSoon`, `paused`, or `active` | Status, platform, profile |
| **Ad Change Proposal Status Changed** | A proposal is created or changes status | Status, ad account |
| **New Organic Post Analytics Update** | Peal records new impressions, views, likes, comments, shares, or saves for a post | Platform, social account |

## Actions

| Action | What it does |
| --- | --- |
| **Create Post** | Creates a post for 1 to 100 accounts, as a draft, for review, or scheduled. Takes text, media, alt text, a first comment, up to 24 follow-up thread parts, and options for each network. |
| **Update Post** | Edits a post that hasn't been published. Fields you leave blank keep their value. An approved or scheduled post goes back to draft. |
| **Schedule Post** | Schedules an existing post at an ISO 8601 date and time, in an IANA time zone such as `Europe/Paris`. |
| **Submit Post for Review** | Sends a draft to your team for approval. |
| **Cancel Post** | Cancels an unpublished post for good. |
| **Upload Media** | Uploads a file or a public HTTPS URL and returns a `media_id`. |
| **Create Review Batch** | Creates a client review link for 1 to 100 posts. It lasts 7 days by default, 30 at most, and needs no login. |
| **Create Profile** | Creates or updates a customer profile, matched on your own external key. |
| **Create Connect Session** | Creates a single-use link for [a customer to connect one social account](https://peal.social/docs/developers/customer-accounts/). It lasts 15 minutes by default, 60 at most. |
| **Propose Ad Change** | Asks a workspace owner to approve an ad change. It never spends money by itself. |

### Media

You can send JPEG, PNG, WebP, GIF, MP4, MOV, and PDF.

| Source | Images | Videos and PDFs |
| --- | --- | --- |
| File from another step | 50 MiB | 80 MiB |
| Public HTTPS URL | 50 MiB | 100 MiB |

Upload bigger videos in Peal, then pass their media ID to **Create Post**.

### Ad changes

**Propose Ad Change** can pause or resume a campaign and change its budget on both ad networks. `createPausedCampaign` and `boostOrganicPost` work with Meta Ads only, and `addNegativeKeyword` works with Google Ads only.

Enter budgets in the ad account's minor units: `5000` is $50.00. `updateBudget`, `resumeCampaign`, and `boostOrganicPost` need a proposed daily budget above zero.

## Searches

| Search | Matches on | Filters |
| --- | --- | --- |
| **Find Post** | Title, text, or post ID | Status, platform |
| **Find Profile** | External key, Peal profile ID, or display name | None |
| **Find Social Account** | Handle, display name, or account ID | Platform, profile, status |
| **Find Ad Change Proposal** | Target, campaign, field, values, rationale, account name, or proposal ID | Ad account, status |

Fill in at least one field, or the search returns nothing. **Find or Create Post** and **Find or Create Profile** create the item when no match exists.

## What still needs a person

A Zap can't do these, whatever its scopes:

- **Schedule an unapproved YouTube post or TikTok Direct Post.** An owner or approver approves it in Peal first. TikTok posts sent to your **Draft Inbox** don't need approval.
- **Approve anything.** Approving posts and ad changes happens in Peal.
- **Change your setup.** Members, billing, and webhooks stay in Peal.

See [what always needs a person](https://peal.social/docs/agents/permissions/#what-always-needs-a-person).

## Example Zaps

### Schedule a post from a new file

1. Trigger on a new image in your cloud storage app.
2. Add **Create Post**. Choose your LinkedIn and Bluesky accounts, map the file to **Media File**, and write the **Post Text** and **Media Alt Text**.
3. Set **Publish Action** to **Schedule Immediately**, then fill in **Scheduled At** (`2027-03-02T09:00:00Z`) and **Time Zone** (`Europe/Paris`).

### Publish to YouTube after approval

1. In a first Zap, add **Create Post** with **Publish Action** set to **Submit for Review**. An owner or approver approves the post in Peal.
2. In a second Zap, trigger on **Post Status Changed** with the status `approved` and the platform YouTube.
3. Add **Schedule Post** and map the `post_id` from the trigger.

TikTok Direct Posts work the same way. Set a **TikTok Privacy Level** in **Create Post** too.

### Send posts to a client

1. Add **Create Post**, then **Create Review Batch** with its `post_id`.
2. Email the `review_url` to your client.
3. In a second Zap, trigger on **Review Batch Status Changed** with the status `completed`, and message your team to read the answers in Peal.

`completed` means your client answered every post. They may have asked for changes, and [their answer doesn't approve or schedule the post](https://peal.social/docs/guides/review-and-approval/#client-review-link).

## Troubleshooting

- **You can't find Peal in the Zap editor.** It isn't in the public directory. [Run a private copy](#run-a-private-copy) and search for the name you gave it.
- **`Peal OAuth client credentials (CLIENT_ID / CLIENT_SECRET) are not configured`.** Run `env:set` for the version your Zap uses.
- **Peal won't let you choose a workspace.** Sign in as an owner of that workspace.
- **`YouTube posts require human approval`, on a YouTube or TikTok post.** Both networks can return this message. Have someone approve the post in Peal, then schedule it. For TikTok, you can choose **Draft Inbox** instead. The refused post may already be saved as a draft, so check Peal before you run the Zap again.
- **An upload is rejected.** Check the [size limits](#media), convert AVIF and HEIC images, and use a link that opens the file itself.
- **The connection expired.** Reconnect Peal in Zapier. This happens after you revoke access, or when the person who connected it leaves the workspace.
- **`Forbidden`.** The person who connected Peal no longer has a role that allows the action. Have an owner reconnect it.

The [Zapier guide](https://peal.social/docs/guides/zapier/) covers every field in more detail.

## Get help

- [Report a bug or request a feature](https://github.com/peal-social/peal-zapier/issues)
- [Ask on Discord](https://discord.gg/VBZ5pPT9ss)
- [Connect an AI agent straight to Peal over MCP](https://peal.social/docs/mcp/)

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup and checks. `npm run verify` runs them all. Maintainers release with the [deployment runbook](docs/DEPLOYMENT.md), and changes are listed in [CHANGELOG.md](CHANGELOG.md).

Report security problems by email, as described in [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE). See also [NOTICE](NOTICE).
