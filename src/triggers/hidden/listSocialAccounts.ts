import {
  defineInputFields,
  defineTrigger,
  type PollingTriggerPerform,
} from "zapier-platform-core";

import { SOCIAL_PLATFORM_LABELS } from "../../lib/constants.js";
import type { WorkspaceConnectionsView } from "../../lib/mappers.js";
import { parseOptionalString } from "../../lib/parsers.js";
import { readDomainView } from "../../lib/pealClient.js";
import { resolveWorkspaceContext } from "../../lib/workspace.js";

const inputFields = defineInputFields([]);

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

  const input = bundle.inputData as Record<string, unknown>;
  const platformFilter = parseOptionalString(input.platform);
  const profileFilter = parseOptionalString(input.profile_id);

  return Object.entries(view.connections)
    .filter(([, conn]) => {
      if (conn.status === "disconnected") return false;
      if (platformFilter && conn.platform !== platformFilter) return false;
      if (profileFilter && conn.profileId !== profileFilter) return false;
      return true;
    })
    .map(([socialAccountId, conn]) => {
      const platformLabel = SOCIAL_PLATFORM_LABELS[conn.platform] ?? conn.platform;
      const pausedPrefix = conn.paused ? "[Paused] " : "";
      const statusSuffix =
        conn.status === "needsReconnect"
          ? " — Reconnect required"
          : conn.status === "expiringSoon"
            ? " — Expiring soon"
            : "";
      return {
        id: socialAccountId,
        label: `${pausedPrefix}${conn.handle} (${platformLabel}) — ${conn.displayName}${statusSuffix}`,
        display_name: conn.displayName,
        handle: conn.handle,
        platform: conn.platform,
        status: conn.status,
        paused: Boolean(conn.paused),
      };
    })
    .sort(
      (a, b) =>
        Number(a.paused) - Number(b.paused) || a.label.localeCompare(b.label)
    );
}) satisfies PollingTriggerPerform<typeof inputFields>;

export default defineTrigger({
  key: "list_social_accounts",
  noun: "Social Account",
  display: {
    label: "List Social Accounts",
    description: "Triggers when listing connected social accounts for dynamic dropdowns.",
    hidden: true,
  },
  operation: {
    type: "polling",
    inputFields,
    perform,
    sample: {
      id: "sa_northstar_li",
      label: "@northstar (LinkedIn) — Northstar Studio",
      display_name: "Northstar Studio",
      handle: "@northstar",
      platform: "linkedin",
      status: "active",
      paused: false,
    },
  },
});
