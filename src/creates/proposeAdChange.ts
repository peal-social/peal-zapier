import {
  defineCreate,
  defineInputFields,
  type CreatePerform,
} from "zapier-platform-core";

import {
  AD_CHANGE_KIND_LABELS,
  AD_CHANGE_KINDS,
  type AdChangeKind,
  type AdChangeStatus,
  type AdNetwork,
} from "../lib/constants.js";
import {
  mapAdProposal,
  type MappedAdProposal,
  type WorkspaceAdsView,
} from "../lib/mappers.js";
import {
  AD_PROPOSAL_OUTPUT_FIELDS,
  AD_PROPOSAL_SAMPLE,
} from "../lib/outputSchemas.js";
import { parseOptionalInt, parseOptionalString } from "../lib/parsers.js";
import {
  generateOpaqueId,
  pealRestRequest,
  readDomainView,
} from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";

interface ChangeSheetResource {
  readonly id: string;
  readonly adAccountId: string;
  readonly network: AdNetwork;
  readonly currency: string;
  readonly kind: AdChangeKind;
  readonly targetRef: string;
  readonly field: string;
  readonly currentValue: string;
  readonly proposedValue: string;
  readonly rationale: string;
  readonly status: AdChangeStatus;
  readonly approvedBy: string | null;
  readonly currentDailyBudgetMinorUnits: number | null;
  readonly proposedDailyBudgetMinorUnits: number | null;
}

interface ChangeSheetEnvelope {
  readonly data: ChangeSheetResource;
}

const inputFields = defineInputFields([
  {
    key: "ad_account_id",
    label: "Ad Account",
    type: "string",
    dynamic: "list_ad_accounts.id.label",
    required: true,
  },
  {
    key: "kind",
    label: "Change Kind",
    type: "string",
    choices: AD_CHANGE_KIND_LABELS,
    required: true,
  },
  {
    key: "target_ref",
    label: "Target Reference",
    type: "string",
    required: true,
    helpText:
      "Campaign, ad set, or keyword identifier on the ad network (up to 256 characters).",
  },
  {
    key: "field",
    label: "Field",
    type: "string",
    required: true,
    helpText: "Attribute being changed (for example `status` or `daily_budget`).",
  },
  {
    key: "current_value",
    label: "Current Value",
    type: "string",
    required: false,
    helpText: "Current live value of the field. Defaults to an empty string if omitted.",
  },
  {
    key: "proposed_value",
    label: "Proposed Value",
    type: "string",
    required: true,
    helpText: "Proposed replacement value for manual owner review (up to 5,000 characters).",
  },
  {
    key: "rationale",
    label: "Rationale",
    type: "text",
    required: true,
    helpText: "Reason this ad change is proposed (up to 2,000 characters).",
  },
  {
    key: "current_daily_budget_minor_units",
    label: "Current Daily Budget (Minor Units)",
    type: "integer",
    required: false,
    helpText:
      "Optional current daily budget in integer currency minor units (for example `5000` equals $50.00 USD).",
  },
  {
    key: "proposed_daily_budget_minor_units",
    label: "Proposed Daily Budget (Minor Units)",
    type: "integer",
    required: false,
    helpText:
      "Required (greater than 0) for Update Budget, Resume Campaign, and Boost Organic Post changes. Integer currency minor units (for example `7500` equals $75.00 USD).",
  },
]);

