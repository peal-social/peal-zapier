import {
  defineInputFields,
  defineTrigger,
  type PlainOutputField,
  type PollingTriggerPerform,
} from "zapier-platform-core";

import {
  MAX_POLL_ITEMS,
  MAX_SAMPLE_ITEMS,
  SOCIAL_PLATFORM_LABELS,
} from "../lib/constants.js";
import {
  mapSocialAccount,
  type PealConnectionSummary,
  type WorkspaceConnectionsView,
} from "../lib/mappers.js";
import { parseOptionalString } from "../lib/parsers.js";
import { readDomainView } from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";

const CONNECTION_STATUS_CHOICES: Record<string, string> = {
  needsReconnect: "Needs Reconnect",
  expiringSoon: "Expiring Soon",
  active: "Active",
  paused: "Paused",
};

const SOCIAL_ACCOUNT_OUTPUT_FIELDS: PlainOutputField[] = [
  { key: "id", label: "ID", type: "string", required: true },
  {
    key: "social_account_id",
    label: "Social Account ID",
    type: "string",
    required: true,
  },
  { key: "display_name", label: "Display Name", type: "string", required: true },
  { key: "handle", label: "Handle", type: "string", required: true },
  { key: "platform", label: "Platform", type: "string", required: true },
  {
    key: "platform_label",
    label: "Platform Label",
    type: "string",
    required: true,
  },
  { key: "status", label: "Status", type: "string", required: true },
  { key: "paused", label: "Paused", type: "boolean", required: true },
  {
    key: "x_analytics_opt_in",
    label: "X Analytics Opt-In",
    type: "boolean",
    required: true,
  },
  { key: "app_url", label: "App URL", type: "string", required: true },
  { key: "profile_id", label: "Profile ID", type: "string", required: false },
  { key: "login_kind", label: "Login Kind", type: "string", required: false },
  {
    key: "token_expires_at",
    label: "Token Expires At",
    type: "datetime",
    required: false,
  },
];

function getConnectionPriority(conn: PealConnectionSummary): number {
  if (conn.status === "needsReconnect") {
    return 0;
  }
  if (conn.status === "expiringSoon") {
    return 1;
  }
  if (conn.paused) {
    return 2;
  }
  if (conn.status === "active") {
    return 3;
  }
  return 4;
}

const inputFields = defineInputFields([
  {
    key: "status",
    label: "Status",
    type: "string",
    required: false,
    choices: CONNECTION_STATUS_CHOICES,
    helpText: "Limit results to accounts in a specific connection or pause state.",
  },
  {
    key: "platform",
    label: "Platform",
    type: "string",
    required: false,
    choices: { ...SOCIAL_PLATFORM_LABELS },
    helpText: "Limit results to accounts on a specific social network.",
  },
  {
    key: "profile_id",
    label: "Profile",
    type: "string",
    required: false,
    dynamic: "list_profiles.id.label",
    helpText: "Limit results to accounts linked to a specific customer profile.",
  },
]);

const perform = (async (z, bundle) => {
  const ctx = await resolveWorkspaceContext(z, bundle);
  const view = await readDomainView<WorkspaceConnectionsView>(
    z,
    "WorkspaceConnections",
    ctx.workspaceId
  );

  if (!view?.connections) {
    return [];
  }

  const statusFilter = parseOptionalString(bundle.inputData.status);
  const platformFilter = parseOptionalString(bundle.inputData.platform);
  const profileFilter = parseOptionalString(bundle.inputData.profile_id);

  const ordered = Object.entries(view.connections)
    .filter(([, conn]) => {
      if (conn.status === "disconnected") {
        return false;
      }
      if (statusFilter === "paused") {
        if (!conn.paused) {
          return false;
        }
      } else if (statusFilter === "active") {
        if (conn.status !== "active" || conn.paused) {
          return false;
        }
      } else if (statusFilter && conn.status !== statusFilter) {
        return false;
      }
      if (platformFilter && conn.platform !== platformFilter) {
        return false;
      }
      if (profileFilter && conn.profileId !== profileFilter) {
        return false;
      }
      return true;
    })
    .reverse()
    .sort(([, a], [, b]) => getConnectionPriority(a) - getConnectionPriority(b));

  const selected = bundle.meta?.isLoadingSample
    ? ordered.slice(0, MAX_SAMPLE_ITEMS)
    : bundle.meta?.isPopulatingDedupe
      ? ordered
      : ordered.slice(0, MAX_POLL_ITEMS);

  return selected.map(([socialAccountId, conn]) =>
    mapSocialAccount(
      socialAccountId,
      conn,
      ctx.workspaceSlug,
      `${socialAccountId}:${conn.status}:${conn.paused ? "paused" : "live"}`
    )
  );
}) satisfies PollingTriggerPerform<typeof inputFields>;

export default defineTrigger({
  key: "social_account_status_changed",
  noun: "Social Account",
  display: {
    label: "Social Account Status Changed",
    description:
      "Triggers when a connected social account changes status or needs reconnection.",
  },
  operation: {
    type: "polling",
    inputFields,
    perform,
    sample: {
      id: "sa_northstar_li:needsReconnect:live",
      social_account_id: "sa_northstar_li",
      display_name: "Northstar Studio",
      handle: "@northstar",
      platform: "linkedin",
      platform_label: "LinkedIn",
      status: "needsReconnect",
      paused: false,
      x_analytics_opt_in: false,
      app_url: "https://app.peal.social/northstar/settings/connections",
    },
    outputFields: SOCIAL_ACCOUNT_OUTPUT_FIELDS,
  },
});
