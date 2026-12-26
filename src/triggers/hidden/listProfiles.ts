import {
  defineInputFields,
  defineTrigger,
  type PollingTriggerPerform,
} from "zapier-platform-core";

import type { ProfilesListEnvelope } from "../../lib/mappers.js";
import { parseOptionalString } from "../../lib/parsers.js";
import { pealRestRequest } from "../../lib/pealClient.js";

const inputFields = defineInputFields([]);

const perform = (async (z, bundle) => {
  const page = bundle.meta.page ?? 0;
  const params: Record<string, string> = { limit: "100" };

  // Strict z.cursor pagination rules:
  // - Never call z.cursor.get() on page === 0
  // - On page > 0, return [] when cursor is empty/exhausted
  // - Always store string ("" when no nextCursor, never null)
  if (page > 0) {
    const cursor = parseOptionalString(await z.cursor.get());
    if (!cursor) {
      return [];
    }
    params.cursor = cursor;
  }

  const response = await pealRestRequest<ProfilesListEnvelope>(z, {
    method: "GET",
    path: "/v1/profiles",
    params,
  });

  const profiles = response.data?.data ?? [];
  const nextCursor =
    response.data?.pagination?.hasMore && response.data.pagination.nextCursor
      ? response.data.pagination.nextCursor
      : "";

  await z.cursor.set(nextCursor);

  return profiles.map((profile) => ({
    id: profile.id,
    label: `${profile.displayName} (${profile.externalId})`,
    external_id: profile.externalId,
    display_name: profile.displayName,
    time_zone: profile.timeZone,
  }));
}) satisfies PollingTriggerPerform<typeof inputFields>;

export default defineTrigger({
  key: "list_profiles",
  noun: "Profile",
  display: {
    label: "List Profiles",
    description: "Triggers when listing customer profiles for dynamic dropdowns.",
    hidden: true,
  },
  operation: {
    type: "polling",
    canPaginate: true,
    inputFields,
    perform,
    sample: {
      id: "prof_acme_01",
      label: "Acme Brand (cust_acme)",
      external_id: "cust_acme",
      display_name: "Acme Brand",
      time_zone: "America/New_York",
    },
  },
});
