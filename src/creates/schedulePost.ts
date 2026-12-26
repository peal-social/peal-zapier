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
import {
  parseIsoDateTime,
  parseOptionalInt,
  parseOptionalString,
  resolveScheduleTimeZone,
} from "../lib/parsers.js";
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
  {
    key: "revision",
    label: "Revision",
    type: "integer",
    required: false,
    helpText: "Optional optimistic concurrency revision number to prevent scheduling stale edits.",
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

  const scheduledAt = parseIsoDateTime(
    input.scheduled_at,
    "Scheduled At",
    onValidationError
  );
  const timeZone = resolveScheduleTimeZone(
    input.time_zone,
    bundle.meta?.timezone,
    onValidationError
  );
  const revision = parseOptionalInt(input.revision, "Revision", {
    min: 0,
    onError: onValidationError,
  });

  const receipt = await sendDomainCommand(
    z,
    "SchedulePost",
    {
      workspaceId: ctx.workspaceId,
      postId,
      scheduledAt,
      timeZone,
      ...(revision !== undefined ? { revision } : {}),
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
      status: "scheduled",
      previewText: "",
      partCount: 1,
      targetCount: 0,
      scheduledAt,
      timeZone,
      revision: revision ?? 0,
    },
    ctx.workspaceSlug
  );
}) satisfies CreatePerform<typeof inputFields>;

export default defineCreate({
  key: "schedule_post",
  noun: "Post",
  display: {
    label: "Schedule Post",
    description:
      "Schedules an existing post for publishing at a specific date and time.",
  },
  operation: {
    inputFields,
    perform,
    sample: POST_SAMPLE,
    outputFields: POST_OUTPUT_FIELDS,
  },
});
