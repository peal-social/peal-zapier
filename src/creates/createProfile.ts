import {
  defineCreate,
  defineInputFields,
  type CreatePerform,
} from "zapier-platform-core";

import {
  mapProfile,
  type MappedProfile,
  type PealProfile,
} from "../lib/mappers.js";
import { PROFILE_OUTPUT_FIELDS, PROFILE_SAMPLE } from "../lib/outputSchemas.js";
import {
  parseOptionalString,
  parseProfileMetadata,
} from "../lib/parsers.js";
import { pealRestRequest } from "../lib/pealClient.js";
import { resolveWorkspaceContext } from "../lib/workspace.js";

interface UpsertProfileEnvelope {
  readonly created: boolean;
  readonly data: PealProfile;
}

const inputFields = defineInputFields([
  {
    key: "external_key",
    label: "External Key",
    type: "string",
    required: true,
    helpText:
      "Stable identifier from your system for this customer or brand (1 to 128 characters).",
  },
  {
    key: "display_name",
    label: "Display Name",
    type: "string",
    required: true,
    helpText: "Customer or brand name shown in the workspace (1 to 160 characters).",
  },
  {
    key: "time_zone",
    label: "Time Zone",
    type: "string",
    required: false,
    helpText:
      "IANA time zone identifier (for example `America/New_York`, up to 64 characters).",
  },
  {
    key: "metadata",
    label: "Metadata",
    type: "string",
    dict: true,
    required: false,
    helpText:
      "Optional key-value metadata (up to 50 pairs, keys up to 64 characters, values up to 512 characters).",
  },
]);

const perform = (async (z, bundle): Promise<MappedProfile> => {
  const onValidationError: (message: string) => never = (message) => {
    throw new z.errors.Error(message, "VALIDATION_ERROR", 400);
  };

  const ctx = await resolveWorkspaceContext(z, bundle);
  const input = bundle.inputData as Record<string, unknown>;

  const externalKey = parseOptionalString(input.external_key);
  if (!externalKey) {
    onValidationError("External Key is required.");
  }
  if (externalKey.length > 128) {
    onValidationError("External Key must be 128 characters or fewer.");
  }

  const displayName = parseOptionalString(input.display_name);
  if (!displayName) {
    onValidationError("Display Name is required.");
  }
  if (displayName.length > 160) {
    onValidationError("Display Name must be 160 characters or fewer.");
  }

  const timeZone = parseOptionalString(input.time_zone);
  if (timeZone && timeZone.length > 64) {
    onValidationError("Time Zone must be 64 characters or fewer.");
  }

  const metadata = parseProfileMetadata(input.metadata, onValidationError);

  const response = await pealRestRequest<UpsertProfileEnvelope>(z, {
    method: "PUT",
    path: `/v1/profiles/by-external/${encodeURIComponent(externalKey)}`,
    body: {
      displayName,
      ...(timeZone ? { timeZone } : {}),
      ...(metadata ? { metadata } : {}),
    },
  });

  return mapProfile(response.data.data, ctx.workspaceSlug);
}) satisfies CreatePerform<typeof inputFields>;

export default defineCreate({
  key: "create_profile",
  noun: "Profile",
  display: {
    label: "Create Profile",
    description:
      "Creates or updates a customer profile by its external identifier.",
  },
  operation: {
    inputFields,
    perform,
    sample: PROFILE_SAMPLE,
    outputFields: PROFILE_OUTPUT_FIELDS,
  },
});
