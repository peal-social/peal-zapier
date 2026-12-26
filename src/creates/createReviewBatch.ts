import {
  defineCreate,
  defineInputFields,
  type CreatePerform,
} from "zapier-platform-core";

import {
  mapReviewBatch,
  type MappedReviewBatch,
  type WorkspaceReviewsView,
} from "../lib/mappers.js";
import {
  REVIEW_BATCH_OUTPUT_FIELDS,
  REVIEW_BATCH_SAMPLE,
} from "../lib/outputSchemas.js";
import {
  parseOptionalInt,
  parseOptionalString,
  parseStringList,
} from "../lib/parsers.js";
import {
  generateOpaqueId,
  readDomainView,
  sendDomainCommand,
} from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";

const DAY_MS = 86_400_000;
const CLOCK_SKEW_MARGIN_MS = 300_000;
const MAX_EXPIRY_DURATION_MS = 30 * DAY_MS - CLOCK_SKEW_MARGIN_MS;

const inputFields = defineInputFields([
  {
    key: "title",
    label: "Title",
    type: "string",
    required: true,
    helpText: "Heading displayed on the client review page (up to 200 characters).",
  },
  {
    key: "post_ids",
    label: "Posts",
    type: "string",
    list: true,
    dynamic: "list_posts.id.label",
    required: true,
  },
  {
    key: "expires_in_days",
    label: "Expires in Days",
    type: "integer",
    required: false,
    default: "7",
    helpText: "Number of days until the review link expires (1 to 30 days, defaults to 7).",
  },
]);

const perform = (async (z, bundle): Promise<MappedReviewBatch> => {
  const onValidationError: (message: string) => never = (message) => {
    throw new z.errors.Error(message, "VALIDATION_ERROR", 400);
  };

  const ctx = await resolveWorkspaceContext(z, bundle);
  const input = bundle.inputData as Record<string, unknown>;

  const title = parseOptionalString(input.title);
  if (!title) {
    onValidationError("Title is required.");
  }
  if (title.length > 200) {
    onValidationError("Title must be 200 characters or fewer.");
  }

  const postIds = Array.from(new Set(parseStringList(input.post_ids)));
  if (postIds.length === 0) {
    onValidationError("Select at least one post for the review batch.");
  }
  if (postIds.length > 100) {
    onValidationError("A review batch can include at most 100 posts.");
  }

  const days =
    parseOptionalInt(input.expires_in_days, "Expires in Days", {
      min: 1,
      max: 30,
      onError: onValidationError,
    }) ?? 7;

  const durationMs = Math.min(days * DAY_MS, MAX_EXPIRY_DURATION_MS);
  const expiresAt = new Date(Date.now() + durationMs).toISOString();

  const generatedBatchId = generateOpaqueId("rb");
  const receipt = await sendDomainCommand<
    Record<string, unknown>,
    { readonly reviewBatchId: string; readonly reviewUrl?: string }
  >(
    z,
    "CreateReviewBatch",
    {
      workspaceId: ctx.workspaceId,
      reviewBatchId: generatedBatchId,
      title,
      postIds,
      expiresAt,
    },
    { consistency: "strong" }
  );

  const reviewBatchId = receipt.reply?.reviewBatchId ?? generatedBatchId;
  const reviewUrl = receipt.reply?.reviewUrl;

  const reviewsView = await readDomainView<WorkspaceReviewsView>(
    z,
    "WorkspaceReviews",
    ctx.workspaceId,
    {
      stream: receipt.stream,
      version: receipt.version,
      sig: receipt.sig,
    }
  );

  const batch = reviewsView?.batches?.[reviewBatchId];
  if (batch) {
    return mapReviewBatch(reviewBatchId, batch, ctx.workspaceSlug, {
      reviewUrl,
    });
  }

  return mapReviewBatch(
    reviewBatchId,
    {
      title,
      expiresAt,
      postCount: postIds.length,
      decidedCount: 0,
      status: "open",
    },
    ctx.workspaceSlug,
    { reviewUrl }
  );
}) satisfies CreatePerform<typeof inputFields>;

export default defineCreate({
  key: "create_review_batch",
  noun: "Review Batch",
  display: {
    label: "Create Review Batch",
    description:
      "Creates a shareable client review link for one or more posts.",
  },
  operation: {
    inputFields,
    perform,
    sample: REVIEW_BATCH_SAMPLE,
    outputFields: REVIEW_BATCH_OUTPUT_FIELDS,
  },
});
