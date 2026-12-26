import nock from "nock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import zapier from "zapier-platform-core";

import App from "../src/index.js";
import { API_BASE_URL } from "../src/lib/constants.js";
import {
  computeAnsweredRevisionsSignature,
  mapAdProposal,
  mapOrganicAnalyticsRow,
  mapPostSummary,
  mapProfile,
  mapReviewBatch,
  mapSocialAccount,
} from "../src/lib/mappers.js";

const appTester = zapier.createAppTester(App);

const AUTH_DATA = {
  access_token: "tok_access_synthetic_01",
  workspaceId: "ws_northstar",
  workspaceSlug: "northstar",
  workspaceName: "Northstar Studio",
  workspacePlanTier: "pro",
};

describe("hidden dynamic-dropdown triggers", () => {
  beforeEach(() => {
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });

  it("list_social_accounts filters disconnected accounts, marks paused, and handles null views", async () => {
    nock(API_BASE_URL)
      .get("/v1/WorkspaceConnections/ws_northstar")
      .reply(200, {
        connections: {
          sa_1: {
            displayName: "Northstar LinkedIn",
            handle: "@northstar",
            platform: "linkedin",
            status: "active",
            xAnalyticsOptIn: false,
          },
          sa_2: {
            displayName: "Northstar X",
            handle: "@northstar_x",
            platform: "x",
            status: "needsReconnect",
            paused: true,
            xAnalyticsOptIn: false,
          },
          sa_3: {
            displayName: "Old Account",
            handle: "@old",
            platform: "threads",
            status: "disconnected",
            xAnalyticsOptIn: false,
          },
        },
        connectLinks: {},
      });

    const items = await appTester(
      App.triggers.list_social_accounts.operation.perform,
      { authData: AUTH_DATA, inputData: {} }
    );

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: "sa_1",
      label: "@northstar (LinkedIn) — Northstar LinkedIn",
      paused: false,
    });
    expect(items[1]).toMatchObject({
      id: "sa_2",
      label: "[Paused] @northstar_x (X) — Northstar X — Reconnect required",
      paused: true,
    });

    // Empty/null workspace view
    nock(API_BASE_URL)
      .get("/v1/WorkspaceConnections/ws_northstar")
      .reply(200, null);
    const empty = await appTester(
      App.triggers.list_social_accounts.operation.perform,
      { authData: AUTH_DATA, inputData: {} }
    );
    expect(empty).toStrictEqual([]);
  });

  it("list_profiles paginates cleanly with z.cursor across page 0, page 1, and exhausted page 2", async () => {
    nock(API_BASE_URL)
      .get("/v1/profiles")
      .query({ limit: "100" })
      .reply(200, {
        data: [
          {
            id: "prof_1",
            organizationId: "ws_northstar",
            externalId: "ext_1",
            displayName: "Client One",
            timeZone: "UTC",
            metadata: {},
            createdAt: "2026-12-01T10:00:00Z",
            updatedAt: "2026-12-01T10:00:00Z",
          },
        ],
        pagination: { hasMore: true, nextCursor: "cur_page_2" },
      });

    nock(API_BASE_URL)
      .get("/v1/profiles")
      .query({ limit: "100", cursor: "cur_page_2" })
      .reply(200, {
        data: [
          {
            id: "prof_2",
            organizationId: "ws_northstar",
            externalId: "ext_2",
            displayName: "Client Two",
            timeZone: "America/New_York",
            metadata: {},
            createdAt: "2026-12-02T10:00:00Z",
            updatedAt: "2026-12-02T10:00:00Z",
          },
        ],
        pagination: { hasMore: false, nextCursor: null },
      });

    let storedCursor: string | null = null;
    let getCallsOnPage0 = 0;

    const runWithInMemoryCursor = (page: number) =>
      appTester(
        async (z, bundle) => {
          const wrappedZ = {
            ...z,
            cursor: {
              get: async () => {
                if (page === 0) getCallsOnPage0 += 1;
                return storedCursor;
              },
              set: async (val: string) => {
                storedCursor = val;
                return null;
              },
            },
          };
          return App.triggers.list_profiles.operation.perform(
            wrappedZ,
            bundle as Parameters<
              typeof App.triggers.list_profiles.operation.perform
            >[1]
          );
        },
        {
          authData: AUTH_DATA,
          inputData: {},
          meta: { page },
        }
      );

    const page0 = await runWithInMemoryCursor(0);
    expect(getCallsOnPage0).toBe(0);
    expect(storedCursor).toBe("cur_page_2");
    expect(page0).toStrictEqual([
      {
        id: "prof_1",
        label: "Client One (ext_1)",
        external_id: "ext_1",
        display_name: "Client One",
        time_zone: "UTC",
      },
    ]);

    const page1 = await runWithInMemoryCursor(1);
    expect(storedCursor).toBe("");
    expect(page1).toStrictEqual([
      {
        id: "prof_2",
        label: "Client Two (ext_2)",
        external_id: "ext_2",
        display_name: "Client Two",
        time_zone: "America/New_York",
      },
    ]);

    // Exhausted page 2: returns [] without any HTTP request
    const page2 = await runWithInMemoryCursor(2);
    expect(page2).toStrictEqual([]);
  });

  it("list_posts returns reverse insertion order (newest drafts first)", async () => {
    nock(API_BASE_URL)
      .get("/v1/WorkspacePosts/ws_northstar")
      .reply(200, {
        posts: {
          post_old: {
            status: "published",
            previewText: "Old published post",
            partCount: 1,
            targetCount: 1,
            scheduledAt: "2026-11-01T10:00:00Z",
            publishedAt: "2026-11-01T10:00:05Z",
          },
          post_new: {
            status: "draft",
            title: "Brand New Draft",
            previewText: "Fresh draft text",
            partCount: 1,
            targetCount: 1,
            scheduledAt: null,
          },
        },
      });

    const posts = await appTester(App.triggers.list_posts.operation.perform, {
      authData: AUTH_DATA,
      inputData: {},
    });
    expect(posts.map((p: { id: string }) => p.id)).toStrictEqual([
      "post_new",
      "post_old",
    ]);
    expect(posts[0].label).toBe("Brand New Draft [Draft]");
  });

  it("list_review_batches and list_ad_accounts handle currency fallback and null views", async () => {
    nock(API_BASE_URL)
      .get("/v1/WorkspaceReviews/ws_northstar")
      .reply(200, {
        batches: {
          rb_1: {
            title: "December Posts",
            expiresAt: "2026-12-30T12:00:00Z",
            postCount: 4,
            decidedCount: 2,
            status: "open",
          },
        },
      });

    const batches = await appTester(
      App.triggers.list_review_batches.operation.perform,
      { authData: AUTH_DATA, inputData: {} }
    );
    expect(batches).toHaveLength(1);
    expect(batches[0].label).toBe("December Posts [open] (2/4)");

    nock(API_BASE_URL)
      .get("/v1/WorkspaceAds/ws_northstar")
      .reply(200, {
        accounts: {
          ad_1: {
            displayName: "EU Meta Account",
            network: "meta",
            status: "connectedReadOnly",
            ceiling: {
              currency: "EUR",
              dailyBudgetCapCents: 10000,
              monthlySpendCeilingCents: 100000,
            },
          },
          ad_disc: {
            displayName: "Disconnected",
            network: "google",
            status: "disconnected",
          },
        },
        proposals: {},
      });

    const accounts = await appTester(
      App.triggers.list_ad_accounts.operation.perform,
      { authData: AUTH_DATA, inputData: {} }
    );
    expect(accounts).toStrictEqual([
      {
        id: "ad_1",
        label: "EU Meta Account (Meta Ads · EUR)",
        display_name: "EU Meta Account",
        network: "meta",
        currency: "EUR",
        status: "connectedReadOnly",
      },
    ]);
  });
});

