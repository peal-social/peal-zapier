import {
  defineInputFields,
  defineTrigger,
  type PollingTriggerPerform,
} from "zapier-platform-core";

import type { WorkspaceReviewsView } from "../../lib/mappers.js";
import { readDomainView } from "../../lib/pealClient.js";
import { resolveWorkspaceContext } from "../../lib/workspace.js";

const inputFields = defineInputFields([]);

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

  return Object.entries(view.batches)
    .reverse()
    .slice(0, 100)
    .map(([reviewBatchId, batch]) => ({
      id: reviewBatchId,
      label: `${batch.title} [${batch.status}] (${String(batch.decidedCount)}/${String(batch.postCount)})`,
      title: batch.title,
      status: batch.status,
      post_count: batch.postCount,
      decided_count: batch.decidedCount,
    }));
}) satisfies PollingTriggerPerform<typeof inputFields>;

export default defineTrigger({
  key: "list_review_batches",
  noun: "Review Batch",
  display: {
    label: "List Review Batches",
    description: "Triggers when listing client review batches for dynamic dropdowns.",
    hidden: true,
  },
  operation: {
    type: "polling",
    inputFields,
    perform,
    sample: {
      id: "rb_winter_campaign",
      label: "Winter Campaign Sign-Off [open] (1/3)",
      title: "Winter Campaign Sign-Off",
      status: "open",
      post_count: 3,
      decided_count: 1,
    },
  },
});
