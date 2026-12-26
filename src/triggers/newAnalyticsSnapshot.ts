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
  STRICT_SEPARATION_INVARIANT,
} from "../lib/constants.js";
import {
  mapOrganicAnalyticsRow,
  normalizeIsoDateTime,
  type WorkspaceOrganicAnalyticsView,
} from "../lib/mappers.js";
import { parseOptionalString } from "../lib/parsers.js";
import { readDomainView } from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";

const ORGANIC_ANALYTICS_OUTPUT_FIELDS: PlainOutputField[] = [
  { key: "id", label: "ID", type: "string", required: true },
  { key: "row_key", label: "Analytics Row Key", type: "string", required: true },
  { key: "platform", label: "Platform", type: "string", required: true },
  {
    key: "platform_label",
    label: "Platform Label",
    type: "string",
    required: true,
  },
  { key: "source", label: "Source", type: "string", required: true },
  { key: "impressions", label: "Impressions", type: "integer", required: true },
  { key: "views", label: "Views", type: "integer", required: true },
  { key: "likes", label: "Likes", type: "integer", required: true },
  { key: "comments", label: "Comments", type: "integer", required: true },
  { key: "shares", label: "Shares", type: "integer", required: true },
  { key: "saves", label: "Saves", type: "integer", required: true },
  {
    key: "strict_separation_invariant",
    label: "Organic Separation Invariant",
    type: "string",
    required: true,
  },
  { key: "app_url", label: "App URL", type: "string", required: true },
  { key: "post_id", label: "Post ID", type: "string", required: false },
  {
    key: "social_account_id",
    label: "Social Account ID",
    type: "string",
    required: false,
  },
  {
    key: "synced_at",
    label: "Last Updated At",
    type: "datetime",
    required: false,
  },
];

function parseTimestampMs(value: string | null | undefined): number | null {
  const iso = normalizeIsoDateTime(value);
  return iso ? Date.parse(iso) : null;
}

const inputFields = defineInputFields([
  {
    key: "platform",
    label: "Platform",
    type: "string",
    required: false,
    choices: { ...SOCIAL_PLATFORM_LABELS },
    altersDynamicFields: true,
    helpText: "Limit analytics updates to a specific social network.",
  },
  {
    key: "social_account_id",
    label: "Social Account",
    type: "string",
    required: false,
    dynamic: "list_social_accounts.id.label",
    helpText: "Limit analytics updates to a specific connected social account.",
  },
]);

const perform = (async (z, bundle) => {
  const ctx = await resolveWorkspaceContext(z, bundle);
  const view = await readDomainView<WorkspaceOrganicAnalyticsView>(
    z,
    "WorkspaceOrganicAnalytics",
    ctx.workspaceId
  );

  if (!view?.organicPosts) {
    return [];
  }

  const platformFilter = parseOptionalString(bundle.inputData.platform);
  const socialAccountFilter = parseOptionalString(bundle.inputData.social_account_id);

  const ordered = Object.entries(view.organicPosts)
    .filter(([, row]) => {
      if (platformFilter && row.platform !== platformFilter) {
        return false;
      }
      if (socialAccountFilter && row.socialAccountId !== socialAccountFilter) {
        return false;
      }
      return true;
    })
    .reverse()
    .sort(([, a], [, b]) => {
      const tsA = parseTimestampMs(a.syncedAt);
      const tsB = parseTimestampMs(b.syncedAt);
      if (tsA !== null && tsB !== null && tsA !== tsB) {
        return tsB - tsA;
      }
      if (tsA !== null && tsB === null) {
        return -1;
      }
      if (tsA === null && tsB !== null) {
        return 1;
      }
      return 0;
    });

  const selected = bundle.meta?.isLoadingSample
    ? ordered.slice(0, MAX_SAMPLE_ITEMS)
    : bundle.meta?.isPopulatingDedupe
      ? ordered
      : ordered.slice(0, MAX_POLL_ITEMS);

  return selected.map(([rowKey, row]) =>
    mapOrganicAnalyticsRow(rowKey, row, ctx.workspaceSlug)
  );
}) satisfies PollingTriggerPerform<typeof inputFields>;

export default defineTrigger({
  key: "new_analytics_snapshot",
  noun: "Analytics Update",
  display: {
    label: "New Organic Post Analytics Update",
    description: "Triggers when new organic post analytics are recorded.",
  },
  operation: {
    type: "polling",
    inputFields,
    perform,
    sample: {
      id: "li_post_01:2026-12-20T14:30:00.000Z",
      row_key: "li_post_01",
      platform: "linkedin",
      platform_label: "LinkedIn",
      source: "peal",
      impressions: 2450,
      views: 980,
      likes: 134,
      comments: 19,
      shares: 22,
      saves: 11,
      strict_separation_invariant: STRICT_SEPARATION_INVARIANT,
      app_url: "https://app.peal.social/northstar/analytics",
    },
    outputFields: ORGANIC_ANALYTICS_OUTPUT_FIELDS,
  },
});
