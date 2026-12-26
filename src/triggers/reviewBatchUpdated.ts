import {
  defineInputFields,
  defineTrigger,
  type PlainOutputField,
  type PollingTriggerPerform,
} from "zapier-platform-core";

import { MAX_POLL_ITEMS, MAX_SAMPLE_ITEMS } from "../lib/constants.js";
import {
  computeAnsweredRevisionsSignature,
  mapReviewBatch,
  type WorkspaceReviewsView,
} from "../lib/mappers.js";
import { parseOptionalString } from "../lib/parsers.js";
import { readDomainView } from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";

const REVIEW_BATCH_STATUS_CHOICES: Record<string, string> = {
  open: "Open",
  completed: "Completed",
  revoked: "Revoked",
};

const REVIEW_BATCH_OUTPUT_FIELDS: PlainOutputField[] = [
  { key: "id", label: "ID", type: "string", required: true },
  {
    key: "review_batch_id",
    label: "Review Batch ID",
    type: "string",
    required: true,
  },
  { key: "title", label: "Title", type: "string", required: true },
  { key: "status", label: "Status", type: "string", required: true },
  { key: "post_count", label: "Post Count", type: "integer", required: true },
  { key: "decided_count", label: "Decided Count", type: "integer", required: true },
  { key: "expires_at", label: "Expires At", type: "datetime", required: true },
  { key: "app_url", label: "App URL", type: "string", required: true },
  { key: "review_url", label: "Review URL", type: "string", required: false },
];

const inputFields = defineInputFields([
  {
    key: "status",
    label: "Status",
    type: "string",
    required: false,
    choices: REVIEW_BATCH_STATUS_CHOICES,
    helpText: "Limit results to review batches with a specific approval state.",
  },
]);

const perform = (async (z, bundle) => {
  const ctx = await resolveWorkspaceContext(z, bundle);
  const view = await readDomainView<WorkspaceReviewsView>(
    z,
    "WorkspaceReviews",
    ctx.workspaceId
  );

  if (!view?.batches) {
    return [];
  }

  const statusFilter = parseOptionalString(bundle.inputData.status);
  const limit = bundle.meta?.isLoadingSample ? MAX_SAMPLE_ITEMS : MAX_POLL_ITEMS;

  return Object.entries(view.batches)
    .filter(([, batch]) => {
      if (statusFilter && batch.status !== statusFilter) {
        return false;
      }
      return true;
    })
    .reverse()
    .slice(0, limit)
    .map(([reviewBatchId, batch]) =>
      mapReviewBatch(reviewBatchId, batch, ctx.workspaceSlug, {
        dedupeId: `${reviewBatchId}:${batch.status}:${String(batch.decidedCount)}:${computeAnsweredRevisionsSignature(batch.answeredRevisions)}`,
      })
    );
}) satisfies PollingTriggerPerform<typeof inputFields>;

export default defineTrigger({
  key: "review_batch_updated",
  noun: "Review Batch",
  display: {
    label: "Review Batch Status Changed",
    description:
      "Triggers when a client review batch changes status or receives new decisions.",
  },
  operation: {
    type: "polling",
    inputFields,
    perform,
    sample: {
      id: "rb_winter_campaign:open:1:post_winter_launch@1",
      review_batch_id: "rb_winter_campaign",
      title: "Winter Campaign Sign-Off",
      status: "open",
      post_count: 3,
      decided_count: 1,
      expires_at: "2026-12-20T14:30:00.000Z",
      app_url: "https://app.peal.social/northstar/publish",
    },
    outputFields: REVIEW_BATCH_OUTPUT_FIELDS,
  },
});
