import nock from "nock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import zapier from "zapier-platform-core";

import App from "../src/index.js";
import { API_BASE_URL } from "../src/lib/constants.js";
import type { PealProfile } from "../src/lib/mappers.js";

const appTester = zapier.createAppTester(App);

const AUTH_DATA = {
  access_token: "tok_access_synthetic_01",
  workspaceId: "ws_northstar",
  workspaceSlug: "northstar",
  workspaceName: "Northstar Studio",
  workspacePlanTier: "pro",
};

function makeProfile(
  index: number,
  overrides?: Partial<PealProfile>
): PealProfile {
  return {
    id: `prof_${String(index).padStart(3, "0")}`,
    organizationId: "ws_northstar",
    externalId: `ext_${String(index).padStart(3, "0")}`,
    displayName: `Client ${String(index)}`,
    timeZone: "UTC",
    metadata: {},
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-02T10:00:00Z",
    ...overrides,
  };
}

function assertSampleKeysSubsetOfLive(
  sample: Record<string, unknown>,
  liveItem: Record<string, unknown>
): void {
  const sampleKeys = Object.keys(sample);
  const liveKeys = new Set(Object.keys(liveItem));
  for (const key of sampleKeys) {
    expect(liveKeys.has(key)).toBe(true);
    expect(liveItem[key]).not.toBeNull();
    expect(liveItem[key]).not.toBeUndefined();
  }
}

describe("visible searches metadata and Zapier review compliance", () => {
  it("registers all 4 searches with compliant labels, descriptions, inputs, and samples", () => {
    const searchKeys = Object.keys(App.searches);
    expect(searchKeys.sort()).toStrictEqual([
      "find_ad_change_sheet",
      "find_post",
      "find_profile",
      "find_social_account",
    ]);

    for (const search of Object.values(App.searches)) {
      expect(search.display.description.startsWith("Finds ")).toBe(true);
      expect(search.display.description.endsWith(".")).toBe(true);
      expect(search.display.description.toLowerCase()).not.toContain("peal");
      expect(search.display.description.toLowerCase()).not.toContain("sync");
      expect(search.operation.inputFields.length).toBeGreaterThanOrEqual(1);
    }

    // D004/C9: no raw ID inputs on find_post, find_profile, or find_ad_change_sheet
    const postInputKeys = App.searches.find_post.operation.inputFields.map(
      (f) => (typeof f === "function" ? "" : f.key)
    );
    expect(postInputKeys).not.toContain("post_id");

    const profileInputKeys =
      App.searches.find_profile.operation.inputFields.map((f) =>
        typeof f === "function" ? "" : f.key
      );
    expect(profileInputKeys).not.toContain("profile_id");

    const adInputKeys =
      App.searches.find_ad_change_sheet.operation.inputFields.map((f) =>
        typeof f === "function" ? "" : f.key
      );
    expect(adInputKeys).not.toContain("change_sheet_id");

    // find_social_account status choices must exclude "disconnected"
    const statusField = App.searches.find_social_account.operation.inputFields.find(
      (f) => typeof f !== "function" && f.key === "status"
    );
    expect(statusField).toBeDefined();
    if (statusField && typeof statusField !== "function" && statusField.choices) {
      expect(Object.keys(statusField.choices).sort()).toStrictEqual([
        "active",
        "expiringSoon",
        "needsReconnect",
        "paused",
      ]);
    }
  });
});

