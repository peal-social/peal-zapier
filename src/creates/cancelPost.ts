import {
  defineCreate,
  defineInputFields,
  type CreatePerform,
} from "zapier-platform-core";

import {
  mapPostSummary,
  type MappedPost,
  type WorkspacePostsView,
} from "../lib/mappers.js";
import { POST_OUTPUT_FIELDS, POST_SAMPLE } from "../lib/outputSchemas.js";
import { parseOptionalString } from "../lib/parsers.js";
import { readDomainView, sendDomainCommand } from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";

const inputFields = defineInputFields([
  {
    key: "cancel_warning",
    type: "copy",
    helpText:
      "Cancellation is permanent and cannot be undone. Posts that have already been published cannot be cancelled.",
  },
  {
    key: "post_id",
    label: "Post",
    type: "string",
    dynamic: "list_posts.id.label",
    search: "find_post.post_id",
    required: true,
  },
]);

const perform = (async (z, bundle): Promise<MappedPost> => {
  const ctx = await resolveWorkspaceContext(z, bundle);
  const input = bundle.inputData as Record<string, unknown>;

  const postId = parseOptionalString(input.post_id);
  if (!postId) {
    throw new z.errors.Error("Post is required.", "VALIDATION_ERROR", 400);
  }

  const currentView = await readDomainView<WorkspacePostsView>(
    z,
    "WorkspacePosts",
    ctx.workspaceId
  );
  const existingPost = currentView?.posts?.[postId];
  if (existingPost?.status === "published") {
    throw new z.errors.HaltedError(
      "This post has already been published and cannot be cancelled."
    );
  }

  const receipt = await sendDomainCommand(
    z,
    "CancelPost",
    {
      workspaceId: ctx.workspaceId,
      postId,
    },
    { consistency: "strong" }
  );

  const updatedView = await readDomainView<WorkspacePostsView>(
    z,
    "WorkspacePosts",
    ctx.workspaceId,
    {
      stream: receipt.stream,
      version: receipt.version,
      sig: receipt.sig,
    }
  );

  const summary = updatedView?.posts?.[postId];
  if (summary) {
    return mapPostSummary(postId, summary, ctx.workspaceSlug);
  }

  return mapPostSummary(
    postId,
    {
      status: "cancelled",
      previewText: existingPost?.previewText ?? "",
      partCount: existingPost?.partCount ?? 1,
      targetCount: existingPost?.targetCount ?? 0,
      targets: existingPost?.targets,
      revision: existingPost?.revision ?? 0,
      title: existingPost?.title,
    },
    ctx.workspaceSlug
  );
}) satisfies CreatePerform<typeof inputFields>;

export default defineCreate({
  key: "cancel_post",
  noun: "Post",
  display: {
    label: "Cancel Post",
    description:
      "Cancels a draft or scheduled post before publishing starts.",
  },
  operation: {
    inputFields,
    perform,
    sample: POST_SAMPLE,
    outputFields: POST_OUTPUT_FIELDS,
  },
});
