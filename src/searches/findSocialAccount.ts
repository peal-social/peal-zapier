import {
  defineInputFields,
  defineSearch,
  type SearchPerform,
} from "zapier-platform-core";

import { SOCIAL_PLATFORM_LABELS } from "../lib/constants.js";
import {
  mapSocialAccount,
  type MappedSocialAccount,
  type WorkspaceConnectionsView,
} from "../lib/mappers.js";
import { parseOptionalString } from "../lib/parsers.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";
import { readDomainViewOrNullOn404 } from "./helpers.js";

const CONNECTION_STATUS_CHOICES: Record<string, string> = {
  active: "Active",
  expiringSoon: "Expiring Soon",
  needsReconnect: "Needs Reconnect",
  paused: "Paused",
};

const inputFields = defineInputFields([
  {
    key: "query",
    label: "Search Query",
    type: "string",
    required: false,
    helpText: "Search by social handle or account display name.",
  },
  {
    key: "platform",
    label: "Platform",
    type: "string",
    required: false,
    choices: { ...SOCIAL_PLATFORM_LABELS },
    helpText: "Filter results to accounts on a specific social platform.",
  },
  {
    key: "profile_id",
    label: "Customer Profile",
    type: "string",
    required: false,
    dynamic: "list_profiles.id.label",
    helpText:
      "Filter results to social accounts assigned to a specific customer profile.",
  },
  {
    key: "status",
    label: "Connection Status",
    type: "string",
    required: false,
    choices: CONNECTION_STATUS_CHOICES,
    helpText: "Filter results by account connection health or pause state.",
  },
]);

const perform = (async (z, bundle): Promise<MappedSocialAccount[]> => {
  const query = parseOptionalString(bundle.inputData.query);
  const platform = parseOptionalString(bundle.inputData.platform);
  const profileId = parseOptionalString(bundle.inputData.profile_id);
  const status = parseOptionalString(bundle.inputData.status);

  // Blank-query guard: return [] immediately when all 4 filters are empty.
  if (!query && !platform && !profileId && !status) {
    return [];
  }

  const ctx = await resolveWorkspaceContext(z, bundle);
  const view = await readDomainViewOrNullOn404<WorkspaceConnectionsView>(
    z,
    "WorkspaceConnections",
    ctx.workspaceId
  );

  if (!view?.connections) {
    return [];
  }

  const normalizedQuery = query?.toLowerCase();
  const normalizedQueryNoAt = normalizedQuery?.replace(/^@+/u, "");

  const ranked: Array<{
    readonly rank: number;
    readonly paused: boolean;
    readonly sortKey: string;
    readonly socialAccountId: string;
    readonly conn: WorkspaceConnectionsView["connections"][string];
  }> = [];

  for (const [socialAccountId, conn] of Object.entries(view.connections)) {
    if (conn.status === "disconnected") {
      continue;
    }
    if (platform && conn.platform !== platform) {
      continue;
    }
    if (profileId && conn.profileId !== profileId) {
      continue;
    }
    if (status) {
      if (status === "paused") {
        if (!conn.paused) {
          continue;
        }
      } else if (status === "active") {
        if (conn.status !== "active" || Boolean(conn.paused)) {
          continue;
        }
      } else if (conn.status !== status) {
        continue;
      }
    }

    let rank = 0;
    if (normalizedQuery) {
      const handleLower = conn.handle.trim().toLowerCase();
      const handleNoAt = handleLower.replace(/^@+/u, "");
      const displayLower = conn.displayName.trim().toLowerCase();
      const idLower = socialAccountId.toLowerCase();

      const exactHandle =
        handleLower === normalizedQuery ||
        (Boolean(normalizedQueryNoAt) && handleNoAt === normalizedQueryNoAt);
      const exactDisplayOrId =
        displayLower === normalizedQuery || idLower === normalizedQuery;

      const substringMatch =
        handleLower.includes(normalizedQuery) ||
        (Boolean(normalizedQueryNoAt) &&
          handleNoAt.includes(normalizedQueryNoAt ?? "")) ||
        displayLower.includes(normalizedQuery) ||
        idLower.includes(normalizedQuery);

      if (exactHandle || exactDisplayOrId) {
        rank = 0;
      } else if (substringMatch) {
        rank = 1;
      } else {
        continue;
      }
    }

    ranked.push({
      rank,
      paused: Boolean(conn.paused),
      sortKey: `${conn.handle.toLowerCase()} ${conn.displayName.toLowerCase()} ${socialAccountId}`,
      socialAccountId,
      conn,
    });
  }

  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(a.paused) - Number(b.paused) ||
      a.sortKey.localeCompare(b.sortKey)
  );

  return ranked.map(({ socialAccountId, conn }) =>
    mapSocialAccount(socialAccountId, conn, ctx.workspaceSlug)
  );
}) satisfies SearchPerform<typeof inputFields>;

export default defineSearch({
  key: "find_social_account",
  noun: "Social Account",
  display: {
    label: "Find Social Account",
    description:
      "Finds a connected social account by handle, display name, platform, or profile.",
  },
  operation: {
    inputFields,
    perform,
    sample: {
      id: "sa_northstar_li",
      social_account_id: "sa_northstar_li",
      display_name: "Northstar Studio",
      handle: "@northstar",
      platform: "linkedin",
      platform_label: "LinkedIn",
      status: "active",
      paused: false,
      x_analytics_opt_in: false,
      app_url: "https://app.peal.social/northstar/settings/connections",
    },
    outputFields: [
      { key: "id", label: "ID", type: "string", required: true },
      {
        key: "social_account_id",
        label: "Social Account ID",
        type: "string",
        required: true,
      },
      {
        key: "display_name",
        label: "Display Name",
        type: "string",
        required: true,
      },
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
      {
        key: "profile_id",
        label: "Profile ID",
        type: "string",
        required: false,
      },
      {
        key: "login_kind",
        label: "Login Kind",
        type: "string",
        required: false,
      },
      {
        key: "token_expires_at",
        label: "Token Expires At",
        type: "datetime",
        required: false,
      },
    ],
  },
});
