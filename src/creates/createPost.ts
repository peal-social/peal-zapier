import {
  defineCreate,
  defineInputFields,
  type CreatePerform,
} from "zapier-platform-core";

import { MEDIA_TYPE_LABELS, type SocialPlatform } from "../lib/constants.js";
import {
  mapPostSummary,
  type MappedPost,
  type PealConnectionSummary,
  type WorkspaceConnectionsView,
  type WorkspacePostsView,
} from "../lib/mappers.js";
import { ingestMediaFromUrl, uploadFileToPeal } from "../lib/media.js";
import { POST_OUTPUT_FIELDS, POST_SAMPLE } from "../lib/outputSchemas.js";
import {
  parseIsoDateTime,
  parseOptionalString,
  parseStringList,
  resolveScheduleTimeZone,
} from "../lib/parsers.js";
import {
  generateOpaqueId,
  readDomainView,
  sendDomainCommand,
} from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";

const YOUTUBE_PRIVACY_CHOICES = {
  public: "Public",
  unlisted: "Unlisted",
  private: "Private",
} as const;

const TIKTOK_DELIVERY_MODE_CHOICES = {
  directPost: "Direct Post",
  draftInbox: "Draft Inbox",
} as const;

const TIKTOK_PRIVACY_CHOICES = {
  PUBLIC_TO_EVERYONE: "Public to Everyone",
  MUTUAL_FOLLOW_FRIENDS: "Mutual Followers (Friends)",
  FOLLOWER_OF_CREATOR: "Followers of Creator",
  SELF_ONLY: "Only Me (Private)",
} as const;

const INSTAGRAM_FORMAT_CHOICES = {
  feed: "Feed",
  story: "Story",
} as const;

const FACEBOOK_FORMAT_CHOICES = {
  feed: "Feed",
  story: "Story",
  reel: "Reel",
} as const;

const LINKEDIN_VISIBILITY_CHOICES = {
  public: "Public",
  connections: "Connections Only",
  loggedIn: "Logged-In Members",
} as const;

const X_REPLY_SETTINGS_CHOICES = {
  following: "Accounts You Follow",
  mentionedUsers: "Mentioned Users Only",
  subscribers: "Subscribers Only",
  verified: "Verified Accounts Only",
} as const;

const THREADS_REPLY_CONTROL_CHOICES = {
  everyone: "Everyone",
  accounts_you_follow: "Accounts You Follow",
  mentioned_only: "Mentioned Only",
  parent_post_author_only: "Author Only",
  followers_only: "Followers Only",
} as const;

const BLUESKY_REPLIES_CHOICES = {
  everyone: "Everyone",
  nobody: "Nobody",
} as const;

const PUBLISH_ACTION_CHOICES = {
  draft: "Save as Draft",
  submit_for_review: "Submit for Review",
  schedule: "Schedule Immediately",
} as const;

function assertValidChoice<T extends Record<string, string>>(
  value: string | undefined,
  choices: T,
  fieldLabel: string,
  onError: (message: string) => never
): (keyof T & string) | undefined {
  if (!value) {
    return undefined;
  }
  if (!Object.prototype.hasOwnProperty.call(choices, value)) {
    const allowed = Object.keys(choices).join(", ");
    onError(`${fieldLabel} must be one of: ${allowed}.`);
  }
  return value as keyof T & string;
}

