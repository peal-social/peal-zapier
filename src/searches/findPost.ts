import {
  defineInputFields,
  defineSearch,
  type SearchPerform,
} from "zapier-platform-core";

import {
  POST_STATUS_LABELS,
  SOCIAL_PLATFORM_LABELS,
} from "../lib/constants.js";
import {
  mapPostSummary,
  type MappedPost,
  type WorkspacePostsView,
} from "../lib/mappers.js";
import { parseOptionalString } from "../lib/parsers.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";
import { readDomainViewOrNullOn404 } from "./helpers.js";

const inputFields = defineInputFields([
  {
    key: "query",
    label: "Search Query",
    type: "string",
    required: false,
    helpText: "Search by post title, post text, or post identifier.",
  },
  {
    key: "status",
    label: "Publishing Status",
    type: "string",
    required: false,
    choices: { ...POST_STATUS_LABELS },
    helpText: "Filter results to posts with a specific publishing status.",
  },
  {
    key: "platform",
    label: "Platform",
    type: "string",
    required: false,
    choices: { ...SOCIAL_PLATFORM_LABELS },
    helpText: "Filter results to posts targeting a specific social platform.",
  },
]);

const perform = (async (z, bundle): Promise<MappedPost[]> => {
  const query = parseOptionalString(bundle.inputData.query);
  const status = parseOptionalString(bundle.inputData.status);
  const platform = parseOptionalString(bundle.inputData.platform);

  // Blank-query guard (M3): never return an arbitrary post when all filters are empty.
  if (!query && !status && !platform) {
    return [];
  }

  const ctx = await resolveWorkspaceContext(z, bundle);
  const view = await readDomainViewOrNullOn404<WorkspacePostsView>(
    z,
    "WorkspacePosts",
    ctx.workspaceId
  );

  if (!view?.posts) {
    return [];
  }

  const normalizedQuery = query?.toLowerCase();
  const ranked: Array<{
    readonly rank: number;
    readonly index: number;
    readonly postId: string;
    readonly post: WorkspacePostsView["posts"][string];
  }> = [];

  // Reverse insertion order so newest posts come first on ties.
  const entries = Object.entries(view.posts).reverse();
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (!entry) {
      continue;
    }
    const [postId, post] = entry;

    if (status && post.status !== status) {
      continue;
    }

    if (platform) {
      const targets = post.targets ?? [];
      if (!targets.some((target) => target.platform === platform)) {
        continue;
      }
    }

    let rank = 0;
    if (normalizedQuery) {
      const idLower = postId.toLowerCase();
      const titleLower = (post.title ?? "").trim().toLowerCase();
      const previewLower = post.previewText.toLowerCase();
      const partsMatch = (post.parts ?? []).some((part) =>
        part.text.toLowerCase().includes(normalizedQuery)
      );

      if (idLower === normalizedQuery || titleLower === normalizedQuery) {
        rank = 0;
      } else if (
        titleLower.includes(normalizedQuery) ||
        previewLower.includes(normalizedQuery) ||
        partsMatch ||
        idLower.includes(normalizedQuery)
      ) {
        rank = 1;
      } else {
        continue;
      }
    }

    ranked.push({ rank, index, postId, post });
  }

  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);

  return ranked.map(({ postId, post }) =>
    mapPostSummary(postId, post, ctx.workspaceSlug)
  );
}) satisfies SearchPerform<typeof inputFields>;

export default defineSearch({
  key: "find_post",
  noun: "Post",
  display: {
    label: "Find Post",
    description: "Finds a post by title, text, publishing status, or platform.",
  },
  operation: {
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
      revision: 0,
      app_url: "https://app.peal.social/northstar/publish/post_winter_launch",
    },
    outputFields: [
      { key: "id", label: "ID", type: "string", required: true },
      { key: "post_id", label: "Post ID", type: "string", required: true },
      { key: "status", label: "Status", type: "string", required: true },
      {
        key: "status_label",
        label: "Status Label",
        type: "string",
        required: true,
      },
      { key: "title", label: "Title", type: "string", required: true },
      {
        key: "preview_text",
        label: "Preview Text",
        type: "string",
        required: true,
      },
      {
        key: "part_count",
        label: "Part Count",
        type: "integer",
        required: true,
      },
      {
        key: "target_count",
        label: "Target Count",
        type: "integer",
        required: true,
      },
      {
        key: "platforms",
        label: "Platforms",
        type: "string",
        list: true,
        required: true,
      },
      {
        key: "target_account_ids",
        label: "Target Account IDs",
        type: "string",
        list: true,
        required: true,
      },
      { key: "revision", label: "Revision", type: "integer", required: true },
      { key: "app_url", label: "App URL", type: "string", required: true },
      {
        key: "scheduled_at",
        label: "Scheduled At",
        type: "datetime",
        required: false,
      },
      {
        key: "published_at",
        label: "Published At",
        type: "datetime",
        required: false,
      },
      {
        key: "time_zone",
        label: "Time Zone",
        type: "string",
        required: false,
      },
    ],
  },
});
