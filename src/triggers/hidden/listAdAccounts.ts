import {
  defineInputFields,
  defineTrigger,
  type PollingTriggerPerform,
} from "zapier-platform-core";

import { AD_NETWORK_LABELS } from "../../lib/constants.js";
import type { WorkspaceAdsView } from "../../lib/mappers.js";
import { readDomainView } from "../../lib/pealClient.js";
import { resolveWorkspaceContext } from "../../lib/workspace.js";

const inputFields = defineInputFields([]);

const perform = (async (z, bundle) => {
  const ctx = await resolveWorkspaceContext(z, bundle);
  const view = await readDomainView<WorkspaceAdsView>(
    z,
    "WorkspaceAds",
    ctx.workspaceId
  );

  if (!view?.accounts) {
    return [];
  }

  return Object.entries(view.accounts)
    .filter(([, account]) => account.status !== "disconnected")
    .map(([adAccountId, account]) => {
      const networkLabel = AD_NETWORK_LABELS[account.network] ?? account.network;
      const currency = account.currency ?? account.ceiling?.currency ?? "USD";
      return {
        id: adAccountId,
        label: `${account.displayName} (${networkLabel} · ${currency})`,
        display_name: account.displayName,
        network: account.network,
        currency,
        status: account.status,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}) satisfies PollingTriggerPerform<typeof inputFields>;

export default defineTrigger({
  key: "list_ad_accounts",
  noun: "Ad Account",
  display: {
    label: "List Ad Accounts",
    description: "Triggers when listing connected ad accounts for dynamic dropdowns.",
    hidden: true,
  },
  operation: {
    type: "polling",
    inputFields,
    perform,
    sample: {
      id: "ad_meta_northstar",
      label: "Northstar Main (Meta Ads · USD)",
      display_name: "Northstar Main",
      network: "meta",
      currency: "USD",
      status: "connectedReadOnly",
    },
  },
});