function buildPlatformOptions(
  platform: SocialPlatform,
  input: Record<string, unknown>,
  onError: (message: string) => never
): Record<string, unknown> | undefined {
  switch (platform) {
    case "youtube": {
      const title = parseOptionalString(input.youtube_title);
      if (title && title.length > 100) {
        onError("YouTube Title must be 100 characters or fewer.");
      }
      const privacy = assertValidChoice(
        parseOptionalString(input.youtube_privacy),
        YOUTUBE_PRIVACY_CHOICES,
        "YouTube Privacy",
        onError
      );
      if (!title && !privacy) return undefined;
      return {
        platform: "youtube",
        ...(title ? { title } : {}),
        ...(privacy ? { privacy } : {}),
      };
    }
    case "tiktok": {
      const deliveryMode = assertValidChoice(
        parseOptionalString(input.tiktok_delivery_mode),
        TIKTOK_DELIVERY_MODE_CHOICES,
        "TikTok Delivery Mode",
        onError
      );
      const privacyLevel = assertValidChoice(
        parseOptionalString(input.tiktok_privacy_level),
        TIKTOK_PRIVACY_CHOICES,
        "TikTok Privacy Level",
        onError
      );
      if (!deliveryMode && !privacyLevel) return undefined;
      return {
        platform: "tiktok",
        ...(deliveryMode ? { deliveryMode } : {}),
        ...(privacyLevel ? { privacyLevel } : {}),
      };
    }
    case "instagram": {
      const format = assertValidChoice(
        parseOptionalString(input.instagram_format),
        INSTAGRAM_FORMAT_CHOICES,
        "Instagram Format",
        onError
      );
      if (!format) return undefined;
      return { platform: "instagram", format };
    }
    case "facebook": {
      const format = assertValidChoice(
        parseOptionalString(input.facebook_format),
        FACEBOOK_FORMAT_CHOICES,
        "Facebook Format",
        onError
      );
      if (!format) return undefined;
      return { platform: "facebook", format };
    }
    case "linkedin": {
      const visibility = assertValidChoice(
        parseOptionalString(input.linkedin_visibility),
        LINKEDIN_VISIBILITY_CHOICES,
        "LinkedIn Visibility",
        onError
      );
      if (!visibility) return undefined;
      return { platform: "linkedin", visibility };
    }
    case "x": {
      const replySettings = assertValidChoice(
        parseOptionalString(input.x_reply_settings),
        X_REPLY_SETTINGS_CHOICES,
        "X Reply Settings",
        onError
      );
      if (!replySettings) return undefined;
      return { platform: "x", replySettings };
    }
    case "threads": {
      // Never expose or send Threads `locationId` (triggers PostOptionNotSent)
      const replyControl = assertValidChoice(
        parseOptionalString(input.threads_reply_control),
        THREADS_REPLY_CONTROL_CHOICES,
        "Threads Reply Control",
        onError
      );
      if (!replyControl) return undefined;
      return { platform: "threads", replyControl };
    }
    case "bluesky": {
      const replies = assertValidChoice(
        parseOptionalString(input.bluesky_replies),
        BLUESKY_REPLIES_CHOICES,
        "Bluesky Replies",
        onError
      );
      if (!replies) return undefined;
      return { platform: "bluesky", replies };
    }
  }
}