describe("find_post search", () => {
  beforeEach(() => {
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });

  it("returns [] immediately on blank or whitespace-only inputs without making HTTP calls", async () => {
    const emptyRes = await appTester(App.searches.find_post.operation.perform, {
      authData: AUTH_DATA,
      inputData: {},
    });
    expect(emptyRes).toStrictEqual([]);

    const whitespaceRes = await appTester(
      App.searches.find_post.operation.perform,
      {
        authData: AUTH_DATA,
        inputData: { query: "   ", status: "", platform: "" },
      }
    );
    expect(whitespaceRes).toStrictEqual([]);
  });

  it("ranks exact postId/title matches before substring matches, keeps newest-first ties, and respects status/platform", async () => {
    nock(API_BASE_URL)
      .get("/v1/WorkspacePosts/ws_northstar")
      .reply(200, {
        posts: {
          post_1_exact_title: {
            status: "draft",
            title: "Launch",
            previewText: "Older post with exact title.",
            partCount: 1,
            targetCount: 1,
            targets: [
              {
                targetId: "tgt_1",
                socialAccountId: "sa_li",
                platform: "linkedin",
              },
            ],
            scheduledAt: null,
            publishedAt: null,
          },
          post_2_substr_older: {
            status: "draft",
            title: "Winter Launch Teaser",
            previewText: "Teaser copy",
            partCount: 1,
            targetCount: 1,
            targets: [
              {
                targetId: "tgt_2",
                socialAccountId: "sa_li",
                platform: "linkedin",
              },
            ],
          },
          post_3_wrong_platform: {
            status: "draft",
            title: "Launch",
            previewText: "Wrong platform",
            partCount: 1,
            targetCount: 1,
            targets: [
              {
                targetId: "tgt_3",
                socialAccountId: "sa_x",
                platform: "x",
              },
            ],
          },
          post_4_substr_newer: {
            status: "draft",
            previewText: "Our big launch is live!",
            partCount: 1,
            targetCount: 1,
            targets: [
              {
                targetId: "tgt_4",
                socialAccountId: "sa_li",
                platform: "linkedin",
              },
            ],
          },
        },
      });

    const results = (await appTester(App.searches.find_post.operation.perform, {
      authData: AUTH_DATA,
      inputData: {
        query: "launch",
        status: "draft",
        platform: "linkedin",
      },
    })) as Record<string, unknown>[];

    expect(results.map((r) => r.post_id)).toStrictEqual([
      "post_1_exact_title",
      "post_4_substr_newer",
      "post_2_substr_older",
    ]);

    // Verify keys(sample) ⊆ keys(liveOutput) even on minimal draft without scheduled_at/published_at/title
    for (const item of results) {
      assertSampleKeysSubsetOfLive(
        App.searches.find_post.operation.sample as Record<string, unknown>,
        item
      );
    }
  });

  it("ranks exact postId match first and handles null views and 404 cleanly", async () => {
    nock(API_BASE_URL)
      .get("/v1/WorkspacePosts/ws_northstar")
      .reply(200, {
        posts: {
          post_alpha: {
            status: "scheduled",
            previewText: "First post",
            partCount: 1,
            targetCount: 0,
            scheduledAt: "2026-12-30T10:00:00Z",
          },
          post_alpha_2: {
            status: "scheduled",
            previewText: "Mentions post_alpha in copy",
            partCount: 1,
            targetCount: 0,
          },
        },
      });

    const exactById = (await appTester(
      App.searches.find_post.operation.perform,
      {
        authData: AUTH_DATA,
        inputData: { query: "post_alpha" },
      }
    )) as Record<string, unknown>[];
    expect(exactById.map((r) => r.post_id)).toStrictEqual([
      "post_alpha",
      "post_alpha_2",
    ]);

    // Null workspace view -> []
    nock(API_BASE_URL)
      .get("/v1/WorkspacePosts/ws_northstar")
      .reply(200, null);
    const nullView = await appTester(App.searches.find_post.operation.perform, {
      authData: AUTH_DATA,
      inputData: { status: "draft" },
    });
    expect(nullView).toStrictEqual([]);

    // 404 -> []
    nock(API_BASE_URL)
      .get("/v1/WorkspacePosts/ws_northstar")
      .reply(404, {
        _tag: "ApiNotFoundError",
        error: { code: "NOT_FOUND", message: "Workspace posts view not found" },
      });
    const notFound = await appTester(App.searches.find_post.operation.perform, {
      authData: AUTH_DATA,
      inputData: { status: "draft" },
    });
    expect(notFound).toStrictEqual([]);
  });
});

