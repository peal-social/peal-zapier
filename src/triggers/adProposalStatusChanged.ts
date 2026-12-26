import {
  defineInputFields,
  defineTrigger,
  type PlainOutputField,
  type PollingTriggerPerform,
} from "zapier-platform-core";

import {
  AD_CHANGE_STATUS_LABELS,
  MAX_POLL_ITEMS,
  MAX_SAMPLE_ITEMS,
} from "../lib/constants.js";
import { mapAdProposal, type WorkspaceAdsView } from "../lib/mappers.js";
import { parseOptionalString } from "../lib/parsers.js";
import { readDomainView } from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";

const AD_PROPOSAL_OUTPUT_FIELDS: PlainOutputField[] = [
  { key: "id", label: "ID", type: "string", required: true },
  { key: "proposal_id", label: "Proposal ID", type: "string", required: true },
  { key: "ad_account_id", label: "Ad Account ID", type: "string", required: true },
  {
    key: "ad_account_name",
    label: "Ad Account Name",
    type: "string",
    required: true,
  },
  { key: "network", label: "Ad Network", type: "string", required: true },
  {
    key: "network_label",
    label: "Ad Network Label",
    type: "string",
    required: true,
  },
  { key: "currency", label: "Currency", type: "string", required: true },
  { key: "kind", label: "Change Kind", type: "string", required: true },
  {
    key: "kind_label",
    label: "Change Kind Label",
    type: "string",
    required: true,
  },
  { key: "field", label: "Field", type: "string", required: true },
  { key: "current_value", label: "Current Value", type: "string", required: true },
  {
    key: "proposed_value",
    label: "Proposed Value",
    type: "string",
    required: true,
  },
  { key: "rationale", label: "Rationale", type: "string", required: true },
  { key: "status", label: "Status", type: "string", required: true },
  { key: "status_label", label: "Status Label", type: "string", required: true },
  {
    key: "estimated_daily_spend_delta_minor_units",
    label: "Estimated Daily Spend Delta (Minor Units)",
    type: "integer",
    required: true,
  },
  { key: "app_url", label: "App URL", type: "string", required: true },
  { key: "target_ref", label: "Target Reference", type: "string", required: false },
  { key: "campaign_id", label: "Campaign ID", type: "string", required: false },
  { key: "approved_by", label: "Approved By", type: "string", required: false },
  {
    key: "current_daily_budget_minor_units",
    label: "Current Daily Budget (Minor Units)",
    type: "integer",
    required: false,
  },
  {
    key: "proposed_daily_budget_minor_units",
    label: "Proposed Daily Budget (Minor Units)",
    type: "integer",
    required: false,
  },
  {
    key: "live_verified_value",
    label: "Live Verified Value",
    type: "string",
    required: false,
  },
  {
    key: "failure_reason",
    label: "Failure Reason",
    type: "string",
    required: false,
  },
];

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
  const limit = bundle.meta?.isLoadingSample ? MAX_SAMPLE_ITEMS : MAX_POLL_ITEMS;

  return Object.entries(view.proposals)
    .filter(([, proposal]) => {
      if (statusFilter && proposal.status !== statusFilter) {
        return false;
      }
      if (adAccountFilter && proposal.adAccountId !== adAccountFilter) {
        return false;
      }
      return true;
    })
    .reverse()
    .slice(0, limit)
    .map(([proposalId, proposal]) =>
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