const perform = (async (z, bundle): Promise<MappedAdProposal> => {
  const onValidationError: (message: string) => never = (message) => {
    throw new z.errors.Error(message, "VALIDATION_ERROR", 400);
  };

  const ctx = await resolveWorkspaceContext(z, bundle);
  const input = bundle.inputData as Record<string, unknown>;

  const adAccountId = parseOptionalString(input.ad_account_id);
  if (!adAccountId) {
    onValidationError("Ad Account is required.");
  }

  const kind = parseOptionalString(input.kind);
  if (!kind || !(AD_CHANGE_KINDS as readonly string[]).includes(kind)) {
    onValidationError(
      `Change Kind must be one of: ${AD_CHANGE_KINDS.join(", ")}.`
    );
  }

  const targetRef = parseOptionalString(input.target_ref);
  if (!targetRef) {
    onValidationError("Target Reference is required.");
  }
  if (targetRef.length > 256) {
    onValidationError("Target Reference must be 256 characters or fewer.");
  }

  const field = parseOptionalString(input.field);
  if (!field) {
    onValidationError("Field is required.");
  }
  if (field.length > 5000) {
    onValidationError("Field must be 5,000 characters or fewer.");
  }

  const currentValue =
    typeof input.current_value === "string" ? input.current_value.trim() : "";
  if (currentValue.length > 5000) {
    onValidationError("Current Value must be 5,000 characters or fewer.");
  }

  const proposedValue = parseOptionalString(input.proposed_value);
  if (!proposedValue) {
    onValidationError("Proposed Value is required.");
  }
  if (proposedValue.length > 5000) {
    onValidationError("Proposed Value must be 5,000 characters or fewer.");
  }

  const rationale = parseOptionalString(input.rationale);
  if (!rationale) {
    onValidationError("Rationale is required.");
  }
  if (rationale.length > 2000) {
    onValidationError("Rationale must be 2,000 characters or fewer.");
  }

  const currentDailyBudgetMinorUnits = parseOptionalInt(
    input.current_daily_budget_minor_units,
    "Current Daily Budget (Minor Units)",
    { min: 0, onError: onValidationError }
  );
  const proposedDailyBudgetMinorUnits = parseOptionalInt(
    input.proposed_daily_budget_minor_units,
    "Proposed Daily Budget (Minor Units)",
    { min: 0, onError: onValidationError }
  );

  if (
    (kind === "updateBudget" ||
      kind === "resumeCampaign" ||
      kind === "boostOrganicPost") &&
    (proposedDailyBudgetMinorUnits === undefined ||
      proposedDailyBudgetMinorUnits <= 0)
  ) {
    onValidationError(
      "Proposed Daily Budget (Minor Units) must be a positive integer for Update Budget, Resume Campaign, and Boost Organic Post proposals."
    );
  }

  const adsView = await readDomainView<WorkspaceAdsView>(
    z,
    "WorkspaceAds",
    ctx.workspaceId
  );
  const account = adsView?.accounts?.[adAccountId];
  if (!account) {
    throw new z.errors.Error(
      `Ad account "${adAccountId}" was not found in your workspace.`,
      "AD_ACCOUNT_NOT_FOUND",
      404
    );
  }
  if (account.status === "disconnected") {
    throw new z.errors.Error(
      `Ad account "${account.displayName}" is disconnected. Reconnect it before proposing changes.`,
      "AD_ACCOUNT_DISCONNECTED",
      400
    );
  }

  const currency =
    parseOptionalString(account.currency) ??
    parseOptionalString(account.ceiling?.currency);
  if (!currency) {
    throw new z.errors.Error(
      `Ad account "${account.displayName}" has no configured currency. Refresh the ad account connection first.`,
      "AD_ACCOUNT_CURRENCY_MISSING",
      400
    );
  }

  const response = await pealRestRequest<ChangeSheetEnvelope>(z, {
    method: "POST",
    path: "/v1/ads/change-sheets",
    idempotencyKey: generateOpaqueId("idem_ad_prop"),
    body: {
      adAccountId,
      network: account.network,
      currency,
      kind: kind as AdChangeKind,
      targetRef,
      field,
      currentValue,
      proposedValue,
      rationale,
      ...(currentDailyBudgetMinorUnits !== undefined
        ? { currentDailyBudgetMinorUnits }
        : {}),
      ...(proposedDailyBudgetMinorUnits !== undefined
        ? { proposedDailyBudgetMinorUnits }
        : {}),
    },
  });

  const sheet = response.data.data;
  const effectiveCurrentBudget =
    typeof sheet.currentDailyBudgetMinorUnits === "number"
      ? sheet.currentDailyBudgetMinorUnits
      : currentDailyBudgetMinorUnits;
  const effectiveProposedBudget =
    typeof sheet.proposedDailyBudgetMinorUnits === "number"
      ? sheet.proposedDailyBudgetMinorUnits
      : proposedDailyBudgetMinorUnits;
  const estimatedDelta =
    effectiveCurrentBudget !== undefined && effectiveProposedBudget !== undefined
      ? effectiveProposedBudget - effectiveCurrentBudget
      : (effectiveProposedBudget ?? 0);

  return mapAdProposal(
    sheet.id,
    {
      adAccountId: sheet.adAccountId,
      network: sheet.network,
      kind: sheet.kind,
      targetRef: sheet.targetRef,
      field: sheet.field,
      currentValue: sheet.currentValue,
      proposedValue: sheet.proposedValue,
      rationale: sheet.rationale,
      status: sheet.status,
      estimatedDailySpendDeltaCents: estimatedDelta,
      currentDailyBudgetCents: sheet.currentDailyBudgetMinorUnits,
      proposedDailyBudgetCents: sheet.proposedDailyBudgetMinorUnits,
      approvedBy: sheet.approvedBy,
    },
    { ...account, currency: sheet.currency },
    ctx.workspaceSlug
  );
}) satisfies CreatePerform<typeof inputFields>;

export default defineCreate({
  key: "propose_ad_change",
  noun: "Ad Change Proposal",
  display: {
    label: "Propose Ad Change",
    description:
      "Creates a draft paid ad change proposal for manual owner review and approval without executing spend.",
  },
  operation: {
    inputFields,
    perform,
    sample: AD_PROPOSAL_SAMPLE,
    outputFields: AD_PROPOSAL_OUTPUT_FIELDS,
  },
});
