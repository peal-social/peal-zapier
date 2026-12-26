import {
  defineInputFields,
  defineTrigger,
  type PollingTriggerPerform,
} from "zapier-platform-core";

import { POST_STATUS_LABELS } from "../../lib/constants.js";
import type { WorkspacePostsView } from "../../lib/mappers.js";
import { parseOptionalString } from "../../lib/parsers.js";
import { readDomainView } from "../../lib/pealClient.js";
import { resolveWorkspaceContext } from "../../lib/workspace.js";

const inputFields = defineInputFields([]);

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

  const input = bundle.inputData as Record<string, unknown>;
  const statusFilter = parseOptionalString(input.status);

  return Object.entries(view.posts)
    .reverse()
    .filter(([, post]) => {
      if (statusFilter && post.status !== statusFilter) return false;
      return true;
    })
    .slice(0, 100)
    .map(([postId, post]) => {
      const snippet = (post.title?.trim() || post.previewText.trim() || postId).slice(
        0,
        72
      );
      const statusLabel = POST_STATUS_LABELS[post.status] ?? post.status;
      return {
        id: postId,
        label: `${snippet} [${statusLabel}]`,
        title: post.title ?? "",
        preview_text: post.previewText,
        status: post.status,
        revision: post.revision ?? 0,
      };
    });
}) satisfies PollingTriggerPerform<typeof inputFields>;

export default defineTrigger({
  key: "list_posts",
  noun: "Post",
  display: {
    label: "List Posts",
    description: "Triggers when listing workspace posts for dynamic dropdowns.",
    hidden: true,
  },
  operation: {
    type: "polling",
    inputFields,
    perform,
    sample: {
      id: "post_winter_launch",
      label: "Winter Launch Announcement [Draft]",
      title: "Winter Launch Announcement",
      preview_text: "Our winter collection goes live next Tuesday.",
      status: "draft",
      revision: 0,
    },
  },
});