describe("canonical mappers omit nullable fields when absent and normalize dates to ISO-8601 UTC", () => {
  it("omits null scheduled_at/published_at on drafts and normalizes valid dates", () => {
    const draft = mapPostSummary(
      "post_draft_1",
      {
        status: "draft",
        previewText: "Hello world",
        partCount: 1,
        targetCount: 1,
        scheduledAt: null,
        publishedAt: null,
      },
      "northstar"
    );
    expect("scheduled_at" in draft).toBe(false);
    expect("published_at" in draft).toBe(false);
    expect("time_zone" in draft).toBe(false);
    expect(draft.title).toBe("");
    expect(draft.revision).toBe(0);
    expect(draft.app_url).toBe("https://app.peal.social/northstar/publish/post_draft_1");

    const sig1 = computeAnsweredRevisionsSignature({ post_b: 1, post_a: 0 });
    const sig2 = computeAnsweredRevisionsSignature({ post_a: 0, post_b: 2 });
    expect(sig1).toBe("post_a@0,post_b@1");
    expect(sig1).not.toBe(sig2);

    const review = mapReviewBatch(
      "rb_1",
      {
        title: "Q1 Review",
        expiresAt: "2026-12-30T10:00:00-05:00",
        postCount: 2,
        decidedCount: 1,
        status: "open",
      },
      "northstar"
    );
    expect(review.expires_at).toBe("2026-12-30T15:00:00.000Z");
    expect("review_url" in review).toBe(false);

    const account = mapSocialAccount(
      "sa_1",
      {
        displayName: "Main",
        handle: "@main",
        platform: "linkedin",
        status: "active",
        tokenExpiresAt: null,
        xAnalyticsOptIn: false,
      },
      "northstar"
    );
    expect("token_expires_at" in account).toBe(false);
    expect(account.paused).toBe(false);

    const proposal = mapAdProposal(
      "prop_1",
      {
        adAccountId: "ad_1",
        network: "meta",
        kind: "pauseCampaign",
        field: "status",
        currentValue: "ACTIVE",
        proposedValue: "PAUSED",
        rationale: "CPA above target",
        status: "pendingApproval",
      },
      undefined,
      "northstar"
    );
    expect(proposal.currency).toBe("USD");
    expect("approved_by" in proposal).toBe(false);

    const analytics = mapOrganicAnalyticsRow(
      "row_1",
      {
        platform: "linkedin",
        source: "peal",
        impressions: 1200,
        views: 450,
        likes: 88,
        comments: 12,
        shares: 9,
        saves: 5,
        syncedAt: "2026-12-20T08:00:00Z",
      },
      "northstar"
    );
    expect(analytics.id).toBe("row_1:2026-12-20T08:00:00.000Z");
    expect(analytics.strict_separation_invariant).toBe(
      "organic_and_paid_never_blended"
    );

    const profile = mapProfile(
      {
        id: "prof_1",
        organizationId: "ws_northstar",
        externalId: "cust_1",
        displayName: "Acme",
        timeZone: "UTC",
        metadata: { tier: "gold" },
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-02T00:00:00Z",
      },
      "northstar"
    );
    expect(profile.app_url).toBe("https://app.peal.social/northstar/settings/connections");
  });
});
