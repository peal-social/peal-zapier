import nock from "nock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import zapier from "zapier-platform-core";

import App from "../src/index.js";
import { API_BASE_URL } from "../src/lib/constants.js";

const appTester = zapier.createAppTester(App);

const AUTH_DATA = {
  access_token: "tok_access_synthetic_actions_01",
  workspaceId: "ws_northstar",
  workspaceSlug: "northstar",
  workspaceName: "Northstar Studio",
  workspacePlanTier: "pro",
};

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

describe("core create actions", () => {
  beforeEach(() => {
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });

  describe("create_post", () => {
    it("renders dynamic scheduled_at/time_zone fields ONLY when publish_action is schedule", () => {
      const dynamicFieldFn = App.creates.create_post.operation.inputFields.find(
        (f) => typeof f === "function"
      );
      expect(typeof dynamicFieldFn).toBe("function");
      if (typeof dynamicFieldFn !== "function") {
        throw new Error("Expected dynamic field function");
      }

      const draftFields = dynamicFieldFn(
        {} as Parameters<typeof dynamicFieldFn>[0],
        {
          authData: AUTH_DATA,
          inputData: { publish_action: "draft" },
        } as unknown as Parameters<typeof dynamicFieldFn>[1]
      );
      expect(draftFields).toStrictEqual([]);

      const scheduleFields = dynamicFieldFn(
        {} as Parameters<typeof dynamicFieldFn>[0],
        {
          authData: AUTH_DATA,
          inputData: { publish_action: "schedule" },
        } as unknown as Parameters<typeof dynamicFieldFn>[1]
      );
      expect(Array.isArray(scheduleFields)).toBe(true);
      if (Array.isArray(scheduleFields)) {
        expect(scheduleFields.map((f) => f.key)).toStrictEqual([
          "scheduled_at",
          "time_zone",
        ]);
      }
    });

    it("uploads media sequentially before CreatePost, attaches alt text & platform options, ignores stale scheduled_at in draft mode", async () => {
      const callOrder: string[] = [];
      let createPayload: Record<string, unknown> | undefined;

      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, () => {
          callOrder.push("connections");
          return {
            connections: {
              sa_li: {
                displayName: "Northstar LinkedIn",
                handle: "@northstar",
                platform: "linkedin",
                status: "active",
                xAnalyticsOptIn: false,
              },
              sa_th: {
                displayName: "Northstar Threads",
                handle: "@northstar_th",
                platform: "threads",
                status: "active",
                xAnalyticsOptIn: false,
              },
            },
          };
        });

      nock(API_BASE_URL)
        .post("/v1/media/from-url")
        .reply(200, () => {
          callOrder.push("media_from_url");
          return {
            data: {
              mediaId: "med_hero_01",
              objectKey: "ws_northstar/media/med_hero_01/hero.jpg",
              publicUrl: "https://cdn.peal.social/ws_northstar/media/med_hero_01/hero.jpg",
              status: "ready",
            },
          };
        });

      nock(API_BASE_URL)
        .post("/v1/CreatePost", (body) => {
          callOrder.push("create_post");
          createPayload = body as Record<string, unknown>;
          return true;
        })
        .reply(200, {
          reply: { postId: "post_created_01" },
          stream: "post:ws_northstar:post_created_01",
          version: 1,
          sig: "sig_01",
          commits: [{ stream: "post:ws_northstar:post_created_01", version: 1, sig: "sig_01" }],
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({
          stream: "post:ws_northstar:post_created_01",
          version: "1",
          sig: "sig_01",
        })
        .reply(200, () => {
          callOrder.push("read_posts");
          return {
            posts: {
              post_created_01: {
                status: "draft",
                title: "Winter Drop",
                previewText: "Launching next week.",
                partCount: 2,
                targetCount: 2,
                targets: [
                  { targetId: "tgt_1", socialAccountId: "sa_li", platform: "linkedin" },
                  { targetId: "tgt_2", socialAccountId: "sa_th", platform: "threads" },
                ],
                revision: 0,
              },
            },
          };
        });

      const result = await appTester(App.creates.create_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          social_account_ids: ["sa_li", "sa_th"],
          text: "Launching next week.",
          title: "Winter Drop",
          follow_up_texts: ["Details in the thread."],
          media_url: "https://assets.example.com/hero.jpg",
          media_alt_text: "Winter product photo",
          first_comment: "Link in bio.",
          publish_action: "draft",
          // Stale scheduled_at from prior Zap edit must be ignored in draft mode
          scheduled_at: "not-even-a-date",
          linkedin_visibility: "connections",
          threads_reply_control: "accounts_you_follow",
        },
      });

      expect(callOrder).toStrictEqual([
        "connections",
        "media_from_url",
        "create_post",
        "read_posts",
      ]);

      const input = (createPayload as { input: Record<string, unknown> }).input;
      expect(input.title).toBe("Winter Drop");
      expect(input.parts).toStrictEqual([
        {
          text: "Launching next week.",
          mediaIds: ["med_hero_01"],
          altTextByMediaId: { med_hero_01: "Winter product photo" },
        },
        {
          text: "Details in the thread.",
          mediaIds: [],
        },
      ]);
      const targets = input.targets as Array<Record<string, unknown>>;
      expect(targets).toHaveLength(2);
      expect(targets[0]).toMatchObject({
        socialAccountId: "sa_li",
        platform: "linkedin",
        firstComment: "Link in bio.",
        options: { platform: "linkedin", visibility: "connections" },
      });
      expect(targets[1]).toMatchObject({
        socialAccountId: "sa_th",
        platform: "threads",
        options: { platform: "threads", replyControl: "accounts_you_follow" },
      });
      // Ensure Threads locationId is never present
      expect("locationId" in (targets[1]?.options as Record<string, unknown>)).toBe(false);

      expect(result).toMatchObject({
        id: "post_created_01",
        post_id: "post_created_01",
        status: "draft",
        status_label: "Draft",
        platforms: ["linkedin", "threads"],
        app_url: "https://app.peal.social/northstar/publish/post_created_01",
      });
    });

    it("blocks YouTube immediate scheduling and paused accounts BEFORE uploading media or calling CreatePost", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_yt: {
              displayName: "Northstar YouTube",
              handle: "@northstar_yt",
              platform: "youtube",
              status: "active",
              xAnalyticsOptIn: false,
            },
          },
        });

      await expect(
        appTester(App.creates.create_post.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            social_account_ids: ["sa_yt"],
            text: "New demo video",
            media_url: "https://assets.example.com/video.mp4",
            publish_action: "schedule",
            scheduled_at: "2026-12-30T15:00:00Z",
          },
        })
      ).rejects.toThrow("YouTube posts require human approval");

      // Verify paused account is also blocked pre-flight
      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_paused: {
              displayName: "Paused LinkedIn",
              handle: "@paused",
              platform: "linkedin",
              status: "active",
              paused: true,
              xAnalyticsOptIn: false,
            },
          },
        });

      await expect(
        appTester(App.creates.create_post.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            social_account_ids: ["sa_paused"],
            text: "Scheduled while paused",
            publish_action: "schedule",
            scheduled_at: "2026-12-30T15:00:00Z",
          },
        })
      ).rejects.toThrow("paused");
    });

    it("creates and immediately schedules a post normalizing scheduled_at and time_zone", async () => {
      let scheduleInput: Record<string, unknown> | undefined;

      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_li: {
              displayName: "Northstar LinkedIn",
              handle: "@northstar",
              platform: "linkedin",
              status: "active",
              xAnalyticsOptIn: false,
            },
          },
        });

      nock(API_BASE_URL)
        .post("/v1/CreatePost")
        .reply(200, {
          reply: { postId: "post_sched_01" },
          stream: "post:ws_northstar:post_sched_01",
          version: 1,
          sig: null,
          commits: [{ stream: "post:ws_northstar:post_sched_01", version: 1 }],
        });

      nock(API_BASE_URL)
        .post("/v1/SchedulePost", (body) => {
          scheduleInput = (body as { input: Record<string, unknown> }).input;
          return true;
        })
        .reply(200, {
          reply: null,
          stream: "post:ws_northstar:post_sched_01",
          version: 2,
          sig: "sig_02",
          commits: [{ stream: "post:ws_northstar:post_sched_01", version: 2 }],
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({
          stream: "post:ws_northstar:post_sched_01",
          version: "2",
          sig: "sig_02",
        })
        .reply(200, {
          posts: {
            post_sched_01: {
              status: "scheduled",
              previewText: "Scheduled announcement",
              partCount: 1,
              targetCount: 1,
              targets: [{ targetId: "tgt_1", socialAccountId: "sa_li", platform: "linkedin" }],
              scheduledAt: "2026-12-30T15:00:00.000Z",
              timeZone: "America/New_York",
              revision: 0,
            },
          },
        });

      const result = await appTester(App.creates.create_post.operation.perform, {
        authData: AUTH_DATA,
        meta: { timezone: "America/New_York" },
        inputData: {
          social_account_ids: ["sa_li"],
          text: "Scheduled announcement",
          publish_action: "schedule",
          scheduled_at: "2026-12-30T10:00:00-05:00",
        },
      });

      expect(scheduleInput).toStrictEqual({
        workspaceId: "ws_northstar",
        postId: "post_sched_01",
        scheduledAt: "2026-12-30T15:00:00.000Z",
        timeZone: "America/New_York",
      });
      expect(result.status).toBe("scheduled");
      expect(result.scheduled_at).toBe("2026-12-30T15:00:00.000Z");
      expect(result.time_zone).toBe("America/New_York");
    });

    it("submits a YouTube post for review via publish_action: submit_for_review", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_yt: {
              displayName: "Northstar YouTube",
              handle: "@northstar_yt",
              platform: "youtube",
              status: "active",
              xAnalyticsOptIn: false,
            },
          },
        });

      nock(API_BASE_URL)
        .post("/v1/CreatePost", (body) => {
          const input = (body as { input: { targets: Array<{ options?: Record<string, unknown> }> } }).input;
          return (
            input.targets[0]?.options?.platform === "youtube" &&
            input.targets[0]?.options?.title === "Product Demo" &&
            input.targets[0]?.options?.privacy === "unlisted"
          );
        })
        .reply(200, {
          reply: { postId: "post_yt_01" },
          stream: "post:ws_northstar:post_yt_01",
          version: 1,
          sig: null,
          commits: [{ stream: "post:ws_northstar:post_yt_01", version: 1 }],
        });

      nock(API_BASE_URL)
        .post("/v1/SubmitPostForReview", (body) => {
          const input = (body as { input: Record<string, unknown> }).input;
          return input.postId === "post_yt_01" && input.workspaceId === "ws_northstar";
        })
        .reply(200, {
          reply: null,
          stream: "post:ws_northstar:post_yt_01",
          version: 2,
          sig: null,
          commits: [{ stream: "post:ws_northstar:post_yt_01", version: 2 }],
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({ stream: "post:ws_northstar:post_yt_01", version: "2" })
        .reply(200, {
          posts: {
            post_yt_01: {
              status: "inReview",
              previewText: "Full product walkthrough",
              partCount: 1,
              targetCount: 1,
              targets: [{ targetId: "tgt_yt", socialAccountId: "sa_yt", platform: "youtube" }],
              revision: 0,
            },
          },
        });

      const res = await appTester(App.creates.create_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          social_account_ids: ["sa_yt"],
          text: "Full product walkthrough",
          publish_action: "submit_for_review",
          youtube_title: "Product Demo",
          youtube_privacy: "unlisted",
        },
      });

      expect(res.status).toBe("inReview");
      expect(res.platforms).toStrictEqual(["youtube"]);
    });

    it("omits unsupported Bluesky 'limited' reply mode and validates IANA time_zone pre-flight before any API calls", async () => {
      const blueskyField = App.creates.create_post.operation.inputFields.find(
        (f): f is { key: string; choices?: Record<string, string> } =>
          typeof f === "object" && "key" in f && f.key === "bluesky_replies"
      );
      expect(blueskyField?.choices).toStrictEqual({
        everyone: "Everyone",
        nobody: "Nobody",
      });

      // Invalid explicit IANA time_zone rejects pre-flight BEFORE WorkspaceConnections, media upload, or CreatePost
      await expect(
        appTester(App.creates.create_post.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            social_account_ids: ["sa_li"],
            text: "Bad timezone",
            media_url: "https://assets.example.com/hero.jpg",
            publish_action: "schedule",
            scheduled_at: "2026-12-30T15:00:00Z",
            time_zone: "PST",
          },
        })
      ).rejects.toThrow("IANA time zone");

      // Rejecting Bluesky "limited" happens before media upload or CreatePost
      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_bsky: {
              displayName: "Northstar Bluesky",
              handle: "@northstar.bsky.social",
              platform: "bluesky",
              status: "active",
              xAnalyticsOptIn: false,
            },
          },
        });

      await expect(
        appTester(App.creates.create_post.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            social_account_ids: ["sa_bsky"],
            text: "Bluesky post",
            media_url: "https://assets.example.com/hero.jpg",
            bluesky_replies: "limited",
          },
        })
      ).rejects.toThrow("Bluesky Replies must be one of: everyone, nobody");
    });

    it("allows captionless media-only posts/Stories and rejects when both text and media are blank", async () => {
      await expect(
        appTester(App.creates.create_post.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            social_account_ids: ["sa_ig"],
            text: "   ",
          },
        })
      ).rejects.toThrow("Provide Post Text or attach at least one media item");

      let sentParts: unknown;
      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_ig: {
              displayName: "Northstar Instagram",
              handle: "@northstar",
              platform: "instagram",
              status: "active",
              xAnalyticsOptIn: false,
            },
          },
        });

      nock(API_BASE_URL)
        .post("/v1/CreatePost", (body) => {
          sentParts = (body as { input: { parts: unknown } }).input.parts;
          return true;
        })
        .reply(200, {
          reply: { postId: "post_story_01" },
          stream: "post:ws_northstar:post_story_01",
          version: 1,
          sig: null,
          commits: [{ stream: "post:ws_northstar:post_story_01", version: 1 }],
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({ stream: "post:ws_northstar:post_story_01", version: "1" })
        .reply(200, {
          posts: {
            post_story_01: {
              status: "draft",
              previewText: "",
              partCount: 1,
              targetCount: 1,
              targets: [
                {
                  targetId: "tgt_ig",
                  socialAccountId: "sa_ig",
                  platform: "instagram",
                  options: { platform: "instagram", format: "story" },
                },
              ],
              revision: 0,
            },
          },
        });

      const storyPost = await appTester(App.creates.create_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          social_account_ids: ["sa_ig"],
          media_ids: ["med_story_01"],
          instagram_format: "story",
        },
      });

      expect(sentParts).toStrictEqual([{ text: "", mediaIds: ["med_story_01"] }]);
      expect(storyPost.id).toBe("post_story_01");
    });

    it("blocks scheduling a TikTok Direct Post without tiktok_privacy_level pre-flight, while allowing Draft Inbox", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .times(2)
        .reply(200, {
          connections: {
            sa_tt: {
              displayName: "Northstar TikTok",
              handle: "@northstar_tt",
              platform: "tiktok",
              status: "active",
              xAnalyticsOptIn: false,
            },
          },
        });

      await expect(
        appTester(App.creates.create_post.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            social_account_ids: ["sa_tt"],
            text: "TikTok clip",
            media_url: "https://assets.example.com/clip.mp4",
            publish_action: "schedule",
            scheduled_at: "2026-12-30T15:00:00Z",
          },
        })
      ).rejects.toThrow("TikTok Privacy Level");

      // Draft Inbox succeeds without privacy_level
      nock(API_BASE_URL)
        .post("/v1/CreatePost")
        .reply(200, {
          reply: { postId: "post_tt_inbox" },
          stream: "post:ws_northstar:post_tt_inbox",
          version: 1,
          sig: null,
          commits: [{ stream: "post:ws_northstar:post_tt_inbox", version: 1 }],
        });
      nock(API_BASE_URL)
        .post("/v1/SchedulePost")
        .reply(200, {
          reply: null,
          stream: "post:ws_northstar:post_tt_inbox",
          version: 2,
          sig: null,
          commits: [{ stream: "post:ws_northstar:post_tt_inbox", version: 2 }],
        });
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({ stream: "post:ws_northstar:post_tt_inbox", version: "2" })
        .reply(200, {
          posts: {
            post_tt_inbox: {
              status: "scheduled",
              previewText: "TikTok inbox clip",
              partCount: 1,
              targetCount: 1,
              targets: [
                {
                  targetId: "tgt_tt",
                  socialAccountId: "sa_tt",
                  platform: "tiktok",
                  options: { platform: "tiktok", deliveryMode: "draftInbox" },
                },
              ],
              scheduledAt: "2026-12-30T15:00:00.000Z",
              timeZone: "UTC",
              revision: 0,
            },
          },
        });

      const inboxRes = await appTester(App.creates.create_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          social_account_ids: ["sa_tt"],
          text: "TikTok inbox clip",
          media_ids: ["med_tt_01"],
          publish_action: "schedule",
          scheduled_at: "2026-12-30T15:00:00Z",
          tiktok_delivery_mode: "draftInbox",
        },
      });
      expect(inboxRes.status).toBe("scheduled");
    });
  });

  describe("update_post", () => {
    it("omits blank title and preserves existing targetId, options, and targets when social_account_ids is omitted", async () => {
      let updateInput: Record<string, unknown> | undefined;

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, {
          posts: {
            post_edit_01: {
              status: "scheduled",
              title: "Original Title",
              previewText: "Old copy",
              partCount: 1,
              parts: [{ text: "Old copy", mediaIds: ["med_existing_01"] }],
              targetCount: 1,
              targets: [
                {
                  targetId: "tgt_keep_01",
                  socialAccountId: "sa_li",
                  platform: "linkedin",
                  options: { platform: "linkedin", visibility: "connections" },
                  firstComment: "Original comment",
                },
              ],
              revision: 1,
            },
          },
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_li: {
              displayName: "Northstar LinkedIn",
              handle: "@northstar",
              platform: "linkedin",
              status: "active",
              xAnalyticsOptIn: false,
            },
          },
        });

      nock(API_BASE_URL)
        .post("/v1/UpdatePost", (body) => {
          updateInput = (body as { input: Record<string, unknown> }).input;
          return true;
        })
        .reply(200, {
          reply: { revision: 2 },
          stream: "post:ws_northstar:post_edit_01",
          version: 3,
          sig: "sig_03",
          commits: [{ stream: "post:ws_northstar:post_edit_01", version: 3 }],
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({
          stream: "post:ws_northstar:post_edit_01",
          version: "3",
          sig: "sig_03",
        })
        .reply(200, {
          posts: {
            post_edit_01: {
              status: "draft",
              title: "Original Title",
              previewText: "Updated copy",
              partCount: 1,
              targetCount: 1,
              targets: [
                {
                  targetId: "tgt_keep_01",
                  socialAccountId: "sa_li",
                  platform: "linkedin",
                },
              ],
              revision: 2,
            },
          },
        });

      const result = await appTester(App.creates.update_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          post_id: "post_edit_01",
          text: "Updated copy",
          title: "   ",
        },
      });

      expect(updateInput).toBeDefined();
      expect("title" in (updateInput ?? {})).toBe(false);
      expect(updateInput?.targets).toStrictEqual([
        {
          targetId: "tgt_keep_01",
          socialAccountId: "sa_li",
          platform: "linkedin",
          options: { platform: "linkedin", visibility: "connections" },
          firstComment: "Original comment",
        },
      ]);
      expect(updateInput?.parts).toStrictEqual([
        { text: "Updated copy", mediaIds: ["med_existing_01"] },
      ]);
      expect(result).toMatchObject({
        id: "post_edit_01",
        status: "draft",
        title: "Original Title",
        revision: 2,
      });
    });

    it("preserves target overrideParts and existing follow-up thread parts when follow_up_texts is omitted", async () => {
      let updateInput: Record<string, unknown> | undefined;

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, {
          posts: {
            post_thread_01: {
              status: "draft",
              title: "Launch Thread",
              previewText: "Part 1 old",
              partCount: 2,
              parts: [
                { text: "Part 1 old", mediaIds: ["med_1"] },
                {
                  text: "Part 2 keep me",
                  mediaIds: ["med_2"],
                  altTextByMediaId: { med_2: "Chart screenshot" },
                },
              ],
              targetCount: 1,
              targets: [
                {
                  targetId: "tgt_x_01",
                  socialAccountId: "sa_x",
                  platform: "x",
                  overrideParts: [
                    { text: "Custom X override copy", mediaIds: ["med_x"] },
                  ],
                },
              ],
              revision: 1,
            },
          },
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_x: {
              displayName: "Northstar X",
              handle: "@northstar_x",
              platform: "x",
              status: "active",
              xAnalyticsOptIn: true,
            },
          },
        });

      nock(API_BASE_URL)
        .post("/v1/UpdatePost", (body) => {
          updateInput = (body as { input: Record<string, unknown> }).input;
          return true;
        })
        .reply(200, {
          reply: { revision: 2 },
          stream: "post:ws_northstar:post_thread_01",
          version: 4,
          sig: null,
          commits: [{ stream: "post:ws_northstar:post_thread_01", version: 4 }],
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({ stream: "post:ws_northstar:post_thread_01", version: "4" })
        .reply(200, {
          posts: {
            post_thread_01: {
              status: "draft",
              title: "Launch Thread",
              previewText: "Part 1 updated",
              partCount: 2,
              targetCount: 1,
              targets: [{ targetId: "tgt_x_01", socialAccountId: "sa_x", platform: "x" }],
              revision: 2,
            },
          },
        });

      await appTester(App.creates.update_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          post_id: "post_thread_01",
          text: "Part 1 updated",
        },
      });

      expect(updateInput?.parts).toStrictEqual([
        { text: "Part 1 updated", mediaIds: ["med_1"] },
        {
          text: "Part 2 keep me",
          mediaIds: ["med_2"],
          altTextByMediaId: { med_2: "Chart screenshot" },
        },
      ]);
      expect(updateInput?.targets).toStrictEqual([
        {
          targetId: "tgt_x_01",
          socialAccountId: "sa_x",
          platform: "x",
          overrideParts: [
            { text: "Custom X override copy", mediaIds: ["med_x"] },
          ],
        },
      ]);
    });

    it("allows updating captionless media-only posts when media is attached or preserved", async () => {
      let sentParts: unknown;
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, {
          posts: {
            post_story_edit: {
              status: "draft",
              previewText: "",
              partCount: 1,
              parts: [{ text: "", mediaIds: ["med_story_1"] }],
              targetCount: 1,
              targets: [
                { targetId: "tgt_ig", socialAccountId: "sa_ig", platform: "instagram" },
              ],
              revision: 0,
            },
          },
        });
      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_ig: {
              displayName: "Northstar Instagram",
              handle: "@northstar",
              platform: "instagram",
              status: "active",
              xAnalyticsOptIn: false,
            },
          },
        });
      nock(API_BASE_URL)
        .post("/v1/UpdatePost", (body) => {
          sentParts = (body as { input: { parts: unknown } }).input.parts;
          return true;
        })
        .reply(200, {
          reply: { revision: 1 },
          stream: "post:ws_northstar:post_story_edit",
          version: 2,
          sig: null,
          commits: [{ stream: "post:ws_northstar:post_story_edit", version: 2 }],
        });
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({ stream: "post:ws_northstar:post_story_edit", version: "2" })
        .reply(200, {
          posts: {
            post_story_edit: {
              status: "draft",
              previewText: "",
              partCount: 1,
              targetCount: 1,
              targets: [
                { targetId: "tgt_ig", socialAccountId: "sa_ig", platform: "instagram" },
              ],
              revision: 1,
            },
          },
        });

      const updated = await appTester(App.creates.update_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          post_id: "post_story_edit",
          media_ids: ["med_story_2"],
        },
      });
      expect(sentParts).toStrictEqual([{ text: "", mediaIds: ["med_story_2"] }]);
      expect(updated.revision).toBe(1);
    });

    it("preserves existing post text on partial updates when Post Text is left blank", async () => {
      let updateInput: Record<string, unknown> | undefined;
      const longExistingCaption = "Existing full caption ".repeat(10).trim();

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, {
          posts: {
            post_partial_edit: {
              status: "draft",
              title: "Old Title",
              previewText: longExistingCaption.slice(0, 140),
              partCount: 1,
              parts: [{ text: longExistingCaption, mediaIds: ["med_hero"] }],
              targetCount: 1,
              targets: [
                { targetId: "tgt_li", socialAccountId: "sa_li", platform: "linkedin" },
              ],
              revision: 1,
            },
          },
        });
      nock(API_BASE_URL)
        .get("/v1/WorkspaceConnections/ws_northstar")
        .reply(200, {
          connections: {
            sa_li: {
              displayName: "Northstar LinkedIn",
              handle: "@northstar",
              platform: "linkedin",
              status: "active",
              xAnalyticsOptIn: false,
            },
          },
        });
      nock(API_BASE_URL)
        .post("/v1/UpdatePost", (body) => {
          updateInput = (body as { input: Record<string, unknown> }).input;
          return true;
        })
        .reply(200, {
          reply: { revision: 2 },
          stream: "post:ws_northstar:post_partial_edit",
          version: 3,
          sig: null,
          commits: [{ stream: "post:ws_northstar:post_partial_edit", version: 3 }],
        });
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({ stream: "post:ws_northstar:post_partial_edit", version: "3" })
        .reply(200, {
          posts: {
            post_partial_edit: {
              status: "draft",
              title: "New Title",
              previewText: longExistingCaption.slice(0, 140),
              partCount: 1,
              targetCount: 1,
              targets: [
                { targetId: "tgt_li", socialAccountId: "sa_li", platform: "linkedin" },
              ],
              revision: 2,
            },
          },
        });

      await appTester(App.creates.update_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          post_id: "post_partial_edit",
          title: "New Title",
          text: "   ",
        },
      });

      expect(updateInput?.parts).toStrictEqual([
        { text: longExistingCaption, mediaIds: ["med_hero"] },
      ]);
      expect(updateInput?.title).toBe("New Title");
    });
  });

  describe("schedule_post, submit_post_for_review, cancel_post", () => {
    it("schedule_post sends revision and returns full MappedPost", async () => {
      nock(API_BASE_URL)
        .post("/v1/SchedulePost", (body) => {
          const input = (body as { input: Record<string, unknown> }).input;
          return (
            input.postId === "post_1" &&
            input.scheduledAt === "2026-12-30T15:00:00.000Z" &&
            input.timeZone === "UTC" &&
            input.revision === 2
          );
        })
        .reply(200, {
          reply: null,
          stream: "post:ws_northstar:post_1",
          version: 4,
          sig: "sig_04",
          commits: [{ stream: "post:ws_northstar:post_1", version: 4 }],
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({ stream: "post:ws_northstar:post_1", version: "4", sig: "sig_04" })
        .reply(200, {
          posts: {
            post_1: {
              status: "scheduled",
              previewText: "Ready to ship",
              partCount: 1,
              targetCount: 1,
              scheduledAt: "2026-12-30T15:00:00.000Z",
              timeZone: "UTC",
              revision: 2,
            },
          },
        });

      const res = await appTester(App.creates.schedule_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          post_id: "post_1",
          scheduled_at: "2026-12-30T15:00:00Z",
          revision: "2",
        },
      });

      expect(res).toMatchObject({
        id: "post_1",
        post_id: "post_1",
        status: "scheduled",
        scheduled_at: "2026-12-30T15:00:00.000Z",
      });

      await expect(
        appTester(App.creates.schedule_post.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            post_id: "post_1",
            scheduled_at: "2026-12-30T15:00:00Z",
            time_zone: "america/new_york",
          },
        })
      ).rejects.toThrow("IANA time zone");
    });

    it("submit_post_for_review sends SubmitPostForReview and returns MappedPost", async () => {
      nock(API_BASE_URL)
        .post("/v1/SubmitPostForReview", (body) => {
          const input = (body as { input: Record<string, unknown> }).input;
          return input.workspaceId === "ws_northstar" && input.postId === "post_rev_1";
        })
        .reply(200, {
          reply: null,
          stream: "post:ws_northstar:post_rev_1",
          version: 2,
          sig: null,
          commits: [{ stream: "post:ws_northstar:post_rev_1", version: 2 }],
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({ stream: "post:ws_northstar:post_rev_1", version: "2" })
        .reply(200, {
          posts: {
            post_rev_1: {
              status: "inReview",
              previewText: "Needs approval",
              partCount: 1,
              targetCount: 1,
              revision: 0,
            },
          },
        });

      const res = await appTester(
        App.creates.submit_post_for_review.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: { post_id: "post_rev_1" },
        }
      );

      expect(res.status).toBe("inReview");
      expect(res.status_label).toBe("In Review");
    });

    it("cancel_post throws HaltedError on already-published posts and cancels drafts cleanly", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, {
          posts: {
            post_pub: {
              status: "published",
              previewText: "Already live",
              partCount: 1,
              targetCount: 1,
              publishedAt: "2026-12-20T10:00:00Z",
            },
          },
        });

      try {
        await appTester(App.creates.cancel_post.operation.perform, {
          authData: AUTH_DATA,
          inputData: { post_id: "post_pub" },
        });
        expect.unreachable("Expected HaltedError");
      } catch (err) {
        expect(err).toBeInstanceOf(Error);
        expect((err as Error).name).toBe("HaltedError");
        expect((err as Error).message).toContain("already been published");
      }

      // Draft cancellation succeeds
      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .reply(200, {
          posts: {
            post_draft: {
              status: "draft",
              previewText: "Cancel me",
              partCount: 1,
              targetCount: 1,
            },
          },
        });

      nock(API_BASE_URL)
        .post("/v1/CancelPost")
        .reply(200, {
          reply: null,
          stream: "post:ws_northstar:post_draft",
          version: 2,
          sig: null,
          commits: [{ stream: "post:ws_northstar:post_draft", version: 2 }],
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspacePosts/ws_northstar")
        .query({ stream: "post:ws_northstar:post_draft", version: "2" })
        .reply(200, {
          posts: {
            post_draft: {
              status: "cancelled",
              previewText: "Cancel me",
              partCount: 1,
              targetCount: 1,
            },
          },
        });

      const cancelled = await appTester(App.creates.cancel_post.operation.perform, {
        authData: AUTH_DATA,
        inputData: { post_id: "post_draft" },
      });

      expect(cancelled.status).toBe("cancelled");
      expect(cancelled.status_label).toBe("Cancelled");
    });
  });

  describe("upload_media", () => {
    it("uploads via file or source_url and throws friendly error if both are blank", async () => {
      await expect(
        appTester(App.creates.upload_media.operation.perform, {
          authData: AUTH_DATA,
          inputData: { file: "", source_url: "   " },
        })
      ).rejects.toThrow("Provide either a File or a public HTTPS Source URL");

      nock("https://zapier-files.example.com")
        .get("/hydrate/photo.jpg")
        .reply(200, JPEG_BYTES, { "content-length": String(JPEG_BYTES.byteLength) });

      nock(API_BASE_URL)
        .post("/v1/media/uploads")
        .reply(200, {
          data: {
            mediaId: "med_act_01",
            objectKey: "ws_northstar/media/med_act_01/photo.jpg",
            publicUrl: "https://cdn.peal.social/ws_northstar/media/med_act_01/photo.jpg",
            uploadMode: "single_put",
            uploadUrl: "https://s3.r2.example.com/bucket/med_act_01",
            headers: { "content-type": "image/jpeg" },
          },
        });

      nock("https://s3.r2.example.com")
        .put("/bucket/med_act_01")
        .reply(200, "");

      nock(API_BASE_URL)
        .post("/v1/media/uploads/med_act_01/complete", {})
        .reply(200, {
          data: {
            mediaId: "med_act_01",
            objectKey: "ws_northstar/media/med_act_01/photo.jpg",
            publicUrl: "https://cdn.peal.social/ws_northstar/media/med_act_01/photo.jpg",
            status: "ready",
          },
        });

      const uploaded = await appTester(App.creates.upload_media.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          file: "https://zapier-files.example.com/hydrate/photo.jpg",
        },
      });

      expect(uploaded).toStrictEqual({
        id: "med_act_01",
        media_id: "med_act_01",
        object_key: "ws_northstar/media/med_act_01/photo.jpg",
        public_url: "https://cdn.peal.social/ws_northstar/media/med_act_01/photo.jpg",
        status: "ready",
        file_name: "photo.jpg",
        mime_type: "image/jpeg",
        app_url: "https://app.peal.social/northstar/media",
      });

      // Also works via source_url
      nock(API_BASE_URL)
        .post("/v1/media/from-url")
        .reply(200, {
          data: {
            mediaId: "med_act_02",
            objectKey: "ws_northstar/media/med_act_02/deck.pdf",
            publicUrl: "https://cdn.peal.social/ws_northstar/media/med_act_02/deck.pdf",
            status: "ready",
          },
        });

      const ingested = await appTester(App.creates.upload_media.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          source_url: "https://assets.example.com/deck.pdf",
          profile_id: "prof_acme_01",
        },
      });

      expect(ingested).toMatchObject({
        id: "med_act_02",
        media_id: "med_act_02",
        file_name: "deck.pdf",
        mime_type: "application/pdf",
      });
    });
  });

  describe("create_review_batch", () => {
    it("enforces 30-day clock-skew safety margin and returns MappedReviewBatch with optional review_url", async () => {
      let sentExpiresAt: string | undefined;
      const beforeMs = Date.now();

      nock(API_BASE_URL)
        .post("/v1/CreateReviewBatch", (body) => {
          const input = (body as { input: Record<string, unknown> }).input;
          sentExpiresAt = input.expiresAt as string;
          return true;
        })
        .reply(200, {
          reply: {
            reviewBatchId: "rb_01",
            reviewUrl: "https://app.peal.social/review/tok_synthetic_01",
          },
          stream: "review:ws_northstar:rb_01",
          version: 1,
          sig: null,
          commits: [{ stream: "review:ws_northstar:rb_01", version: 1 }],
        });

      nock(API_BASE_URL)
        .get("/v1/WorkspaceReviews/ws_northstar")
        .query({ stream: "review:ws_northstar:rb_01", version: "1" })
        .reply(200, {
          batches: {
            rb_01: {
              title: "January Campaign",
              expiresAt: new Date(beforeMs + 29 * 86_400_000).toISOString(),
              postCount: 2,
              decidedCount: 0,
              status: "open",
            },
          },
        });

      const batch = await appTester(
        App.creates.create_review_batch.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: {
            title: "January Campaign",
            post_ids: ["post_1", "post_2"],
            expires_in_days: "30",
          },
        }
      );

      expect(sentExpiresAt).toBeDefined();
      const deltaMs = Date.parse(sentExpiresAt!) - beforeMs;
      // Must be strictly capped below 30d by at least ~300s clock-skew margin
      expect(deltaMs).toBeLessThanOrEqual(30 * 86_400_000 - 295_000);
      expect(deltaMs).toBeGreaterThan(29 * 86_400_000);

      expect(batch).toMatchObject({
        id: "rb_01",
        review_batch_id: "rb_01",
        title: "January Campaign",
        status: "open",
        post_count: 2,
        decided_count: 0,
        review_url: "https://app.peal.social/review/tok_synthetic_01",
      });

      // Static sample must omit optional review_url (T004 compliance)
      expect("review_url" in (App.creates.create_review_batch.operation.sample ?? {})).toBe(
        false
      );
    });
  });

  describe("create_profile", () => {
    it("URL-encodes external_key and enforces metadata bounds", async () => {
      nock(API_BASE_URL)
        .put("/v1/profiles/by-external/cust%2Facme%2B1%3Fx", {
          displayName: "Acme Europe",
          timeZone: "Europe/Paris",
          metadata: { plan: "agency" },
        })
        .reply(200, {
          created: true,
          data: {
            id: "prof_acme_eu",
            organizationId: "ws_northstar",
            externalId: "cust/acme+1?x",
            displayName: "Acme Europe",
            timeZone: "Europe/Paris",
            metadata: { plan: "agency" },
            createdAt: "2026-12-26T10:00:00Z",
            updatedAt: "2026-12-26T10:00:00Z",
          },
        });

      const profile = await appTester(App.creates.create_profile.operation.perform, {
        authData: AUTH_DATA,
        inputData: {
          external_key: "cust/acme+1?x",
          display_name: "Acme Europe",
          time_zone: "Europe/Paris",
          metadata: { plan: "agency", empty: "   " },
        },
      });

      expect(profile).toMatchObject({
        id: "prof_acme_eu",
        profile_id: "prof_acme_eu",
        external_id: "cust/acme+1?x",
        display_name: "Acme Europe",
        time_zone: "Europe/Paris",
      });

      // Exceeds 50 keys
      const tooMany: Record<string, string> = {};
      for (let i = 0; i < 51; i += 1) {
        tooMany[`key_${String(i)}`] = "val";
      }
      await expect(
        appTester(App.creates.create_profile.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            external_key: "cust_over",
            display_name: "Overflow",
            metadata: tooMany,
          },
        })
      ).rejects.toThrow("at most 50");

      // Key > 64 chars
      await expect(
        appTester(App.creates.create_profile.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            external_key: "cust_long_key",
            display_name: "Long Key",
            metadata: { ["k".repeat(65)]: "val" },
          },
        })
      ).rejects.toThrow("64 characters");

      // Value > 512 chars
      await expect(
        appTester(App.creates.create_profile.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            external_key: "cust_long_val",
            display_name: "Long Val",
            metadata: { note: "v".repeat(513) },
          },
        })
      ).rejects.toThrow("512 characters");

      // Invalid IANA time_zone
      await expect(
        appTester(App.creates.create_profile.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            external_key: "cust_bad_tz",
            display_name: "Bad TZ",
            time_zone: "+01:00",
          },
        })
      ).rejects.toThrow("IANA time zone");
    });
  });

  describe("create_connect_session", () => {
    it("creates an OAuth connect session with Idempotency-Key and validates HTTPS redirect_url", async () => {
      const scope = nock(API_BASE_URL)
        .post("/v1/connect-sessions", {
          profileId: "prof_acme_01",
          platform: "instagram",
          redirectUrl: "https://app.example.com/connected",
          ttlSeconds: 1800,
        })
        .matchHeader("idempotency-key", /^idem_connect_/u)
        .reply(200, {
          data: {
            id: "cs_01",
            profileId: "prof_acme_01",
            platform: "instagram",
            status: "pending",
            connectUrl: "https://app.peal.social/connect/cs_01",
            redirectUrl: "https://app.example.com/connected",
            expiresAt: "2026-12-26T12:30:00Z",
            createdAt: "2026-12-26T12:00:00Z",
            updatedAt: "2026-12-26T12:00:00Z",
            credentialsMode: "managed_oauth",
            headless: false,
            scopes: [],
            candidates: [],
            selectedAccountIds: [],
          },
        });

      const session = await appTester(
        App.creates.create_connect_session.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: {
            profile_id: "prof_acme_01",
            platform: "instagram",
            redirect_url: "https://app.example.com/connected",
            ttl_seconds: "1800",
          },
        }
      );

      expect(scope.isDone()).toBe(true);
      expect(session).toStrictEqual({
        id: "cs_01",
        session_id: "cs_01",
        profile_id: "prof_acme_01",
        platform: "instagram",
        status: "pending",
        connect_url: "https://app.peal.social/connect/cs_01",
        redirect_url: "https://app.example.com/connected",
        expires_at: "2026-12-26T12:30:00.000Z",
        created_at: "2026-12-26T12:00:00.000Z",
        app_url: "https://app.peal.social/northstar/settings/connections",
      });

      await expect(
        appTester(App.creates.create_connect_session.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            profile_id: "prof_acme_01",
            platform: "instagram",
            redirect_url: "http://insecure.example.com/cb",
          },
        })
      ).rejects.toThrow("https://");
    });
  });

  describe("propose_ad_change", () => {
    it("falls back to ceiling.currency, defaults empty current_value to '', and returns canonical MappedAdProposal", async () => {
      let sentBody: Record<string, unknown> | undefined;

      nock(API_BASE_URL)
        .get("/v1/WorkspaceAds/ws_northstar")
        .reply(200, {
          accounts: {
            ad_eu_meta: {
              displayName: "EU Meta Account",
              network: "meta",
              status: "connectedReadOnly",
              ceiling: {
                currency: "EUR",
                dailyBudgetCapCents: 20000,
                monthlySpendCeilingCents: 200000,
              },
            },
          },
          proposals: {},
        });

      const sheetScope = nock(API_BASE_URL)
        .post("/v1/ads/change-sheets", (body) => {
          sentBody = body as Record<string, unknown>;
          return true;
        })
        .matchHeader("idempotency-key", /^idem_ad_prop_/u)
        .reply(200, {
          data: {
            id: "prop_eu_01",
            adAccountId: "ad_eu_meta",
            network: "meta",
            currency: "EUR",
            kind: "updateBudget",
            targetRef: "camp_winter_01",
            field: "daily_budget",
            currentValue: "",
            proposedValue: "7500",
            rationale: "Scale top-performing ad set.",
            status: "pendingApproval",
            approvedBy: null,
            currentDailyBudgetMinorUnits: 5000,
            proposedDailyBudgetMinorUnits: 7500,
            budgetDeltaPct: 50,
            learningPhaseWarning: true,
            createdAt: "2026-12-26T12:00:00Z",
            proposedBy: "usr_01",
            proposedByKind: "agent",
            proposedByCredentialId: "oauth_01",
          },
        });

      const proposal = await appTester(
        App.creates.propose_ad_change.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: {
            ad_account_id: "ad_eu_meta",
            kind: "updateBudget",
            target_ref: "camp_winter_01",
            field: "daily_budget",
            current_value: "",
            proposed_value: "7500",
            rationale: "Scale top-performing ad set.",
            current_daily_budget_minor_units: "5000",
            proposed_daily_budget_minor_units: "7500",
          },
        }
      );

      expect(sheetScope.isDone()).toBe(true);
      expect(sentBody).toStrictEqual({
        adAccountId: "ad_eu_meta",
        network: "meta",
        currency: "EUR",
        kind: "updateBudget",
        targetRef: "camp_winter_01",
        field: "daily_budget",
        currentValue: "",
        proposedValue: "7500",
        rationale: "Scale top-performing ad set.",
        currentDailyBudgetMinorUnits: 5000,
        proposedDailyBudgetMinorUnits: 7500,
      });

      expect(proposal).toMatchObject({
        id: "prop_eu_01",
        proposal_id: "prop_eu_01",
        ad_account_id: "ad_eu_meta",
        ad_account_name: "EU Meta Account",
        network: "meta",
        network_label: "Meta Ads",
        currency: "EUR",
        kind: "updateBudget",
        kind_label: "Update Budget",
        current_value: "",
        proposed_value: "7500",
        status: "pendingApproval",
        status_label: "Pending Approval",
        estimated_daily_spend_delta_minor_units: 2500,
        current_daily_budget_minor_units: 5000,
        proposed_daily_budget_minor_units: 7500,
        app_url: "https://app.peal.social/northstar/ads",
      });
    });

    it("requires positive proposed_daily_budget_minor_units for updateBudget, resumeCampaign, and boostOrganicPost and computes delta when server returns null currentDailyBudgetMinorUnits", async () => {
      for (const kind of ["updateBudget", "resumeCampaign", "boostOrganicPost"] as const) {
        await expect(
          appTester(App.creates.propose_ad_change.operation.perform, {
            authData: AUTH_DATA,
            inputData: {
              ad_account_id: "ad_eu_meta",
              kind,
              target_ref: "camp_winter_01",
              field: "daily_budget",
              proposed_value: "7500",
              rationale: "Scale budget",
            },
          })
        ).rejects.toThrow("must be a positive integer");

        await expect(
          appTester(App.creates.propose_ad_change.operation.perform, {
            authData: AUTH_DATA,
            inputData: {
              ad_account_id: "ad_eu_meta",
              kind,
              target_ref: "camp_winter_01",
              field: "daily_budget",
              proposed_value: "0",
              rationale: "Zero budget",
              proposed_daily_budget_minor_units: "0",
            },
          })
        ).rejects.toThrow("must be a positive integer");
      }

      nock(API_BASE_URL)
        .get("/v1/WorkspaceAds/ws_northstar")
        .reply(200, {
          accounts: {
            ad_eu_meta: {
              displayName: "EU Meta Account",
              network: "meta",
              currency: "EUR",
              status: "connectedReadOnly",
            },
          },
          proposals: {},
        });

      nock(API_BASE_URL)
        .post("/v1/ads/change-sheets")
        .reply(200, {
          data: {
            id: "prop_null_curr",
            adAccountId: "ad_eu_meta",
            network: "meta",
            currency: "EUR",
            kind: "updateBudget",
            targetRef: "camp_winter_01",
            field: "daily_budget",
            currentValue: "5000",
            proposedValue: "7500",
            rationale: "Scale budget",
            status: "pendingApproval",
            approvedBy: null,
            currentDailyBudgetMinorUnits: null,
            proposedDailyBudgetMinorUnits: 7500,
          },
        });

      const res = await appTester(
        App.creates.propose_ad_change.operation.perform,
        {
          authData: AUTH_DATA,
          inputData: {
            ad_account_id: "ad_eu_meta",
            kind: "updateBudget",
            target_ref: "camp_winter_01",
            field: "daily_budget",
            current_value: "5000",
            proposed_value: "7500",
            rationale: "Scale budget",
            current_daily_budget_minor_units: "5000",
            proposed_daily_budget_minor_units: "7500",
          },
        }
      );

      expect(res.estimated_daily_spend_delta_minor_units).toBe(2500);
    });

    it("rejects disconnected or missing ad accounts cleanly", async () => {
      nock(API_BASE_URL)
        .get("/v1/WorkspaceAds/ws_northstar")
        .reply(200, {
          accounts: {
            ad_disc: {
              displayName: "Old Google Ads",
              network: "google",
              currency: "USD",
              status: "disconnected",
            },
          },
          proposals: {},
        });

      await expect(
        appTester(App.creates.propose_ad_change.operation.perform, {
          authData: AUTH_DATA,
          inputData: {
            ad_account_id: "ad_disc",
            kind: "pauseCampaign",
            target_ref: "camp_1",
            field: "status",
            proposed_value: "PAUSED",
            rationale: "CPA too high.",
          },
        })
      ).rejects.toThrow("disconnected");
    });
  });

  describe("Zapier create metadata & sample compliance invariants", () => {
    it("registers all 10 creates with clean descriptions, non-null samples, and outputFields parity", () => {
      const creates = Object.values(App.creates);
      expect(creates).toHaveLength(10);

      for (const action of creates) {
        expect(action.display.description.endsWith(".")).toBe(true);
        expect(action.display.description.toLowerCase()).not.toContain("peal");
        expect(action.display.description.toLowerCase()).not.toContain("sync");

        const sample = action.operation.sample ?? {};
        const outputKeys = new Set(
          (action.operation.outputFields ?? [])
            .filter((f): f is { key: string } => typeof f === "object" && "key" in f)
            .map((f) => f.key)
        );
        for (const [key, val] of Object.entries(sample)) {
          expect(val).not.toBeNull();
          expect(val).not.toBeUndefined();
          expect(outputKeys.has(key)).toBe(true);
        }
      }

      // Threads locationId must never be exposed on create_post
      const createPostKeys = App.creates.create_post.operation.inputFields
        .filter((f): f is { key: string } => typeof f === "object" && "key" in f)
        .map((f) => f.key);
      expect(createPostKeys.some((k) => k.includes("location"))).toBe(false);
    });
  });
});