describe("find_profile search", () => {
  beforeEach(() => {
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });

  it("returns [] immediately when both external_key and display_name are blank", async () => {
    const res = await appTester(App.searches.find_profile.operation.perform, {
      authData: AUTH_DATA,
      inputData: { external_key: "  ", display_name: "" },
    });
    expect(res).toStrictEqual([]);
  });

  it("finds profile by external_key, falls back to GET /v1/profiles/:id for prof_* IDs, and returns [] on 404", async () => {
    // 1. Direct externalId match
    nock(API_BASE_URL)
      .get("/v1/profiles")
      .query({ externalId: "cust_acme", limit: "100" })
      .reply(200, {
        data: [
          makeProfile(1, {
            id: "prof_acme_01",
            externalId: "cust_acme",
            displayName: "Acme Brand",
            metadata: {},
          }),
        ],
        pagination: { hasMore: false, nextCursor: null },
      });

    const byExternal = (await appTester(
      App.searches.find_profile.operation.perform,
      {
        authData: AUTH_DATA,
        inputData: { external_key: "cust_acme" },
      }
    )) as Record<string, unknown>[];

    expect(byExternal).toHaveLength(1);
    expect(byExternal[0]?.profile_id).toBe("prof_acme_01");
    assertSampleKeysSubsetOfLive(
      App.searches.find_profile.operation.sample as Record<string, unknown>,
      byExternal[0] as Record<string, unknown>
    );

    // 2. Fallback to GET /v1/profiles/prof_direct_99 when externalId query is empty
    nock(API_BASE_URL)
      .get("/v1/profiles")
      .query({ externalId: "prof_direct_99", limit: "100" })
      .reply(200, {
        data: [],
        pagination: { hasMore: false, nextCursor: null },
      });

    nock(API_BASE_URL)
      .get("/v1/profiles/prof_direct_99")
      .reply(200, {
        data: makeProfile(99, {
          id: "prof_direct_99",
          externalId: "crm_99",
          displayName: "Direct Fallback Corp",
        }),
      });

    const byFallback = (await appTester(
      App.searches.find_profile.operation.perform,
      {
        authData: AUTH_DATA,
        inputData: { external_key: "prof_direct_99" },
      }
    )) as Record<string, unknown>[];

    expect(byFallback).toHaveLength(1);
    expect(byFallback[0]?.profile_id).toBe("prof_direct_99");
    expect(byFallback[0]?.external_id).toBe("crm_99");

    // 3. Fallback returns 404 -> []
    nock(API_BASE_URL)
      .get("/v1/profiles")
      .query({ externalId: "prof_missing", limit: "100" })
      .reply(404, {
        _tag: "ApiNotFoundError",
        error: { code: "NOT_FOUND", message: "Not found" },
      });
    nock(API_BASE_URL)
      .get("/v1/profiles/prof_missing")
      .reply(404, {
        _tag: "ApiNotFoundError",
        error: { code: "NOT_FOUND", message: "Profile not found" },
      });

    const missingFallback = await appTester(
      App.searches.find_profile.operation.perform,
      {
        authData: AUTH_DATA,
        inputData: { external_key: "prof_missing" },
      }
    );
    expect(missingFallback).toStrictEqual([]);
  });

  it("paginates up to 10 pages on display_name and ranks exact matches before substring matches", async () => {
    // Set up 10 pages; page 10 advertises hasMore: true with cur_11, which must NOT be fetched.
    for (let page = 0; page < 10; page += 1) {
      const query: Record<string, string> = { limit: "100" };
      if (page > 0) {
        query.cursor = `cur_${String(page)}`;
      }

      const items: PealProfile[] =
        page === 0
          ? [
              makeProfile(1, {
                id: "prof_sub_1",
                displayName: "Acme Studios West",
              }),
              makeProfile(2, {
                id: "prof_other",
                displayName: "Beta Labs",
              }),
            ]
          : page === 9
            ? [
                makeProfile(10, {
                  id: "prof_exact_page10",
                  displayName: "Acme",
                }),
                makeProfile(11, {
                  id: "prof_sub_page10",
                  displayName: "The Acme Collective",
                }),
              ]
            : [makeProfile(page + 100)];

      nock(API_BASE_URL)
        .get("/v1/profiles")
        .query(query)
        .reply(200, {
          data: items,
          pagination: {
            hasMore: true,
            nextCursor: `cur_${String(page + 1)}`,
          },
        });
    }

    const results = (await appTester(
      App.searches.find_profile.operation.perform,
      {
        authData: AUTH_DATA,
        inputData: { display_name: "acme" },
      }
    )) as Record<string, unknown>[];

    // Exact match from page 10 must rank before substring matches from page 1 and page 10
    expect(results.map((r) => r.profile_id)).toStrictEqual([
      "prof_exact_page10",
      "prof_sub_1",
      "prof_sub_page10",
    ]);
    expect(nock.isDone()).toBe(true);
  });

  it("propagates 401 RefreshAuthError even with skipThrowForStatus", async () => {
    nock(API_BASE_URL)
      .get("/v1/profiles")
      .query({ externalId: "cust_acme", limit: "100" })
      .reply(401, {
        _tag: "ApiUnauthorizedError",
        error: { code: "UNAUTHORIZED", message: "Access token expired" },
      });

    await expect(
      appTester(App.searches.find_profile.operation.perform, {
        authData: AUTH_DATA,
        inputData: { external_key: "cust_acme" },
      })
    ).rejects.toMatchObject({ name: "RefreshAuthError" });
  });
});