const inputFields = defineInputFields([
  {
    key: "social_account_ids",
    label: "Social Accounts",
    type: "string",
    list: true,
    dynamic: "list_social_accounts.id.label",
    required: true,
    helpText: "Select one or more connected social accounts to publish to.",
  },
  {
    key: "text",
    label: "Post Text",
    type: "text",
    required: false,
    helpText:
      "Post caption or body text. Optional when attaching media (such as Instagram or Facebook Stories).",
  },
  {
    key: "title",
    label: "Internal Title",
    type: "string",
    required: false,
    helpText: "Optional internal label (up to 200 characters) visible in the workspace.",
  },
  {
    key: "follow_up_texts",
    label: "Follow-Up Thread Parts",
    type: "text",
    list: true,
    required: false,
    helpText: "Optional additional thread parts (up to 24 follow-up parts).",
  },
  {
    key: "media_ids",
    label: "Media IDs",
    type: "string",
    list: true,
    required: false,
    helpText: "Existing media IDs returned from an earlier Upload Media step.",
  },
  {
    key: "media_file",
    label: "Media File",
    type: "file",
    required: false,
    helpText: "Upload an image (up to 50 MiB), video, or PDF (up to 80 MiB) to attach.",
  },
  {
    key: "media_url",
    label: "Media URL",
    type: "string",
    required: false,
    helpText:
      "Public HTTPS URL of an image, video, or PDF (up to 100 MiB), for example `https://example.com/photo.jpg`. Set Media MIME Type if the URL has no file extension.",
  },
  {
    key: "media_mime_type",
    label: "Media MIME Type",
    type: "string",
    required: false,
    choices: MEDIA_TYPE_LABELS,
    helpText: "Optional MIME type hint when Media URL has no file extension.",
  },
  {
    key: "media_alt_text",
    label: "Media Alt Text",
    type: "string",
    required: false,
    helpText: "Optional accessibility alt text applied to attached media assets.",
  },
  {
    key: "first_comment",
    label: "First Comment",
    type: "text",
    required: false,
    helpText: "Optional comment posted automatically after publishing on supported platforms.",
  },
  {
    key: "publish_action",
    label: "Publish Action",
    type: "string",
    required: false,
    default: "draft",
    altersDynamicFields: true,
    choices: PUBLISH_ACTION_CHOICES,
  },
  {
    key: "youtube_title",
    label: "YouTube Title",
    type: "string",
    required: false,
    group: "platform_options",
  },
  {
    key: "youtube_privacy",
    label: "YouTube Privacy",
    type: "string",
    required: false,
    group: "platform_options",
    choices: YOUTUBE_PRIVACY_CHOICES,
  },
  {
    key: "tiktok_delivery_mode",
    label: "TikTok Delivery Mode",
    type: "string",
    required: false,
    group: "platform_options",
    choices: TIKTOK_DELIVERY_MODE_CHOICES,
    helpText:
      "Defaults to Direct Post. Choose Draft Inbox to send to your TikTok inbox without setting a privacy level.",
  },
  {
    key: "tiktok_privacy_level",
    label: "TikTok Privacy Level",
    type: "string",
    required: false,
    group: "platform_options",
    choices: TIKTOK_PRIVACY_CHOICES,
    helpText:
      "Required when scheduling a TikTok Direct Post (unless Delivery Mode is set to Draft Inbox).",
  },
  {
    key: "instagram_format",
    label: "Instagram Format",
    type: "string",
    required: false,
    group: "platform_options",
    choices: INSTAGRAM_FORMAT_CHOICES,
  },
  {
    key: "facebook_format",
    label: "Facebook Format",
    type: "string",
    required: false,
    group: "platform_options",
    choices: FACEBOOK_FORMAT_CHOICES,
  },
  {
    key: "linkedin_visibility",
    label: "LinkedIn Visibility",
    type: "string",
    required: false,
    group: "platform_options",
    choices: LINKEDIN_VISIBILITY_CHOICES,
  },
  {
    key: "x_reply_settings",
    label: "X Reply Settings",
    type: "string",
    required: false,
    group: "platform_options",
    choices: X_REPLY_SETTINGS_CHOICES,
  },
  {
    key: "threads_reply_control",
    label: "Threads Reply Control",
    type: "string",
    required: false,
    group: "platform_options",
    choices: THREADS_REPLY_CONTROL_CHOICES,
  },
  {
    key: "bluesky_replies",
    label: "Bluesky Replies",
    type: "string",
    required: false,
    group: "platform_options",
    choices: BLUESKY_REPLIES_CHOICES,
  },
  (_z, bundle) => {
    const rawInput = bundle.inputData as Record<string, unknown>;
    const publishAction = parseOptionalString(rawInput.publish_action);
    if (publishAction === "schedule") {
      return defineInputFields([
        {
          key: "scheduled_at",
          label: "Scheduled At",
          type: "datetime",
          required: true,
          helpText: "ISO-8601 date and time to publish this post (for example `2026-12-30T15:00:00Z`).",
        },
        {
          key: "time_zone",
          label: "Time Zone",
          type: "string",
          required: false,
          helpText: "IANA time zone identifier (for example `America/New_York`). Defaults to your account time zone or UTC.",
        },
      ]);
    }
    return defineInputFields([]);
  },
]);

