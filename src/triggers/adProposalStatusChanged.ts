import {
  defineInputFields,
  defineTrigger,
  type PollingTriggerPerform,
} from "zapier-platform-core";

import { AD_CHANGE_STATUS_LABELS, MAX_SAMPLE_ITEMS } from "../lib/constants.js";
import { mapAdProposal, type WorkspaceAdsView } from "../lib/mappers.js";
import { AD_PROPOSAL_OUTPUT_FIELDS } from "../lib/outputSchemas.js";
import { parseOptionalString } from "../lib/parsers.js";
import { readDomainView } from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";

const inputFields = defineInputFields([
  {
    key: "status",
    label: "Status",
    type: "string",
    required: false,
    choices: { ...AD_CHANGE_STATUS_LABELS },
    helpText: "Limit results to proposals in a specific approval or execution state.",
  },
  {
    key: "ad_account_id",
    label: "Ad Account",
    type: "string",
    required: false,
    dynamic: "list_ad_accounts.id.label",
    helpText: "Limit results to proposals targeting a specific connected ad account.",
  },
]);

const perform = (async (z, bundle) => {
  const ctx = await resolveWorkspaceContext(z, bundle);
  const view = await readDomainView<WorkspaceAdsView>(
    z,
    "WorkspaceAds",
    ctx.workspaceId
  );

  if (!view?.proposals) {
    return [];
  }

  const statusFilter = parseOptionalString(bundle.inputData.status);
  const adAccountFilter = parseOptionalString(bundle.inputData.ad_account_id);

  // Peal caps WorkspaceAds at 200 proposals and updates entries in place (preserving
  // original creation position). Return all matching proposals on live polls so approvals,
  // rejections, or rollbacks on older proposals are never truncated out.
  const matched = Object.entries(view.proposals)
    .filter(([, proposal]) => {
      if (statusFilter && proposal.status !== statusFilter) {
        return false;
      }
      if (adAccountFilter && proposal.adAccountId !== adAccountFilter) {
        return false;
      }
      return true;
    })
    .reverse();

  const selected = bundle.meta?.isLoadingSample
    ? matched.slice(0, MAX_SAMPLE_ITEMS)
    : matched;

  return selected.map(([proposalId, proposal]) =>
    mapAdProposal(
      proposalId,
      proposal,
      view.accounts?.[proposal.adAccountId],
      ctx.workspaceSlug,
      `${proposalId}:${proposal.status}`
    )
  );
}) satisfies PollingTriggerPerform<typeof inputFields>;

export default defineTrigger({
  key: "ad_proposal_status_changed",
  noun: "Ad Change Proposal",
  display: {
    label: "Ad Change Proposal Status Changed",
    description:
      "Triggers when a paid ad change proposal is created or changes status.",
  },
  operation: {
    type: "polling",
    inputFields,
    perform,
    sample: {
      id: "prop_budget_01:pendingApproval",
      proposal_id: "prop_budget_01",
      ad_account_id: "ad_meta_northstar",
      ad_account_name: "Northstar Main",
      network: "meta",
      network_label: "Meta Ads",
      currency: "USD",
      kind: "updateBudget",
      kind_label: "Update Budget",
      field: "dailyBudgetCents",
      current_value: "5000",
      proposed_value: "7500",
      rationale: "ROAS exceeded target over the past 7 days.",
      status: "pendingApproval",
      status_label: "Pending Approval",
      estimated_daily_spend_delta_minor_units: 2500,
      app_url: "https://app.peal.social/northstar/ads",
    },
    outputFields: AD_PROPOSAL_OUTPUT_FIELDS,
  },
});
