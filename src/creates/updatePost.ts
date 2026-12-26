import {
  defineCreate,
  defineInputFields,
  type CreatePerform,
} from "zapier-platform-core";

import {
  mapPostSummary,
  type MappedPost,
  type PealPostTargetSummary,
  type WorkspaceConnectionsView,
  type WorkspacePostsView,
} from "../lib/mappers.js";
import { POST_OUTPUT_FIELDS, POST_SAMPLE } from "../lib/outputSchemas.js";
import { parseOptionalString, parseStringList } from "../lib/parsers.js";
import {
  generateOpaqueId,
  readDomainView,
  sendDomainCommand,
} from "../lib/pealClient.js";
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
  {
    key: "social_account_ids",
    label: "Social Accounts",
    type: "string",
    list: true,
    dynamic: "list_social_accounts.id.label",
    required: false,
    helpText: "Leave blank to keep the post's existing target accounts.",
  },
  {
    key: "text",
    label: "Post Text",
    type: "text",
    required: false,
    helpText:
      "Leave blank to keep existing post text. Optional when the post has attached or preserved media.",
  },
  {
    key: "title",
    label: "Internal Title",
    type: "string",
    required: false,
    helpText: "Leave blank to keep the existing internal title (up to 200 characters).",
  },
  {
    key: "follow_up_texts",
    label: "Follow-Up Thread Parts",
    type: "text",
    list: true,
    required: false,
    helpText:
      "Leave blank to keep existing follow-up thread parts, or provide replacement follow-up parts (up to 24).",
  },
  {
    key: "media_ids",
    label: "Media IDs",
    type: "string",
    list: true,
    required: false,
    helpText: "Media IDs for the first part. Leave blank to keep existing attached media.",
  },
  {
    key: "first_comment",
    label: "First Comment",
    type: "text",
    required: false,
    helpText: "Optional first comment applied to targets. Leave blank to keep existing first comments.",
  },
]);

