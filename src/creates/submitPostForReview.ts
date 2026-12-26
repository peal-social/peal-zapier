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

  const receipt = await sendDomainCommand(
    z,
    "SubmitPostForReview",
    {
      workspaceId: ctx.workspaceId,
      postId,
    },
    { consistency: "strong" }
  );

  const postsView = await readDomainView<WorkspacePostsView>(
    z,
    "WorkspacePosts",
    ctx.workspaceId,
    {
      stream: receipt.stream,
      version: receipt.version,
      sig: receipt.sig,
    }
  );

  const summary = postsView?.posts?.[postId];
  if (summary) {
    return mapPostSummary(postId, summary, ctx.workspaceSlug);
  }

  return mapPostSummary(
    postId,
    {
      status: "inReview",
      previewText: "",
      partCount: 1,
      targetCount: 0,
      revision: 0,
    },
    ctx.workspaceSlug
  );
}) satisfies CreatePerform<typeof inputFields>;

export default defineCreate({
  key: "submit_post_for_review",
  noun: "Post",
  display: {
    label: "Submit Post for Review",
    description:
      "Submits an existing draft post for team review and approval.",
  },
  operation: {
    inputFields,
    perform,
    sample: POST_SAMPLE,
    outputFields: POST_OUTPUT_FIELDS,
  },
});
