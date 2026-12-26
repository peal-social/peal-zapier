import nock from "nock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import zapier, { type PlainInputField, type PlainOutputField } from "zapier-platform-core";

import App from "../src/index.js";
import { API_BASE_URL, STRICT_SEPARATION_INVARIANT } from "../src/lib/constants.js";
import type { PealPostSummary } from "../src/lib/mappers.js";

const appTester = zapier.createAppTester(App);

const AUTH_DATA = {
  access_token: "tok_access_synthetic_triggers_01",
  workspaceId: "ws_northstar",
  workspaceSlug: "northstar",
  workspaceName: "Northstar Studio",
  workspacePlanTier: "pro",
};

const VALID_OUTPUT_FIELD_TYPES = new Set([
  "string",
  "number",
  "boolean",
  "datetime",
  "integer",
]);

const ISO_8601_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

function assertValueMatchesOutputField(
  field: PlainOutputField,
  value: unknown,
  context: string
): void {
  expect(value, `${context}.${field.key} must not be null/undefined`).not.toBeNull();
  expect(value, `${context}.${field.key} must be defined`).toBeDefined();

  if (field.list) {
    expect(Array.isArray(value), `${context}.${field.key} must be an array`).toBe(true);
    for (const item of value as unknown[]) {
      expect(typeof item, `${context}.${field.key}[] must be ${String(field.type)}`).toBe(
        "string"
      );
    }
    return;
  }

  switch (field.type) {
    case "string":
      expect(typeof value, `${context}.${field.key} must be string`).toBe("string");
      break;
    case "datetime":
      expect(typeof value, `${context}.${field.key} must be ISO-8601 UTC string`).toBe(
        "string"
      );
      expect(
        ISO_8601_UTC_PATTERN.test(value as string),
        `${context}.${field.key} (${String(value)}) must be ISO-8601 UTC`
      ).toBe(true);
      break;
    case "integer":
      expect(
        typeof value === "number" && Number.isInteger(value),
        `${context}.${field.key} must be an integer`
      ).toBe(true);
      break;
    case "number":
      expect(typeof value, `${context}.${field.key} must be number`).toBe("number");
      break;
    case "boolean":
      expect(typeof value, `${context}.${field.key} must be boolean`).toBe("boolean");
      break;
    default:
      throw new Error(`Unsupported outputField type ${String(field.type)} on ${context}.${field.key}`);
  }
}