describe("find_social_account search", () => {
  beforeEach(() => {
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });

  it("returns [] on blank inputs without HTTP calls", async () => {
    const res = await appTester(
      App.searches.find_social_account.operation.perform,
      {
        authData: AUTH_DATA,
        inputData: { query: "", platform: "", profile_id: "", status: "" },
      }
    );
    expect(res).toStrictEqual([]);
  });

  it("ranks exact handle/displayName first, excludes disconnected, and filters by platform, profile_id, and status", async () => {
    nock(API_BASE_URL)
      .get("/v1/WorkspaceConnections/ws_northstar")
      .reply(200, {
        connections: {
          sa_sub: {
            displayName: "Northstar Europe",
            handle: "@northstar_eu",
            platform: "linkedin",
            profileId: "prof_1",
            status: "active",
            paused: false,
            xAnalyticsOptIn: false,
          },
          sa_exact: {
            displayName: "Northstar Main",
            handle: "@northstar",
            platform: "linkedin",
            profileId: "prof_1",
            status: "active",
            paused: false,
            xAnalyticsOptIn: false,
          },
          sa_disconnected: {
            displayName: "Northstar Old",
            handle: "@northstar",
            platform: "linkedin",
            profileId: "prof_1",
            status: "disconnected",
            xAnalyticsOptIn: false,
          },
          sa_paused: {
            displayName: "Northstar Paused",
            handle: "@northstar_paused",
            platform: "linkedin",
            profileId: "prof_1",
            status: "active",
            paused: true,
            xAnalyticsOptIn: false,
          },
        },
      });

    const results = (await appTester(
      App.searches.find_social_account.operation.perform,
      {
        authData: AUTH_DATA,
        inputData: {
          query: "northstar",
          platform: "linkedin",
          profile_id: "prof_1",
          status: "active",
        },
      }
    )) as Record<string, unknown>[];

    expect(results.map((r) => r.social_account_id)).toStrictEqual([
      "sa_exact",
      "sa_sub",
    ]);

    for (const item of results) {
      assertSampleKeysSubsetOfLive(
        App.searches.find_social_account.operation.sample as Record<
          string,
          unknown
        >,
        item
      );
    }

    // Filter by status: "paused" matches paused account only
    nock(API_BASE_URL)
      .get("/v1/WorkspaceConnections/ws_northstar")
      .reply(200, {
        connections: {
          sa_active: {
            displayName: "Active Account",
            handle: "@active",
            platform: "x",
            status: "active",
            paused: false,
            xAnalyticsOptIn: true,
          },
          sa_paused_x: {
            displayName: "Paused Account",
            handle: "@paused_x",
            platform: "x",
            status: "active",
            paused: true,
            xAnalyticsOptIn: false,
          },
        },
      });

    const pausedOnly = (await appTester(
      App.searches.find_social_account.operation.perform,
      {
        authData: AUTH_DATA,
        inputData: { status: "paused" },
      }
    )) as Record<string, unknown>[];
    expect(pausedOnly.map((r) => r.social_account_id)).toStrictEqual([
      "sa_paused_x",
    ]);
    expect(pausedOnly[0]?.paused).toBe(true);
  });

  it("returns [] on null workspace view and HTTP 404", async () => {
    nock(API_BASE_URL)
      .get("/v1/WorkspaceConnections/ws_northstar")
      .reply(200, null);
    expect(
      await appTester(App.searches.find_social_account.operation.perform, {
        authData: AUTH_DATA,
        inputData: { platform: "linkedin" },
      })
    ).toStrictEqual([]);

    nock(API_BASE_URL)
      .get("/v1/WorkspaceConnections/ws_northstar")
      .reply(404, {
        _tag: "ApiNotFoundError",
        error: { code: "NOT_FOUND", message: "View not found" },
      });
    expect(
      await appTester(App.searches.find_social_account.operation.perform, {
        authData: AUTH_DATA,
        inputData: { platform: "linkedin" },
      })
    ).toStrictEqual([]);
  });
});

