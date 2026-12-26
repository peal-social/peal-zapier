import {
  defineInputFields,
  defineSearch,
  type SearchPerform,
} from "zapier-platform-core";

import {
  mapProfile,
  type MappedProfile,
  type PealProfile,
  type ProfilesListEnvelope,
} from "../lib/mappers.js";
import { parseOptionalString } from "../lib/parsers.js";
import { pealRestRequest } from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";
import { throwForUnexpectedStatus } from "./helpers.js";

const MAX_PROFILE_SEARCH_PAGES = 10;

interface SingleProfileEnvelope {
  readonly data?: PealProfile;
}

const inputFields = defineInputFields([
  {
    key: "external_key",
    label: "External ID",
    type: "string",
    required: false,
    helpText: "Your system's unique external identifier for the customer profile.",
  },
  {
    key: "display_name",
    label: "Display Name",
    type: "string",
    required: false,
    helpText: "Search by customer profile display name.",
  },
]);

function rankByDisplayName(
  profiles: readonly PealProfile[],
  displayName: string
): PealProfile[] {
  const targetLower = displayName.toLowerCase();
  const ranked: Array<{
    readonly rank: number;
    readonly index: number;
    readonly profile: PealProfile;
  }> = [];

  for (let index = 0; index < profiles.length; index += 1) {
    const profile = profiles[index];
    if (!profile) {
      continue;
    }
    const nameLower = profile.displayName.trim().toLowerCase();
    if (nameLower === targetLower) {
      ranked.push({ rank: 0, index, profile });
    } else if (nameLower.includes(targetLower)) {
      ranked.push({ rank: 1, index, profile });
    }
  }

  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return ranked.map(({ profile }) => profile);
}

const perform = (async (z, bundle): Promise<MappedProfile[]> => {
  const externalKey = parseOptionalString(bundle.inputData.external_key);
  const displayName = parseOptionalString(bundle.inputData.display_name);

  // Blank-query guard: return [] immediately when both filters are empty.
  if (!externalKey && !displayName) {
    return [];
  }

  const ctx = await resolveWorkspaceContext(z, bundle);

  if (externalKey) {
    const listResponse = await pealRestRequest<ProfilesListEnvelope>(z, {
      method: "GET",
      path: "/v1/profiles",
      params: {
        externalId: externalKey,
        limit: "100",
      },
      skipThrowForStatus: true,
    });

    throwForUnexpectedStatus(z, listResponse);

    let matches: PealProfile[] =
      listResponse.status === 404 ? [] : [...(listResponse.data?.data ?? [])];

    if (matches.length === 0 && externalKey.startsWith("prof_")) {
      const byIdResponse = await pealRestRequest<SingleProfileEnvelope>(z, {
        method: "GET",
        path: `/v1/profiles/${encodeURIComponent(externalKey)}`,
        skipThrowForStatus: true,
      });

      throwForUnexpectedStatus(z, byIdResponse);

      if (byIdResponse.status !== 404 && byIdResponse.data?.data) {
        matches = [byIdResponse.data.data];
      }
    }

    const filtered = displayName
      ? rankByDisplayName(matches, displayName)
      : matches;

    return filtered.map((profile) => mapProfile(profile, ctx.workspaceSlug));
  }

  // Paginate up to 10 pages (1,000 profiles) when searching by display_name only.
  const collected: PealProfile[] = [];
  let cursor: string | undefined;
  const seenCursors = new Set<string>();

  for (let page = 0; page < MAX_PROFILE_SEARCH_PAGES; page += 1) {
    const params: Record<string, string> = { limit: "100" };
    if (cursor) {
      params.cursor = cursor;
    }

    const response = await pealRestRequest<ProfilesListEnvelope>(z, {
      method: "GET",
      path: "/v1/profiles",
      params,
      skipThrowForStatus: true,
    });

    throwForUnexpectedStatus(z, response);

    if (response.status === 404) {
      break;
    }

    const pageItems = response.data?.data ?? [];
    collected.push(...pageItems);

    const nextCursor = parseOptionalString(response.data?.pagination?.nextCursor);
    const hasMore = response.data?.pagination?.hasMore === true;
    if (!hasMore || !nextCursor || pageItems.length === 0 || seenCursors.has(nextCursor)) {
      break;
    }

    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  const matched = displayName ? rankByDisplayName(collected, displayName) : [];
  return matched.map((profile) => mapProfile(profile, ctx.workspaceSlug));
}) satisfies SearchPerform<typeof inputFields>;

export default defineSearch({
  key: "find_profile",
  noun: "Profile",
  display: {
    label: "Find Profile",
    description: "Finds a customer profile by external identifier or display name.",
  },
  operation: {
    inputFields,
    perform,
    sample: {
      id: "prof_acme_01",
      profile_id: "prof_acme_01",
      external_id: "cust_acme",
      display_name: "Acme Brand",
      time_zone: "America/New_York",
      created_at: "2026-12-01T10:00:00.000Z",
      updated_at: "2026-12-15T14:30:00.000Z",
      metadata: {},
      app_url: "https://app.peal.social/northstar/settings/connections",
    },
    outputFields: [
      { key: "id", label: "ID", type: "string", required: true },
      {
        key: "profile_id",
        label: "Profile ID",
        type: "string",
        required: true,
      },
      {
        key: "external_id",
        label: "External ID",
        type: "string",
        required: true,
      },
      {
        key: "display_name",
        label: "Display Name",
        type: "string",
        required: true,
      },
      {
        key: "time_zone",
        label: "Time Zone",
        type: "string",
        required: true,
      },
      {
        key: "created_at",
        label: "Created At",
        type: "datetime",
        required: true,
      },
      {
        key: "updated_at",
        label: "Updated At",
        type: "datetime",
        required: true,
      },
      {
        key: "metadata",
        label: "Metadata",
        type: "string",
        dict: true,
        required: true,
      },
      { key: "app_url", label: "App URL", type: "string", required: true },
    ],
  },
});