const perform = (async (z, bundle): Promise<MappedPost> => {
  const onValidationError: (message: string) => never = (message) => {
    throw new z.errors.Error(message, "VALIDATION_ERROR", 400);
  };

  const ctx = await resolveWorkspaceContext(z, bundle);
  const input = bundle.inputData as Record<string, unknown>;

  const postId = parseOptionalString(input.post_id);
  if (!postId) {
    onValidationError("Post is required.");
  }

  const text = parseOptionalString(input.text);

  // OMIT title when empty/whitespace so cleanInputData: false never wipes existing title
  const title = parseOptionalString(input.title);
  if (title && title.length > 200) {
    onValidationError("Internal Title must be 200 characters or fewer.");
  }

  const followUpTexts = parseStringList(input.follow_up_texts);
  if (followUpTexts.length > 24) {
    onValidationError("Posts support at most 24 follow-up thread parts.");
  }

  const [postsView, connectionsView] = await Promise.all([
    readDomainView<WorkspacePostsView>(z, "WorkspacePosts", ctx.workspaceId),
    readDomainView<WorkspaceConnectionsView>(
      z,
      "WorkspaceConnections",
      ctx.workspaceId
    ),
  ]);

  const existingPost = postsView?.posts?.[postId];
  if (!existingPost) {
    throw new z.errors.Error(
      `Post "${postId}" was not found in your workspace.`,
      "POST_NOT_FOUND",
      404
    );
  }

  const connections = connectionsView?.connections ?? {};
  const existingTargets = existingPost.targets ?? [];
  const existingTargetByAccount = new Map<string, PealPostTargetSummary>(
    existingTargets.map((target) => [target.socialAccountId, target])
  );

  const requestedAccountIds = Array.from(
    new Set(parseStringList(input.social_account_ids))
  );
  const targetAccountIds =
    requestedAccountIds.length > 0
      ? requestedAccountIds
      : Array.from(new Set(existingTargets.map((target) => target.socialAccountId)));

  if (targetAccountIds.length === 0) {
    onValidationError("Select at least one connected social account to target.");
  }
  if (targetAccountIds.length > 100) {
    onValidationError("A post can target at most 100 social accounts.");
  }

  const firstComment = parseOptionalString(input.first_comment);
  const targets = targetAccountIds.map((socialAccountId) => {
    const existingTarget = existingTargetByAccount.get(socialAccountId);
    const conn = connections[socialAccountId];

    if (!conn && !existingTarget) {
      throw new z.errors.Error(
        `Social account "${socialAccountId}" was not found in your workspace.`,
        "SOCIAL_ACCOUNT_NOT_FOUND",
        404
      );
    }
    if (conn?.status === "disconnected") {
      throw new z.errors.Error(
        `Social account "${conn.displayName}" is disconnected. Reconnect it before updating this post.`,
        "SOCIAL_ACCOUNT_DISCONNECTED",
        400
      );
    }

    const platform = conn?.platform ?? existingTarget!.platform;
    const resolvedFirstComment = firstComment ?? existingTarget?.firstComment;

    return {
      targetId: existingTarget?.targetId ?? generateOpaqueId("tgt"),
      socialAccountId,
      platform,
      ...(existingTarget?.options ? { options: existingTarget.options } : {}),
      ...(resolvedFirstComment ? { firstComment: resolvedFirstComment } : {}),
      ...(existingTarget?.overrideParts
        ? { overrideParts: existingTarget.overrideParts }
        : {}),
    };
  });

  const requestedMediaIds = Array.from(new Set(parseStringList(input.media_ids)));
  const existingFirstPart = existingPost.parts?.[0];
  const firstPartMediaIds =
    requestedMediaIds.length > 0
      ? requestedMediaIds
      : existingFirstPart?.mediaIds
        ? [...existingFirstPart.mediaIds]
        : [];

  const resolvedText = text ?? existingFirstPart?.text ?? "";
  if (resolvedText.length === 0 && firstPartMediaIds.length === 0) {
    onValidationError(
      "Provide Post Text or attach/keep at least one media item."
    );
  }

  const firstPartAltText =
    requestedMediaIds.length === 0 && existingFirstPart?.altTextByMediaId
      ? existingFirstPart.altTextByMediaId
      : undefined;

  const preservedFollowUpParts = (existingPost.parts?.slice(1) ?? []).map(
    (part) => ({
      text: part.text,
      mediaIds: [...part.mediaIds],
      ...(part.altTextByMediaId
        ? { altTextByMediaId: part.altTextByMediaId }
        : {}),
    })
  );

  const followUpParts =
    followUpTexts.length > 0
      ? followUpTexts.map((partText) => ({
          text: partText,
          mediaIds: [] as string[],
        }))
      : preservedFollowUpParts;

  const parts = [
    {
      text: resolvedText,
      mediaIds: firstPartMediaIds,
      ...(firstPartAltText ? { altTextByMediaId: firstPartAltText } : {}),
    },
    ...followUpParts,
  ];

  const receipt = await sendDomainCommand<
    Record<string, unknown>,
    { readonly revision: number }
  >(
    z,
    "UpdatePost",
    {
      workspaceId: ctx.workspaceId,
      postId,
      ...(title !== undefined ? { title } : {}),
      parts,
      targets,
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

  const updatedSummary = updatedView?.posts?.[postId];
  if (updatedSummary) {
    return mapPostSummary(postId, updatedSummary, ctx.workspaceSlug);
  }

  return mapPostSummary(
    postId,
    {
      status: existingPost.status === "inReview" ? "inReview" : "draft",
      previewText: resolvedText,
      partCount: parts.length,
      targetCount: targets.length,
      targets,
      revision: receipt.reply?.revision ?? (existingPost.revision ?? 0) + 1,
      title: title ?? existingPost.title,
    },
    ctx.workspaceSlug
  );
}) satisfies CreatePerform<typeof inputFields>;

export default defineCreate({
  key: "update_post",
  noun: "Post",
  display: {
    label: "Update Post",
    description:
      "Updates an existing editable post (draft, in-review, approved, scheduled, or failed).",
  },
  operation: {
    inputFields,
    perform,
    sample: POST_SAMPLE,
    outputFields: POST_OUTPUT_FIELDS,
  },
});
