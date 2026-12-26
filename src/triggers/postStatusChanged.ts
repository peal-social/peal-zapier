import {
  defineInputFields,
  defineTrigger,
  type PollingTriggerPerform,
} from "zapier-platform-core";

import {
  MAX_SAMPLE_ITEMS,
  MAX_STATUS_POLL_ITEMS,
  POST_STATUS_LABELS,
  SOCIAL_PLATFORM_LABELS,
} from "../lib/constants.js";
import {
  mapPostSummary,
  normalizeIsoDateTime,
  type WorkspacePostsView,
} from "../lib/mappers.js";
import { parseOptionalString } from "../lib/parsers.js";
import { readDomainView } from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";
import { POST_OUTPUT_FIELDS } from "./newPost.js";

const WATCHED_POST_STATUS_CHOICES: Record<string, string> = {
  published: POST_STATUS_LABELS.published,
  failed: POST_STATUS_LABELS.failed,
  partialFailure: POST_STATUS_LABELS.partialFailure,
  scheduled: POST_STATUS_LABELS.scheduled,
  inReview: POST_STATUS_LABELS.inReview,
  approved: POST_STATUS_LABELS.approved,
  unconfirmed: POST_STATUS_LABELS.unconfirmed,
  cancelled: POST_STATUS_LABELS.cancelled,
};

function parseTimestampMs(value: string | null | undefined): number | null {
  const iso = normalizeIsoDateTime(value);
  return iso ? Date.parse(iso) : null;
}

const inputFields = defineInputFields([
  {
    key: "status",
    label: "Target Status",
    type: "string",
    required: true,
    default: "published",
    choices: WATCHED_POST_STATUS_CHOICES,
    helpText: "Publishing state that triggers this workflow when reached by a post.",
  },
  {
    key: "platform",
    label: "Platform",
    type: "string",
    required: false,
    choices: { ...SOCIAL_PLATFORM_LABELS },
    helpText: "Limit results to posts targeting a specific social network.",
  },
]);

const perform = (async (z, bundle) => {
  const ctx = await resolveWorkspaceContext(z, bundle);
  const view = await readDomainView<WorkspacePostsView>(
    z,
    "WorkspacePosts",
    ctx.workspaceId
  );

  if (!view?.posts) {
    return [];
  }

  const statusFilter = parseOptionalString(bundle.inputData.status) ?? "published";
  const platformFilter = parseOptionalString(bundle.inputData.platform);
  const limit = bundle.meta?.isLoadingSample
    ? MAX_SAMPLE_ITEMS
    : MAX_STATUS_POLL_ITEMS;

  // Filter first, then reverse insertion order so ties and missing timestamps fall back cleanly.
  const matched = Object.entries(view.posts)
    .filter(([, post]) => {
      if (post.status !== statusFilter) {
        return false;
      }
      if (platformFilter) {
        const targets = post.targets ?? [];
        if (!targets.some((target) => target.platform === platformFilter)) {
          return false;
        }
      }
      return true;
    })
    .reverse();

  const compareTimestampDesc = (
    tsA: number | null,
    tsB: number | null
  ): number => {
    if (tsA !== null && tsB !== null && tsA !== tsB) {
      return tsB - tsA;
    }
    if (tsA !== null && tsB === null) {
      return -1;
    }
    if (tsA === null && tsB !== null) {
      return 1;
    }
    return 0;
  };

  const compareRevisionDesc = (
    revA: number | undefined,
    revB: number | undefined
  ): number => (revB ?? 0) - (revA ?? 0);

  const ordered = [...matched].sort(([, a], [, b]) => {
    if (statusFilter === "published" || statusFilter === "partialFailure") {
      const byPublishedAt = compareTimestampDesc(
        parseTimestampMs(a.publishedAt),
        parseTimestampMs(b.publishedAt)
      );
      if (byPublishedAt !== 0) {
        return byPublishedAt;
      }
      return compareRevisionDesc(a.revision, b.revision);
    }
    if (statusFilter === "scheduled") {
      const byScheduledAt = compareTimestampDesc(
        parseTimestampMs(a.scheduledAt),
        parseTimestampMs(b.scheduledAt)
      );
      if (byScheduledAt !== 0) {
        return byScheduledAt;
      }
      return compareRevisionDesc(a.revision, b.revision);
    }
    return compareRevisionDesc(a.revision, b.revision);
  });

  return ordered
    .slice(0, limit)
    .map(([postId, post]) =>
      mapPostSummary(
        postId,
        post,
        ctx.workspaceSlug,
        `${postId}:${post.status}:${String(post.revision ?? 0)}`
      )
    );
}) satisfies PollingTriggerPerform<typeof inputFields>;

export default defineTrigger({
  key: "post_status_changed",
  noun: "Post",
  display: {
    label: "Post Status Changed",
    description: "Triggers when a post reaches a selected publishing status.",
  },
  operation: {
    type: "polling",
    inputFields,
    perform,
    sample: {
      id: "post_winter_launch:published:2",
      post_id: "post_winter_launch",
      status: "published",
      status_label: "Published",
      title: "Winter Launch Announcement",
      preview_text: "Our winter collection is now live across social channels.",
      part_count: 1,
      target_count: 1,
      platforms: ["linkedin"],
      target_account_ids: ["sa_northstar_li"],
      revision: 2,
      app_url: "https://app.peal.social/northstar/publish/post_winter_launch",
    },
    outputFields: POST_OUTPUT_FIELDS,
  },
});