describe("find_ad_change_sheet search", () => {
  beforeEach(() => {
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });

  it("returns [] on blank inputs without HTTP calls", async () => {
    const res = await appTester(
      App.searches.find_ad_change_sheet.operation.perform,
      {
        authData: AUTH_DATA,
        inputData: { query: "  ", ad_account_id: "", status: "" },
      }
    );
    expect(res).toStrictEqual([]);
  });

  it("reads canonical WorkspaceAds view, joins account metadata, ranks exact ID/targetRef first, and preserves sample parity", async () => {
    nock(API_BASE_URL)
      .get("/v1/WorkspaceAds/ws_northstar")
      .reply(200, {
        accounts: {
          ad_eu_meta: {
            displayName: "EU Meta Primary",
            network: "meta",
            status: "writesApproved",
            ceiling: {
              currency: "EUR",
              dailyBudgetCapCents: 20000,
              monthlySpendCeilingCents: 300000,
            },
          },
          ad_us_google: {
            displayName: "US Google Search",
            network: "google",
            currency: "USD",
            status: "connectedReadOnly",
          },
        },
        proposals: {
          prop_exact_target: {
            adAccountId: "ad_eu_meta",
            network: "meta",
            kind: "pauseCampaign",
            targetRef: "cmp_q4",
            field: "status",
            currentValue: "ACTIVE",
            proposedValue: "PAUSED",
            rationale: "CPA exceeded threshold",
            status: "pendingApproval",
          },
          prop_substr_rationale: {
            adAccountId: "ad_eu_meta",
            network: "meta",
            kind: "updateBudget",
            targetRef: "cmp_q4_retargeting",
            field: "dailyBudgetCents",
            currentValue: "5000",
            proposedValue: "4000",
            rationale: "Trim budget after reviewing cmp_q4 metrics",
            status: "pendingApproval",
            estimatedDailySpendDeltaCents: -1000,
          },
          prop_other_account: {
            adAccountId: "ad_us_google",
            network: "google",
            kind: "pauseCampaign",
            targetRef: "cmp_q4",
            field: "status",
            currentValue: "ACTIVE",
            proposedValue: "PAUSED",
            rationale: "Other account",
            status: "pendingApproval",
          },
        },
      });

    const results = (await appTester(
      App.searches.find_ad_change_sheet.operation.perform,
      {
        authData: AUTH_DATA,
        inputData: {
          query: "cmp_q4",
          ad_account_id: "ad_eu_meta",
          status: "pendingApproval",
        },
      }
    )) as Record<string, unknown>[];

    expect(results.map((r) => r.proposal_id)).toStrictEqual([
      "prop_exact_target",
      "prop_substr_rationale",
    ]);
    expect(results[0]).toMatchObject({
      proposal_id: "prop_exact_target",
      ad_account_name: "EU Meta Primary",
      currency: "EUR",
      estimated_daily_spend_delta_minor_units: 0,
    });

    for (const item of results) {
      assertSampleKeysSubsetOfLive(
        App.searches.find_ad_change_sheet.operation.sample as Record<
          string,
          unknown
        >,
        item
      );
    }
  });

  it("returns [] on null workspace view and HTTP 404", async () => {
    nock(API_BASE_URL)
      .get("/v1/WorkspaceAds/ws_northstar")
      .reply(200, null);
    expect(
      await appTester(App.searches.find_ad_change_sheet.operation.perform, {
        authData: AUTH_DATA,
        inputData: { status: "pendingApproval" },
      })
    ).toStrictEqual([]);

    nock(API_BASE_URL)
      .get("/v1/WorkspaceAds/ws_northstar")
      .reply(404, {
        _tag: "ApiNotFoundError",
        error: { code: "NOT_FOUND", message: "Workspace ads view not found" },
      });
    expect(
      await appTester(App.searches.find_ad_change_sheet.operation.perform, {
        authData: AUTH_DATA,
        inputData: { status: "pendingApproval" },
      })
    ).toStrictEqual([]);
  });
});