describe("visible polling triggers", () => {
  beforeEach(() => {
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });

  describe("new_post", () => {
    it("surfaces newly created drafts ahead of older published posts via strict reverse insertion order", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, {
          posts: {
            post_old_published: {
              status: "published",
              previewText: "Old published post",
              partCount: 1,
              targetCount: 1,
              targets: [
                {
                  targetId: "tgt_1",
                  socialAccountId: "sa_li",
                  platform: "linkedin",
                },
              ],
              scheduledAt: "2026-12-25T10:00:00Z",
              publishedAt: "2026-12-25T10:00:02Z",
              revision: 3,
            },
            post_mid_scheduled: {
              status: "scheduled",
              previewText: "Scheduled for tomorrow",
              partCount: 1,
              targetCount: 1,
              targets: [
                {
                  targetId: "tgt_2",
                  socialAccountId: "sa_x",
                  platform: "x",
                },
              ],
              scheduledAt: "2026-12-28T14:00:00Z",
              publishedAt: null,
              revision: 1,
            },
            post_brand_new_draft: {
              status: "draft",
              title: "Fresh Draft",
              previewText: "Just created without dates",
              partCount: 1,
              targetCount: 1,
              targets: [
                {
                  targetId: "tgt_3",
                  socialAccountId: "sa_li",
                  platform: "linkedin",
                },
              ],
              scheduledAt: null,
              publishedAt: null,
            },
          },
        });

      const items = await appTester(App.triggers.new_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: { status: "", platform: "   " },
      });

      expect(items.map((p: { id: string }) => p.id)).toStrictEqual([
        "post_brand_new_draft",
        "post_mid_scheduled",
        "post_old_published",
      ]);
      expect(items[0]).toMatchObject({
        id: "post_brand_new_draft",
        post_id: "post_brand_new_draft",
        status: "draft",
        revision: 0,
      });
      expect("scheduled_at" in items[0]).toBe(false);
      expect("published_at" in items[0]).toBe(false);
    });

    it("filters by status and platform before slicing and enforces sample (3) and poll (100) caps", async () => {
      const posts: Record<string, PealPostSummary> = {};
      for (let i = 1; i <= 105; i += 1) {
        posts[`post_${String(i).padStart(3, "0")}`] = {
          status: i <= 4 ? "draft" : "published",
          previewText: `Post ${String(i)}`,
          partCount: 1,
          targetCount: 1,
          targets: [
            {
              targetId: `tgt_${String(i)}`,
              socialAccountId: i % 2 === 0 ? "sa_li" : "sa_x",
              platform: i % 2 === 0 ? "linkedin" : "x",
            },
          ],
        };
      }

      // Sample mode with filter: older drafts (1..4) still returned because filtering happens BEFORE slicing
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, { posts });

      const sampleFiltered = await appTester(App.triggers.new_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: { status: "draft" },
        meta: { isLoadingSample: true },
      });
      expect(sampleFiltered.map((p: { id: string }) => p.id)).toStrictEqual([
        "post_004",
        "post_003",
        "post_002",
      ]);

      // Platform filter + status filter
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, { posts });

      const platformFiltered = await appTester(App.triggers.new_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: { status: "draft", platform: "linkedin" },
      });
      expect(platformFiltered.map((p: { id: string }) => p.id)).toStrictEqual([
        "post_004",
        "post_002",
      ]);

      // Poll mode caps at 100 newest posts
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, { posts });

      const pollAll = await appTester(App.triggers.new_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {},
      });
      expect(pollAll).toHaveLength(100);
      expect(pollAll[0].id).toBe("post_105");
      expect(pollAll[99].id).toBe("post_006");

      // isPopulatingDedupe returns ALL matching items uncapped to prevent sliding-window false positives
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, { posts });

      const dedupeSeed = await appTester(App.triggers.new_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {},
        meta: { isPopulatingDedupe: true },
      });
      expect(dedupeSeed).toHaveLength(105);
      expect(dedupeSeed[0].id).toBe("post_105");
      expect(dedupeSeed[104].id).toBe("post_001");

      // Null workspace view -> []
      nock(API_BASE_URL).get("/v1/WorkspacePosts/ws_northstar").reply(200, null);
      const empty = await appTester(App.triggers.new_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {},
      });
      expect(empty).toStrictEqual([]);
    });
  });

  describe("post_status_changed", () => {
    it("sorts published and partialFailure by publishedAt descending with reverse insertion fallback and revisioned dedupe ID", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, {
          posts: {
            post_a: {
              status: "published",
              previewText: "Inserted first, published latest",
              partCount: 1,
              targetCount: 1,
              targets: [
                { targetId: "t1", socialAccountId: "sa_li", platform: "linkedin" },
              ],
              publishedAt: "2026-12-22T12:00:00Z",
              revision: 4,
            },
            post_b: {
              status: "published",
              previewText: "Inserted second, published earlier",
              partCount: 1,
              targetCount: 1,
              targets: [
                { targetId: "t2", socialAccountId: "sa_li", platform: "linkedin" },
              ],
              publishedAt: "2026-12-20T09:00:00Z",
              revision: 2,
            },
            post_c: {
              status: "published",
              previewText: "Missing publishedAt older",
              partCount: 1,
              targetCount: 1,
              targets: [
                { targetId: "t3", socialAccountId: "sa_li", platform: "linkedin" },
              ],
              publishedAt: null,
            },
            post_d: {
              status: "published",
              previewText: "Missing publishedAt newer",
              partCount: 1,
              targetCount: 1,
              targets: [
                { targetId: "t4", socialAccountId: "sa_li", platform: "linkedin" },
              ],
              publishedAt: null,
              revision: 1,
            },
            post_other_platform: {
              status: "published",
              previewText: "X post",
              partCount: 1,
              targetCount: 1,
              targets: [{ targetId: "t5", socialAccountId: "sa_x", platform: "x" }],
              publishedAt: "2026-12-26T00:00:00Z",
              revision: 1,
            },
            post_draft: {
              status: "draft",
              previewText: "Still draft",
              partCount: 1,
              targetCount: 1,
            },
          },
        });

      // Default status (published) + platform filter
      const published = await appTester(
        App.triggers.post_status_changed.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: { status: "", platform: "linkedin" },
        }
      );

      expect(published.map((p: { id: string }) => p.id)).toStrictEqual([
        "post_a:published:4",
        "post_b:published:2",
        "post_d:published:1",
        "post_c:published:0",
      ]);

      // Sample mode caps at 3
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, {
          posts: {
            p1: {
              status: "partialFailure",
              previewText: "PF 1",
              partCount: 1,
              targetCount: 2,
              publishedAt: "2026-12-20T01:00:00Z",
            },
            p2: {
              status: "partialFailure",
              previewText: "PF 2",
              partCount: 1,
              targetCount: 2,
              publishedAt: "2026-12-23T01:00:00Z",
            },
            p3: {
              status: "partialFailure",
              previewText: "PF 3",
              partCount: 1,
              targetCount: 2,
              publishedAt: "2026-12-21T01:00:00Z",
            },
            p4: {
              status: "partialFailure",
              previewText: "PF 4",
              partCount: 1,
              targetCount: 2,
              publishedAt: "2026-12-22T01:00:00Z",
            },
          },
        });

      const samplePf = await appTester(
        App.triggers.post_status_changed.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: { status: "partialFailure" },
          meta: { isLoadingSample: true },
        }
      );
      expect(samplePf.map((p: { id: string }) => p.id)).toStrictEqual([
        "p2:partialFailure:0",
        "p4:partialFailure:0",
        "p3:partialFailure:0",
      ]);
    });

    it("uses reverse insertion order for non-published statuses (so revision-0 and near-term scheduled posts surface first) and returns [] on null view", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, {
          posts: {
            post_fail_old_edited: {
              status: "failed",
              previewText: "Older edited post",
              partCount: 1,
              targetCount: 1,
              scheduledAt: "2026-12-25T10:00:00Z",
              revision: 4,
            },
            post_fail_2: {
              status: "failed",
              previewText: "Edited later",
              partCount: 1,
              targetCount: 1,
              scheduledAt: "2026-12-20T10:00:00Z",
              revision: 2,
            },
            post_fail_brand_new: {
              status: "failed",
              previewText: "Brand-new unedited failure",
              partCount: 1,
              targetCount: 1,
              revision: 0,
            },
          },
        });

      const failed = await appTester(
        App.triggers.post_status_changed.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: { status: "failed" },
        }
      );
      expect(failed.map((p: { id: string }) => p.id)).toStrictEqual([
        "post_fail_brand_new:failed:0",
        "post_fail_2:failed:2",
        "post_fail_old_edited:failed:4",
      ]);

      // Scheduled posts keep reverse insertion order so near-term newly scheduled posts
      // surface in top-3 editor samples ahead of older far-future posts, and retain >100 items on live polls
      const manyScheduled: Record<string, PealPostSummary> = {};
      for (let i = 1; i <= 130; i += 1) {
        manyScheduled[`post_${String(i).padStart(3, "0")}`] = {
          status: "scheduled",
          previewText: `Scheduled ${String(i)}`,
          partCount: 1,
          targetCount: 1,
          scheduledAt:
            i <= 5
              ? "2027-11-30T23:00:00Z"
              : "2026-12-28T10:00:00Z",
          revision: i <= 5 ? 5 : 0,
        };
      }
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .times(2)
        .reply(200, { posts: manyScheduled });

      const scheduledSample = await appTester(
        App.triggers.post_status_changed.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: { status: "scheduled" },
          meta: { isLoadingSample: true },
        }
      );
      expect(scheduledSample.map((p: { id: string }) => p.id)).toStrictEqual([
        "post_130:scheduled:0",
        "post_129:scheduled:0",
        "post_128:scheduled:0",
      ]);

      const scheduledAll = await appTester(
        App.triggers.post_status_changed.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: { status: "scheduled" },
        }
      );
      expect(scheduledAll).toHaveLength(130);
      expect(scheduledAll[0].id).toBe("post_130:scheduled:0");
      expect(scheduledAll[129].id).toBe("post_001:scheduled:5");

      nock(API_BASE_URL).get("/v1/WorkspacePosts/ws_northstar").reply(200, null);
      const empty = await appTester(
        App.triggers.post_status_changed.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: { status: "failed" },
        }
      );
      expect(empty).toStrictEqual([]);
    });
  });

  describe("review_batch_updated", () => {
    it("filters by status, reverses insertion order, caps samples at 3, and catches re-review revisions in dedupe ID", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspaceReviews/ws_northstar")
        .reply(200, {
          batches: {
            rb_1: {
              title: "Batch 1",
              expiresAt: "2026-12-28T10:00:00Z",
              postCount: 2,
              decidedCount: 1,
              status: "open",
              answeredRevisions: { post_b: 1, post_a: 1 },
            },
            rb_2: {
              title: "Batch 2",
              expiresAt: "2026-12-29T10:00:00Z",
              postCount: 2,
              decidedCount: 2,
              status: "completed",
            },
            rb_3: {
              title: "Batch 3",
              expiresAt: "2026-12-30T10:00:00Z",
              postCount: 1,
              decidedCount: 0,
              status: "open",
            },
            rb_4: {
              title: "Batch 4",
              expiresAt: "2026-12-31T10:00:00Z",
              postCount: 3,
              decidedCount: 1,
              status: "open",
            },
            rb_5: {
              title: "Batch 5",
              expiresAt: "2027-01-01T10:00:00Z",
              postCount: 3,
              decidedCount: 2,
              status: "open",
            },
          },
        });

      const sampleOpen = await appTester(
        App.triggers.review_batch_updated.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: { status: "open" },
          meta: { isLoadingSample: true },
        }
      );
      expect(sampleOpen.map((b: { review_batch_id: string }) => b.review_batch_id)).toStrictEqual([
        "rb_5",
        "rb_4",
        "rb_3",
      ]);

      // Re-review on an edited post: same status & decidedCount, bumped answeredRevisions
      nock(API_BASE_URL)
        .get("/v1/WorkspaceReviews/ws_northstar")
        .reply(200, {
          batches: {
            rb_1: {
              title: "Batch 1",
              expiresAt: "2026-12-28T10:00:00Z",
              postCount: 2,
              decidedCount: 1,
              status: "open",
              answeredRevisions: { post_b: 1, post_a: 1 },
            },
          },
        });

      const beforeReReview = await appTester(
        App.triggers.review_batch_updated.operation.perform,
        { authData: AUTH_DATA, inputData: {} }
      );

      nock(API_BASE_URL)
        .get("/v1/WorkspaceReviews/ws_northstar")
        .reply(200, {
          batches: {
            rb_1: {
              title: "Batch 1",
              expiresAt: "2026-12-28T10:00:00Z",
              postCount: 2,
              decidedCount: 1,
              status: "open",
              answeredRevisions: { post_a: 1, post_b: 2 },
            },
          },
        });

      const afterReReview = await appTester(
        App.triggers.review_batch_updated.operation.perform,
        { authData: AUTH_DATA, inputData: {} }
      );

      expect(beforeReReview[0].id).toBe("rb_1:open:1:post_a@1,post_b@1");
      expect(afterReReview[0].id).toBe("rb_1:open:1:post_a@1,post_b@2");
      expect(afterReReview[0].id).not.toBe(beforeReReview[0].id);

      // Workspaces with >100 review batches must still surface updates on older (index 0) batches
      const manyBatches: Record<string, Record<string, unknown>> = {};
      for (let i = 1; i <= 150; i += 1) {
        manyBatches[`rb_${String(i).padStart(3, "0")}`] = {
          title: `Batch ${String(i)}`,
          expiresAt: "2026-12-30T10:00:00Z",
          postCount: 2,
          decidedCount: i === 1 ? 2 : 0,
          status: i === 1 ? "completed" : "open",
        };
      }
      nock(API_BASE_URL)
        .get("/v1/WorkspaceReviews/ws_northstar")
        .reply(200, { batches: manyBatches });

      const liveBatches = await appTester(
        App.triggers.review_batch_updated.operation.perform,
        { authData: AUTH_DATA, inputData: {} }
      );
      expect(liveBatches).toHaveLength(150);
      expect(
        liveBatches.some(
          (b: { id: string }) => b.id === "rb_001:completed:2:none"
        )
      ).toBe(true);

      // Null workspace view -> []
      nock(API_BASE_URL).get("/v1/WorkspaceReviews/ws_northstar").reply(200, null);
      const empty = await appTester(
        App.triggers.review_batch_updated.operation.perform,
        { authData: AUTH_DATA, inputData: {} }
      );
      expect(empty).toStrictEqual([]);
    });
  });

  describe("social_account_status_changed", () => {
    it("prioritizes needsReconnect > expiringSoon > paused > active before slicing, excludes disconnected, and tracks pause state in dedupe ID", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_active: {
              displayName: "Active Account",
              handle: "@active",
              platform: "linkedin",
              profileId: "prof_1",
              status: "active",
              paused: false,
              xAnalyticsOptIn: false,
            },
            sa_paused: {
              displayName: "Paused Account",
              handle: "@paused",
              platform: "linkedin",
              profileId: "prof_1",
              status: "active",
              paused: true,
              xAnalyticsOptIn: false,
            },
            sa_expiring: {
              displayName: "Expiring Account",
              handle: "@expiring",
              platform: "instagram",
              profileId: "prof_2",
              status: "expiringSoon",
              paused: false,
              xAnalyticsOptIn: false,
            },
            sa_reconnect: {
              displayName: "Reconnect Account",
              handle: "@reconnect",
              platform: "x",
              profileId: "prof_1",
              status: "needsReconnect",
              paused: false,
              xAnalyticsOptIn: true,
            },
            sa_disconnected: {
              displayName: "Disconnected Account",
              handle: "@disc",
              platform: "threads",
              status: "disconnected",
              xAnalyticsOptIn: false,
            },
          },
        });

      const sampleTop3 = await appTester(
        App.triggers.social_account_status_changed.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: {},
          meta: { isLoadingSample: true },
        }
      );

      expect(sampleTop3.map((a: { id: string }) => a.id)).toStrictEqual([
        "sa_reconnect:needsReconnect:live",
        "sa_expiring:expiringSoon:live",
        "sa_paused:active:paused",
      ]);

      // status === "paused" matches Boolean(conn.paused), plus platform & profile_id filters
      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_active: {
              displayName: "Active Account",
              handle: "@active",
              platform: "linkedin",
              profileId: "prof_1",
              status: "active",
              paused: false,
              xAnalyticsOptIn: false,
            },
            sa_paused_p1: {
              displayName: "Paused P1",
              handle: "@paused_p1",
              platform: "linkedin",
              profileId: "prof_1",
              status: "active",
              paused: true,
              xAnalyticsOptIn: false,
            },
            sa_paused_p2: {
              displayName: "Paused P2",
              handle: "@paused_p2",
              platform: "linkedin",
              profileId: "prof_2",
              status: "active",
              paused: true,
              xAnalyticsOptIn: false,
            },
          },
        });

      const pausedFiltered = await appTester(
        App.triggers.social_account_status_changed.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: {
            status: "paused",
            platform: "linkedin",
            profile_id: "prof_1",
          },
        }
      );
      expect(pausedFiltered.map((a: { id: string }) => a.id)).toStrictEqual([
        "sa_paused_p1:active:paused",
      ]);

      // Verify NO "disconnected" choice and profile_id has explicit required: false
      const fields = App.triggers.social_account_status_changed.operation
        .inputFields as PlainInputField[];
      const statusField = fields.find((f) => f.key === "status");
      expect(statusField?.choices).toBeDefined();
      expect("disconnected" in (statusField?.choices as Record<string, string>)).toBe(
        false
      );
      const profileField = fields.find((f) => f.key === "profile_id");
      expect(profileField?.required).toBe(false);
      expect(profileField?.dynamic).toBe("list_profiles.id.label");

      // Null workspace view -> []
      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, null);
      const empty = await appTester(
        App.triggers.social_account_status_changed.operation.perform,
        { authData: AUTH_DATA, inputData: {} }
      );
      expect(empty).toStrictEqual([]);
    });
  });

  describe("ad_proposal_status_changed", () => {
    it("filters by status and ad_account_id, reverses insertion order, maps account currency, and dedupes by proposalId:status", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspaceAds/ws_northstar")
        .reply(200, {
          accounts: {
            ad_eu: {
              displayName: "EU Meta",
              network: "meta",
              status: "writesApproved",
              ceiling: {
                currency: "EUR",
                dailyBudgetCapCents: 20000,
                monthlySpendCeilingCents: 500000,
              },
            },
            ad_us: {
              displayName: "US Google",
              network: "google",
              currency: "USD",
              status: "connectedReadOnly",
            },
          },
          proposals: {
            prop_1: {
              adAccountId: "ad_eu",
              network: "meta",
              kind: "updateBudget",
              field: "dailyBudgetCents",
              currentValue: "5000",
              proposedValue: "6000",
              rationale: "Scale top campaign",
              status: "pendingApproval",
              estimatedDailySpendDeltaCents: 1000,
            },
            prop_2: {
              adAccountId: "ad_us",
              network: "google",
              kind: "pauseCampaign",
              field: "status",
              currentValue: "ACTIVE",
              proposedValue: "PAUSED",
              rationale: "CPA spike",
              status: "approved",
            },
            prop_3: {
              adAccountId: "ad_eu",
              network: "meta",
              kind: "resumeCampaign",
              field: "status",
              currentValue: "PAUSED",
              proposedValue: "ACTIVE",
              rationale: "Restored stock",
              status: "pendingApproval",
            },
            prop_4: {
              adAccountId: "ad_eu",
              network: "meta",
              kind: "updateBudget",
              field: "dailyBudgetCents",
              currentValue: "6000",
              proposedValue: "7000",
              rationale: "Strong ROAS",
              status: "pendingApproval",
            },
            prop_5: {
              adAccountId: "ad_eu",
              network: "meta",
              kind: "pauseCampaign",
              field: "status",
              currentValue: "ACTIVE",
              proposedValue: "PAUSED",
              rationale: "Creative fatigue",
              status: "pendingApproval",
            },
          },
        });

      const items = await appTester(
        App.triggers.ad_proposal_status_changed.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: { status: "pendingApproval", ad_account_id: "ad_eu" },
          meta: { isLoadingSample: true },
        }
      );

      expect(items.map((p: { id: string }) => p.id)).toStrictEqual([
        "prop_5:pendingApproval",
        "prop_4:pendingApproval",
        "prop_3:pendingApproval",
      ]);
      expect(items[0]).toMatchObject({
        ad_account_name: "EU Meta",
        currency: "EUR",
        estimated_daily_spend_delta_minor_units: 0,
      });

      const fields = App.triggers.ad_proposal_status_changed.operation
        .inputFields as PlainInputField[];
      const adAccountField = fields.find((f) => f.key === "ad_account_id");
      expect(adAccountField?.required).toBe(false);
      expect(adAccountField?.dynamic).toBe("list_ad_accounts.id.label");

      // Workspaces with >100 proposals must still surface updates on older (index 0) proposals
      const manyProposals: Record<string, Record<string, unknown>> = {};
      for (let i = 1; i <= 150; i += 1) {
        manyProposals[`prop_${String(i).padStart(3, "0")}`] = {
          adAccountId: "ad_eu",
          network: "meta",
          kind: "updateBudget",
          field: "dailyBudgetCents",
          currentValue: "5000",
          proposedValue: "6000",
          rationale: `Proposal ${String(i)}`,
          status: i === 1 ? "approved" : "pendingApproval",
        };
      }
      nock(API_BASE_URL)
        .get("/v1/WorkspaceAds/ws_northstar")
        .reply(200, {
          accounts: {
            ad_eu: {
              displayName: "EU Meta",
              network: "meta",
              currency: "EUR",
              status: "writesApproved",
            },
          },
          proposals: manyProposals,
        });

      const liveProposals = await appTester(
        App.triggers.ad_proposal_status_changed.operation.perform,
        { authData: AUTH_DATA, inputData: {} }
      );
      expect(liveProposals).toHaveLength(150);
      expect(
        liveProposals.some((p: { id: string }) => p.id === "prop_001:approved")
      ).toBe(true);

      // Null workspace view -> []
      nock(API_BASE_URL).get("/v1/WorkspaceAds/ws_northstar").reply(200, null);
      const empty = await appTester(
        App.triggers.ad_proposal_status_changed.operation.perform,
        { authData: AUTH_DATA, inputData: {} }
      );
      expect(empty).toStrictEqual([]);
    });
  });

  describe("new_analytics_snapshot", () => {
    it("reads WorkspaceOrganicAnalytics, filters by platform and social_account_id, sorts by syncedAt descending with fallback, and enforces strict separation invariant", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspaceOrganicAnalytics/ws_northstar")
        .reply(200, {
          organicPosts: {
            row_a: {
              platform: "linkedin",
              socialAccountId: "sa_li",
              source: "peal",
              impressions: 1000,
              views: 400,
              likes: 50,
              comments: 5,
              shares: 3,
              saves: 2,
              syncedAt: "2026-12-24T12:00:00Z",
            },
            row_b: {
              platform: "linkedin",
              socialAccountId: "sa_li",
              source: "native",
              impressions: 2000,
              views: 800,
              likes: 90,
              comments: 10,
              shares: 7,
              saves: 4,
              syncedAt: "2026-12-20T08:00:00Z",
            },
            row_c: {
              platform: "linkedin",
              socialAccountId: "sa_li",
              source: "peal",
              impressions: 500,
              views: 200,
              likes: 20,
              comments: 1,
              shares: 1,
              saves: 0,
            },
            row_d: {
              platform: "linkedin",
              socialAccountId: "sa_li",
              source: "peal",
              impressions: 600,
              views: 250,
              likes: 25,
              comments: 2,
              shares: 1,
              saves: 1,
            },
            row_other_account: {
              platform: "linkedin",
              socialAccountId: "sa_li_2",
              source: "peal",
              impressions: 9999,
              views: 5000,
              likes: 500,
              comments: 50,
              shares: 25,
              saves: 10,
              syncedAt: "2026-12-26T00:00:00Z",
            },
            row_other_platform: {
              platform: "x",
              socialAccountId: "sa_x",
              source: "native",
              impressions: 3000,
              views: 1500,
              likes: 100,
              comments: 12,
              shares: 8,
              saves: 3,
              syncedAt: "2026-12-26T01:00:00Z",
            },
          },
        });

      const items = await appTester(
        App.triggers.new_analytics_snapshot.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: { platform: "linkedin", social_account_id: "sa_li" },
        }
      );

      expect(items.map((r: { id: string }) => r.id)).toStrictEqual([
        "row_a:2026-12-24T12:00:00.000Z",
        "row_b:2026-12-20T08:00:00.000Z",
        "row_d:initial",
        "row_c:initial",
      ]);
      expect(items[0].strict_separation_invariant).toBe(STRICT_SEPARATION_INVARIANT);

      // Sample mode caps at 3
      nock(API_BASE_URL)
        .get("/v1/WorkspaceOrganicAnalytics/ws_northstar")
        .reply(200, {
          organicPosts: {
            r1: {
              platform: "linkedin",
              source: "peal",
              impressions: 10,
              views: 5,
              likes: 1,
              comments: 0,
              shares: 0,
              saves: 0,
              syncedAt: "2026-12-20T01:00:00Z",
            },
            r2: {
              platform: "linkedin",
              source: "peal",
              impressions: 20,
              views: 10,
              likes: 2,
              comments: 0,
              shares: 0,
              saves: 0,
              syncedAt: "2026-12-21T01:00:00Z",
            },
            r3: {
              platform: "linkedin",
              source: "peal",
              impressions: 30,
              views: 15,
              likes: 3,
              comments: 0,
              shares: 0,
              saves: 0,
              syncedAt: "2026-12-22T01:00:00Z",
            },
            r4: {
              platform: "linkedin",
              source: "peal",
              impressions: 40,
              views: 20,
              likes: 4,
              comments: 0,
              shares: 0,
              saves: 0,
              syncedAt: "2026-12-23T01:00:00Z",
            },
          },
        });

      const sample = await appTester(
        App.triggers.new_analytics_snapshot.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: {},
          meta: { isLoadingSample: true },
        }
      );
      expect(sample.map((r: { row_key: string }) => r.row_key)).toStrictEqual([
        "r4",
        "r3",
        "r2",
      ]);

      // Verify platform altersDynamicFields and social_account_id explicit required: false
      const fields = App.triggers.new_analytics_snapshot.operation
        .inputFields as PlainInputField[];
      const platformField = fields.find((f) => f.key === "platform");
      expect(platformField?.altersDynamicFields).toBe(true);
      const accountField = fields.find((f) => f.key === "social_account_id");
      expect(accountField?.required).toBe(false);
      expect(accountField?.dynamic).toBe("list_social_accounts.id.label");

      // Null workspace view -> []
      nock(API_BASE_URL)
        .get("/v1/WorkspaceOrganicAnalytics/ws_northstar")
        .reply(200, null);
      const empty = await appTester(
        App.triggers.new_analytics_snapshot.operation.perform,
        { authData: AUTH_DATA, inputData: {} }
      );
      expect(empty).toStrictEqual([]);
    });
  });

  describe("Zapier review compliance: sample subset invariant & outputFields type parity", () => {
    const visibleTriggerKeys = [
      "new_post",
      "post_status_changed",
      "review_batch_updated",
      "social_account_status_changed",
      "ad_proposal_status_changed",
      "new_analytics_snapshot",
    ] as const;

    it("registers all 6 visible triggers alongside the 5 hidden triggers with compliant copy and field definitions", () => {
      expect(Object.keys(App.triggers)).toHaveLength(11);

      for (const key of visibleTriggerKeys) {
        const trigger = App.triggers[key];
        expect(trigger).toBeDefined();
        expect(trigger.display.hidden).not.toBe(true);
        expect(trigger.display.description.startsWith("Triggers when ")).toBe(true);
        expect(trigger.display.description.endsWith(".")).toBe(true);
        expect(trigger.display.description.toLowerCase()).not.toContain("peal");
        expect(trigger.display.description.toLowerCase()).not.toContain("sync");

        // Input field compliance: zero bare URLs in helpText
        const inputFields = (trigger.operation.inputFields ?? []) as PlainInputField[];
        for (const field of inputFields) {
          if (field.helpText) {
            expect(field.helpText).not.toMatch(/https?:\/\//iu);
          }
        }

        // Output field & sample parity
        const sample = trigger.operation.sample as Record<string, unknown>;
        const outputFields = (trigger.operation.outputFields ?? []) as PlainOutputField[];
        expect(outputFields.length).toBeGreaterThan(0);

        const outputByKey = new Map(outputFields.map((f) => [f.key, f]));

        for (const field of outputFields) {
          expect(
            VALID_OUTPUT_FIELD_TYPES.has(field.type ?? "string"),
            `${key}.${field.key} has invalid outputField type ${String(field.type)}`
          ).toBe(true);
          if (field.required) {
            expect(
              field.key in sample,
              `required outputField ${key}.${field.key} must exist in static sample`
            ).toBe(true);
          } else {
            expect(
              field.key in sample,
              `optional/nullable outputField ${key}.${field.key} must be omitted from static sample`
            ).toBe(false);
          }
        }

        for (const [sampleKey, sampleVal] of Object.entries(sample)) {
          const field = outputByKey.get(sampleKey);
          expect(
            field,
            `sample key ${key}.${sampleKey} must be declared in outputFields`
          ).toBeDefined();
          assertValueMatchesOutputField(field!, sampleVal, `${key}.sample`);
        }
      }
    });

    it("guarantees keys(sample) ⊆ keys(liveOutput) and outputFields type parity on minimal and rich live payloads", async () => {
      // Minimal payloads (all nullable fields omitted/null)
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .times(2)
        .reply(200, {
          posts: {
            post_min: {
              status: "published",
              previewText: "Minimal post",
              partCount: 1,
              targetCount: 0,
              scheduledAt: null,
              publishedAt: null,
              timeZone: null,
            },
          },
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspaceReviews/ws_northstar")
        .reply(200, {
          batches: {
            rb_min: {
              title: "Minimal Review",
              expiresAt: "2026-12-30T10:00:00Z",
              postCount: 1,
              decidedCount: 0,
              status: "open",
            },
          },
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_min: {
              displayName: "Minimal Account",
              handle: "@min",
              platform: "linkedin",
              status: "active",
              loginKind: null,
              tokenExpiresAt: null,
              xAnalyticsOptIn: false,
            },
          },
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspaceAds/ws_northstar")
        .reply(200, {
          accounts: {},
          proposals: {
            prop_min: {
              adAccountId: "ad_1",
              network: "meta",
              kind: "pauseCampaign",
              field: "status",
              currentValue: "ACTIVE",
              proposedValue: "PAUSED",
              rationale: "Minimal rationale",
              status: "pendingApproval",
              campaignId: null,
              approvedBy: null,
              currentDailyBudgetCents: null,
              proposedDailyBudgetCents: null,
              liveVerifiedValue: null,
              failureReason: null,
            },
          },
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspaceOrganicAnalytics/ws_northstar")
        .reply(200, {
          organicPosts: {
            row_min: {
              postId: null,
              platform: "linkedin",
              source: "native",
              impressions: 100,
              views: 50,
              likes: 10,
              comments: 2,
              shares: 1,
              saves: 0,
            },
          },
        });

      const liveOutputs: Record<(typeof visibleTriggerKeys)[number], Record<string, unknown>> = {
        new_post: (
          await appTester(App.triggers.new_post.operation.perform, {
            authData: AUTH_DATA,
            inputData: {},
          })
        )[0],
        post_status_changed: (
          await appTester(App.triggers.post_status_changed.operation.perform, {
            authData: AUTH_DATA,
            inputData: { status: "published" },
          })
        )[0],
        review_batch_updated: (
          await appTester(App.triggers.review_batch_updated.operation.perform, {
            authData: AUTH_DATA,
            inputData: {},
          })
        )[0],
        social_account_status_changed: (
          await appTester(
            App.triggers.social_account_status_changed.operation.perform,
            {
              authData: AUTH_DATA,
              inputData: {},
            }
          )
        )[0],
        ad_proposal_status_changed: (
          await appTester(App.triggers.ad_proposal_status_changed.operation.perform, {
            authData: AUTH_DATA,
            inputData: {},
          })
        )[0],
        new_analytics_snapshot: (
          await appTester(App.triggers.new_analytics_snapshot.operation.perform, {
            authData: AUTH_DATA,
            inputData: {},
          })
        )[0],
      };

      for (const key of visibleTriggerKeys) {
        const trigger = App.triggers[key];
        const sample = trigger.operation.sample as Record<string, unknown>;
        const outputFields = (trigger.operation.outputFields ?? []) as PlainOutputField[];
        const outputByKey = new Map(outputFields.map((f) => [f.key, f]));
        const live = liveOutputs[key];

        // T004: keys(sample) ⊆ keys(liveOutput)
        for (const sampleKey of Object.keys(sample)) {
          expect(
            sampleKey in live,
            `T004 violation: sample key ${key}.${sampleKey} missing from minimal live output`
          ).toBe(true);
        }

        // T005: every live output key matches its declared outputField type
        for (const [liveKey, liveVal] of Object.entries(live)) {
          const field = outputByKey.get(liveKey);
          expect(
            field,
            `live output key ${key}.${liveKey} must be declared in outputFields`
          ).toBeDefined();
          assertValueMatchesOutputField(field!, liveVal, `${key}.live`);
        }
      }

      // Rich payloads (all optional/nullable fields populated) also match outputFields types
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, {
          posts: {
            post_rich: {
              status: "published",
              title: "Rich Post",
              previewText: "Full metadata post",
              partCount: 2,
              targetCount: 1,
              targets: [
                { targetId: "t1", socialAccountId: "sa_li", platform: "linkedin" },
              ],
              scheduledAt: "2026-12-20T14:00:00-05:00",
              publishedAt: "2026-12-20T14:00:05-05:00",
              timeZone: "America/New_York",
              revision: 3,
            },
          },
        });
      const richPost = (
        await appTester(App.triggers.new_post.operation.perform, {
          authData: AUTH_DATA,
          inputData: {},
        })
      )[0] as Record<string, unknown>;
      const postFields = new Map(
        (App.triggers.new_post.operation.outputFields as PlainOutputField[]).map(
          (f) => [f.key, f]
        )
      );
      for (const [k, v] of Object.entries(richPost)) {
        assertValueMatchesOutputField(postFields.get(k)!, v, "new_post.rich");
      }

      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_rich: {
              displayName: "Rich Account",
              handle: "@rich",
              platform: "instagram",
              profileId: "prof_rich",
              loginKind: "business",
              status: "expiringSoon",
              paused: true,
              tokenExpiresAt: "2027-01-15T00:00:00Z",
              xAnalyticsOptIn: false,
            },
          },
        });
      const richAccount = (
        await appTester(
          App.triggers.social_account_status_changed.operation.perform,
          { authData: AUTH_DATA, inputData: {} }
        )
      )[0] as Record<string, unknown>;
      const accountFields = new Map(
        (
          App.triggers.social_account_status_changed.operation
            .outputFields as PlainOutputField[]
        ).map((f) => [f.key, f])
      );
      for (const [k, v] of Object.entries(richAccount)) {
        assertValueMatchesOutputField(
          accountFields.get(k)!,
          v,
          "social_account_status_changed.rich"
        );
      }

      nock(API_BASE_URL)
        .get("/v1/WorkspaceAds/ws_northstar")
        .reply(200, {
          accounts: {
            ad_rich: {
              displayName: "Rich Meta",
              network: "meta",
              currency: "USD",
              status: "writesApproved",
            },
          },
          proposals: {
            prop_rich: {
              adAccountId: "ad_rich",
              network: "meta",
              kind: "updateBudget",
              targetRef: "camp_123",
              campaignId: "camp_123",
              field: "dailyBudgetCents",
              currentValue: "5000",
              proposedValue: "8000",
              rationale: "Scale winners",
              status: "failed",
              estimatedDailySpendDeltaCents: 3000,
              currentDailyBudgetCents: 5000,
              proposedDailyBudgetCents: 8000,
              approvedBy: "usr_owner",
              liveVerifiedValue: "5000",
              failureReason: "Provider rate limit",
            },
          },
        });
      const richProposal = (
        await appTester(App.triggers.ad_proposal_status_changed.operation.perform, {
          authData: AUTH_DATA,
          inputData: {},
        })
      )[0] as Record<string, unknown>;
      const proposalFields = new Map(
        (
          App.triggers.ad_proposal_status_changed.operation
            .outputFields as PlainOutputField[]
        ).map((f) => [f.key, f])
      );
      for (const [k, v] of Object.entries(richProposal)) {
        assertValueMatchesOutputField(
          proposalFields.get(k)!,
          v,
          "ad_proposal_status_changed.rich"
        );
      }

      nock(API_BASE_URL)
        .get("/v1/WorkspaceOrganicAnalytics/ws_northstar")
        .reply(200, {
          organicPosts: {
            row_rich: {
              postId: "post_123",
              platform: "linkedin",
              socialAccountId: "sa_li",
              source: "peal",
              impressions: 5000,
              views: 2500,
              likes: 200,
              comments: 30,
              shares: 15,
              saves: 12,
              syncedAt: "2026-12-25T16:45:00Z",
            },
          },
        });
      const richAnalytics = (
        await appTester(App.triggers.new_analytics_snapshot.operation.perform, {
          authData: AUTH_DATA,
          inputData: {},
        })
      )[0] as Record<string, unknown>;
      const analyticsFields = new Map(
        (
          App.triggers.new_analytics_snapshot.operation
            .outputFields as PlainOutputField[]
        ).map((f) => [f.key, f])
      );
      for (const [k, v] of Object.entries(richAnalytics)) {
        assertValueMatchesOutputField(
          analyticsFields.get(k)!,
          v,
          "new_analytics_snapshot.rich"
        );
      }
    });
  });
});
