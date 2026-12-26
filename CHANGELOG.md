# Peal for Zapier

## 1.0.0

Initial production release of the Peal v2 integration for Zapier (`zapier-platform-core` `19.4.0`, Node.js `>= 22`).

### Authentication & reliability
- OAuth 2.1 with PKCE (`S256`), `offline_access`, single-use refresh-token rotation (`ExpiredAuthError` handling), and automatic workspace discovery via `GET /v1/usage`.
- Auth Outside Zaps / Zapier MCP compatibility verified with `zapier-platform invoke auth template`.
- Origin-scoped `beforeRequest` Bearer injection and 5-envelope `afterResponse` error mapping (`ThrottledError` with clamped `Retry-After` on `429`/`503`/`408`, `DomainSyncError` reason extraction, 250-character message truncation).

### Triggers, actions & searches
- **6 polling triggers** (`new_post`, `post_status_changed`, `review_batch_updated`, `social_account_status_changed`, `ad_proposal_status_changed`, `new_analytics_snapshot`) with full initial dedupe seeding (`isPopulatingDedupe`) and **5 hidden dynamic-dropdown triggers** (`list_social_accounts`, `list_profiles`, `list_posts`, `list_review_batches`, `list_ad_accounts`).
- **10 actions** (`create_post`, `update_post`, `schedule_post`, `submit_post_for_review`, `cancel_post`, `upload_media`, `create_review_batch`, `create_profile`, `create_connect_session`, `propose_ad_change`) with captionless media/Story support, Peal-aligned ISOBMFF magic-byte validation, best-effort aborted upload cleanup, and pre-flight guards for YouTube human approval, TikTok Direct Post privacy level, paused/disconnected accounts, positive ad budgets, and IANA time zones.
- **4 searches** (`find_post`, `find_profile` with `prf_*` ID fallback, `find_social_account`, `find_ad_change_sheet`) and **2 Find-or-Create pairs** (`Find or Create Post`, `Find or Create Profile`).