const perform = (async (z, bundle): Promise<MappedPost> => {
  const onValidationError: (message: string) => never = (message) => {
    throw new z.errors.Error(message, "VALIDATION_ERROR", 400);
  };

  const ctx = await resolveWorkspaceContext(z, bundle);
  const input = bundle.inputData as Record<string, unknown>;

  const socialAccountIds = Array.from(new Set(parseStringList(input.social_account_ids)));
  if (socialAccountIds.length === 0) {
    onValidationError("Select at least one connected social account to target.");
  }
  if (socialAccountIds.length > 100) {
    onValidationError("A post can target at most 100 social accounts.");
  }

  const text = parseOptionalString(input.text);
  const initialMediaIds = parseStringList(input.media_ids);
  const mediaFile = parseOptionalString(input.media_file);
  const mediaUrl = parseOptionalString(input.media_url);
  const mediaMimeType = parseOptionalString(input.media_mime_type);

  if (!text && initialMediaIds.length === 0 && !mediaFile && !mediaUrl) {
    onValidationError(
      "Provide Post Text or attach at least one media item (Media IDs, Media File, or Media URL)."
    );
  }

  const title = parseOptionalString(input.title);
  if (title && title.length > 200) {
    onValidationError("Internal Title must be 200 characters or fewer.");
  }

  const followUpTexts = parseStringList(input.follow_up_texts);
  if (followUpTexts.length > 24) {
    onValidationError("Posts support at most 24 follow-up thread parts.");
  }

  const publishAction =
    assertValidChoice(
      parseOptionalString(input.publish_action),
      PUBLISH_ACTION_CHOICES,
      "Publish Action",
      onValidationError
    ) ?? "draft";

  // Ignore stale scheduled_at unless publish_action === "schedule"
  let scheduledAt: string | undefined;
  let timeZone: string | undefined;
  if (publishAction === "schedule") {
    scheduledAt = parseIsoDateTime(
      input.scheduled_at,
      "Scheduled At",
      onValidationError
    );
    timeZone = resolveScheduleTimeZone(
      input.time_zone,
      bundle.meta?.timezone,
      onValidationError
    );
  }

  // Pre-flight safety BEFORE uploading media or calling CreatePost
  const connectionsView = await readDomainView<WorkspaceConnectionsView>(
    z,
    "WorkspaceConnections",
    ctx.workspaceId
  );
  const connections = connectionsView?.connections ?? {};

  const resolvedTargets: Array<{
    readonly socialAccountId: string;
    readonly conn: PealConnectionSummary;
  }> = [];

  for (const socialAccountId of socialAccountIds) {
    const conn = connections[socialAccountId];
    if (!conn) {
      throw new z.errors.Error(
        `Social account "${socialAccountId}" was not found in your workspace.`,
        "SOCIAL_ACCOUNT_NOT_FOUND",
        404
      );
    }
    if (conn.status === "disconnected") {
      throw new z.errors.Error(
        `Social account "${conn.displayName}" is disconnected. Reconnect it before creating a post.`,
        "SOCIAL_ACCOUNT_DISCONNECTED",
        400
      );
    }
    if (publishAction === "schedule") {
      if (conn.paused === true) {
        throw new z.errors.Error(
          `Social account "${conn.displayName}" is paused and cannot be scheduled. Resume the account or save as a draft.`,
          "SOCIAL_ACCOUNT_PAUSED",
          400
        );
      }
      if (conn.platform === "youtube") {
        throw new z.errors.Error(
          "YouTube posts require human approval before scheduling. Use Submit for Review, approve in the dashboard, then schedule.",
          "YOUTUBE_HUMAN_APPROVAL_REQUIRED",
          400
        );
      }
      if (conn.platform === "tiktok") {
        const tiktokDeliveryMode = parseOptionalString(input.tiktok_delivery_mode);
        const tiktokPrivacyLevel = parseOptionalString(input.tiktok_privacy_level);
        if (tiktokDeliveryMode !== "draftInbox" && !tiktokPrivacyLevel) {
          throw new z.errors.Error(
            "TikTok Direct Posts require selecting a TikTok Privacy Level before scheduling, or set TikTok Delivery Mode to Draft Inbox.",
            "TIKTOK_PRIVACY_LEVEL_REQUIRED",
            400
          );
        }
      }
    }
    resolvedTargets.push({ socialAccountId, conn });
  }

  // Validate platform options before uploading media
  const firstComment = parseOptionalString(input.first_comment);
  const targets = resolvedTargets.map(({ socialAccountId, conn }) => {
    const options = buildPlatformOptions(conn.platform, input, onValidationError);
    return {
      targetId: generateOpaqueId("tgt"),
      socialAccountId,
      platform: conn.platform,
      ...(firstComment ? { firstComment } : {}),
      ...(options ? { options } : {}),
    };
  });

  // Upload media sequentially BEFORE CreatePost (StoredMedia invariant)
  const mediaIds: string[] = [...initialMediaIds];

  if (mediaFile) {
    const uploaded = await uploadFileToPeal(z, {
      fileUrl: mediaFile,
      ...(mediaMimeType ? { mimeType: mediaMimeType } : {}),
    });
    mediaIds.push(uploaded.mediaId);
  }
  if (mediaUrl) {
    const ingested = await ingestMediaFromUrl(z, {
      sourceUrl: mediaUrl,
      ...(mediaMimeType ? { mimeType: mediaMimeType } : {}),
    });
    mediaIds.push(ingested.mediaId);
  }

  const dedupedMediaIds = Array.from(new Set(mediaIds));
  const mediaAltText = parseOptionalString(input.media_alt_text);
  const altTextByMediaId =
    mediaAltText && dedupedMediaIds.length > 0
      ? Object.fromEntries(dedupedMediaIds.map((id) => [id, mediaAltText]))
      : undefined;

  const resolvedText = text ?? "";
  const parts = [
    {
      text: resolvedText,
      mediaIds: dedupedMediaIds,
      ...(altTextByMediaId ? { altTextByMediaId } : {}),
    },
    ...followUpTexts.map((partText) => ({
      text: partText,
      mediaIds: [] as string[],
    })),
  ];

  const generatedPostId = generateOpaqueId("post");
  const createReceipt = await sendDomainCommand<
    Record<string, unknown>,
    { readonly postId: string }
  >(
    z,
    "CreatePost",
    {
      workspaceId: ctx.workspaceId,
      postId: generatedPostId,
      idempotencyKey: generateOpaqueId("idem"),
      ...(title ? { title } : {}),
      parts,
      targets,
    },
    { consistency: "strong" }
  );

  const postId = createReceipt.reply?.postId ?? generatedPostId;
  let lastReceipt: {
    readonly stream: string;
    readonly version: number;
    readonly sig?: string | null;
  } = createReceipt;

  if (publishAction === "submit_for_review") {
    lastReceipt = await sendDomainCommand(
      z,
      "SubmitPostForReview",
      {
        workspaceId: ctx.workspaceId,
        postId,
      },
      { consistency: "strong" }
    );
  } else if (publishAction === "schedule" && scheduledAt && timeZone) {
    lastReceipt = await sendDomainCommand(
      z,
      "SchedulePost",
      {
        workspaceId: ctx.workspaceId,
        postId,
        scheduledAt,
        timeZone,
      },
      { consistency: "strong" }
    );
  }

  const postsView = await readDomainView<WorkspacePostsView>(
    z,
    "WorkspacePosts",
    ctx.workspaceId,
    {
      stream: lastReceipt.stream,
      version: lastReceipt.version,
      sig: lastReceipt.sig,
    }
  );

  const summary = postsView?.posts?.[postId];
  if (summary) {
    return mapPostSummary(postId, summary, ctx.workspaceSlug);
  }

  const fallbackStatus =
    publishAction === "schedule"
      ? "scheduled"
      : publishAction === "submit_for_review"
        ? "inReview"
        : "draft";

  return mapPostSummary(
    postId,
    {
      status: fallbackStatus,
      previewText: resolvedText,
      partCount: parts.length,
      targetCount: targets.length,
      targets: targets.map((t) => ({
        targetId: t.targetId,
        socialAccountId: t.socialAccountId,
        platform: t.platform,
        ...(t.firstComment ? { firstComment: t.firstComment } : {}),
        ...(t.options ? { options: t.options } : {}),
      })),
      revision: 0,
      ...(title ? { title } : {}),
      ...(scheduledAt ? { scheduledAt } : {}),
      ...(timeZone ? { timeZone } : {}),
    },
    ctx.workspaceSlug
  );
}) satisfies CreatePerform<typeof inputFields>;

export default defineCreate({
  key: "create_post",
  noun: "Post",
  display: {
    label: "Create Post",
    description:
      "Creates a new social media post draft and optionally schedules it or submits it for review.",
  },
  operation: {
    inputFieldGroups: [
      {
        key: "platform_options",
        label: "Platform-Specific Options",
        emphasize: false,
      },
    ],
    inputFields,
    perform,
    sample: POST_SAMPLE,
    outputFields: POST_OUTPUT_FIELDS,
  },
});
