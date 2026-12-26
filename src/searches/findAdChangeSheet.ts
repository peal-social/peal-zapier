import {
  defineInputFields,
  defineSearch,
  type SearchPerform,
} from "zapier-platform-core";

import { AD_CHANGE_STATUS_LABELS } from "../lib/constants.js";
import {
  mapAdProposal,
  type MappedAdProposal,
  type WorkspaceAdsView,
} from "../lib/mappers.js";
import { parseOptionalString } from "../lib/parsers.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";
import { readDomainViewOrNullOn404 } from "./helpers.js";

const inputFields = defineInputFields([
  {
    key: "query",
    label: "Search Query",
    type: "string",
    required: false,
    helpText:
      "Search by target reference, field, rationale, or proposal identifier.",
  },
  {
    key: "ad_account_id",
    label: "Ad Account",
    type: "string",
    required: false,
    dynamic: "list_ad_accounts.id.label",
    helpText: "Filter results to proposals for a specific ad account.",
  },
  {
    key: "status",
    label: "Proposal Status",
    type: "string",
    required: false,
    choices: { ...AD_CHANGE_STATUS_LABELS },
    helpText:
      "Filter results to proposals with a specific approval or execution status.",
  },
]);

const perform = (async (z, bundle): Promise<MappedAdProposal[]> => {
  const query = parseOptionalString(bundle.inputData.query);
  const adAccountId = parseOptionalString(bundle.inputData.ad_account_id);
  const status = parseOptionalString(bundle.inputData.status);

  // Blank-query guard: return [] immediately when all 3 filters are empty.
  if (!query && !adAccountId && !status) {
    return [];
  }

  const ctx = await resolveWorkspaceContext(z, bundle);
  const view = await readDomainViewOrNullOn404<WorkspaceAdsView>(
    z,
    "WorkspaceAds",
    ctx.workspaceId
  );

  if (!view?.proposals) {
    return [];
  }

  const accounts = view.accounts ?? {};
  const normalizedQuery = query?.toLowerCase();

  const ranked: Array<{
    readonly rank: number;
    readonly index: number;
    readonly proposalId: string;
    readonly proposal: WorkspaceAdsView["proposals"][string];
    readonly account: WorkspaceAdsView["accounts"][string] | undefined;
  }> = [];

  const entries = Object.entries(view.proposals).reverse();
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (!entry) {
      continue;
    }
    const [proposalId, proposal] = entry;

    if (adAccountId && proposal.adAccountId !== adAccountId) {
      continue;
    }
    if (status && proposal.status !== status) {
      continue;
    }

    const account = accounts[proposal.adAccountId];

    let rank = 0;
    if (normalizedQuery) {
      const idLower = proposalId.toLowerCase();
      const targetRefLower = (proposal.targetRef ?? "").trim().toLowerCase();
      const campaignIdLower = (proposal.campaignId ?? "").trim().toLowerCase();
      const fieldLower = proposal.field.toLowerCase();
      const rationaleLower = proposal.rationale.toLowerCase();
      const currentValueLower = proposal.currentValue.toLowerCase();
      const proposedValueLower = proposal.proposedValue.toLowerCase();
      const accountNameLower = (account?.displayName ?? "").toLowerCase();

      if (
        idLower === normalizedQuery ||
        targetRefLower === normalizedQuery ||
        campaignIdLower === normalizedQuery
      ) {
        rank = 0;
      } else if (
        idLower.includes(normalizedQuery) ||
        targetRefLower.includes(normalizedQuery) ||
        campaignIdLower.includes(normalizedQuery) ||
        fieldLower.includes(normalizedQuery) ||
        rationaleLower.includes(normalizedQuery) ||
        currentValueLower.includes(normalizedQuery) ||
        proposedValueLower.includes(normalizedQuery) ||
        accountNameLower.includes(normalizedQuery)
      ) {
        rank = 1;
      } else {
        continue;
      }
    }

    ranked.push({ rank, index, proposalId, proposal, account });
  }

  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);

  return ranked.map(({ proposalId, proposal, account }) =>
    mapAdProposal(proposalId, proposal, account, ctx.workspaceSlug)
  );
}) satisfies SearchPerform<typeof inputFields>;

export default defineSearch({
  key: "find_ad_change_sheet",
  noun: "Ad Change Proposal",
  display: {
    label: "Find Ad Change Proposal",
    description:
      "Finds a paid ad change proposal by keyword, ad account, or status.",
  },
  operation: {
    inputFields,
    perform,
    sample: {
      id: "prop_meta_pause_01",
      proposal_id: "prop_meta_pause_01",
      ad_account_id: "ad_meta_northstar",
      ad_account_name: "Northstar Main",
      network: "meta",
      network_label: "Meta Ads",
      currency: "USD",
      kind: "pauseCampaign",
      kind_label: "Pause Campaign",
      field: "status",
      current_value: "ACTIVE",
      proposed_value: "PAUSED",
      rationale: "CPA exceeded target threshold for 3 consecutive days.",
      status: "pendingApproval",
      status_label: "Pending Approval",
      estimated_daily_spend_delta_minor_units: -5000,
      app_url: "https://app.peal.social/northstar/ads",
    },
    outputFields: [
      { key: "id", label: "ID", type: "string", required: true },
      {
        key: "proposal_id",
        label: "Proposal ID",
        type: "string",
        required: true,
      },
      {
        key: "ad_account_id",
        label: "Ad Account ID",
        type: "string",
        required: true,
      },
      {
        key: "ad_account_name",
        label: "Ad Account Name",
        type: "string",
        required: true,
      },
      { key: "network", label: "Network", type: "string", required: true },
      {
        key: "network_label",
        label: "Network Label",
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
      {
        key: "current_value",
        label: "Current Value",
        type: "string",
        required: true,
      },
      {
        key: "proposed_value",
        label: "Proposed Value",
        type: "string",
        required: true,
      },
      { key: "rationale", label: "Rationale", type: "string", required: true },
      { key: "status", label: "Status", type: "string", required: true },
      {
        key: "status_label",
        label: "Status Label",
        type: "string",
        required: true,
      },
      {
        key: "estimated_daily_spend_delta_minor_units",
        label: "Estimated Daily Spend Delta (Minor Units)",
        type: "integer",
        required: true,
      },
      { key: "app_url", label: "App URL", type: "string", required: true },
      {
        key: "target_ref",
        label: "Target Reference",
        type: "string",
        required: false,
      },
      {
        key: "campaign_id",
        label: "Campaign ID",
        type: "string",
        required: false,
      },
      {
        key: "approved_by",
        label: "Approved By",
        type: "string",
        required: false,
      },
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
    ],
  },
});
