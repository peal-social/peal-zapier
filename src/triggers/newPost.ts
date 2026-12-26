import {
  defineInputFields,
  defineTrigger,
  type PlainOutputField,
  type PollingTriggerPerform,
} from "zapier-platform-core";

import {
  MAX_POLL_ITEMS,
  MAX_SAMPLE_ITEMS,
  POST_STATUS_LABELS,
  SOCIAL_PLATFORM_LABELS,
} from "../lib/constants.js";
import { mapPostSummary, type WorkspacePostsView } from "../lib/mappers.js";
import { parseOptionalString } from "../lib/parsers.js";
import { readDomainView } from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";

export const POST_OUTPUT_FIELDS: PlainOutputField[] = [
  { key: "id", label: "ID", type: "string", required: true },
  { key: "post_id", label: "Post ID", type: "string", required: true },
  { key: "status", label: "Status", type: "string", required: true },
  { key: "status_label", label: "Status Label", type: "string", required: true },
  { key: "title", label: "Title", type: "string", required: true },
  { key: "preview_text", label: "Preview Text", type: "string", required: true },
  { key: "part_count", label: "Part Count", type: "integer", required: true },
  { key: "target_count", label: "Target Count", type: "integer", required: true },
  { key: "platforms", label: "Platforms", type: "string", list: true, required: true },
  {
    key: "target_account_ids",
    label: "Target Account IDs",
    type: "string",
    list: true,
    required: true,
  },
  { key: "revision", label: "Revision", type: "integer", required: true },
  { key: "app_url", label: "App URL", type: "string", required: true },
  { key: "scheduled_at", label: "Scheduled At", type: "datetime", required: false },
  { key: "published_at", label: "Published At", type: "datetime", required: false },
  { key: "time_zone", label: "Time Zone", type: "string", required: false },
];

const inputFields = defineInputFields([
  {
    key: "status",
    label: "Status",
    type: "string",
    required: false,
    choices: { ...POST_STATUS_LABELS },
    helpText: "Limit results to posts currently in a specific publishing state.",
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

  const statusFilter = parseOptionalString(bundle.inputData.status);
  const platformFilter = parseOptionalString(bundle.inputData.platform);

  // Filter first, then strictly reverse map insertion order so newly created drafts
  // (which have no scheduledAt/publishedAt) always surface ahead of older posts.
  const matched = Object.entries(view.posts)
    .filter(([, summary]) => {
      if (statusFilter && summary.status !== statusFilter) {
        return false;
      }
      if (platformFilter) {
        const targets = summary.targets ?? [];
        if (!targets.some((target) => target.platform === platformFilter)) {
          return false;
        }
      }
      return true;
    })
    .reverse();

  // Seed the full dedupe table when turning a Zap on (zero extra HTTP cost) so
  // older items cannot slide into the top-100 window and trigger spurious runs.
  const selected = bundle.meta?.isLoadingSample
    ? matched.slice(0, MAX_SAMPLE_ITEMS)
    : bundle.meta?.isPopulatingDedupe
      ? matched
      : matched.slice(0, MAX_POLL_ITEMS);

  return selected.map(([postId, summary]) =>
    mapPostSummary(postId, summary, ctx.workspaceSlug)
  );
}) satisfies PollingTriggerPerform<typeof inputFields>;

export default defineTrigger({
  key: "new_post",
  noun: "Post",
  display: {
    label: "New Post",
    description: "Triggers when a new post is created.",
  },
  operation: {
    type: "polling",
    inputFields,
    perform,
    sample: {
      id: "post_winter_launch",
      post_id: "post_winter_launch",
      status: "draft",
      status_label: "Draft",
      title: "Winter Launch Announcement",
      preview_text: "Our winter collection goes live next Tuesday.",
      part_count: 1,
      target_count: 1,
      platforms: ["linkedin"],
      target_account_ids: ["sa_northstar_li"],
      revision: 1,
      app_url: "https://app.peal.social/northstar/publish/post_winter_launch",
    },
    outputFields: POST_OUTPUT_FIELDS,
  },
});
