import {
  defineCreate,
  defineInputFields,
  type CreatePerform,
  type PlainOutputField,
} from "zapier-platform-core";

import {
  SOCIAL_PLATFORM_LABELS,
  SOCIAL_PLATFORMS,
  type SocialPlatform,
} from "../lib/constants.js";
import { normalizeIsoDateTime } from "../lib/mappers.js";
import {
  parseHttpsUrl,
  parseOptionalInt,
  parseOptionalString,
} from "../lib/parsers.js";
import { generateOpaqueId, pealRestRequest } from "../lib/pealClient.js";
import { buildAppUrl, resolveWorkspaceContext } from "../lib/workspace.js";

interface ConnectSessionResource {
  readonly id: string;
  readonly profileId: string;
  readonly platform: SocialPlatform;
  readonly status: "pending" | "awaiting_selection" | "completed" | "failed" | "expired";
  readonly connectUrl: string;
  readonly redirectUrl: string;
  readonly expiresAt: string;
  readonly createdAt: string;
}

interface ConnectSessionEnvelope {
  readonly data: ConnectSessionResource;
}

const inputFields = defineInputFields([
  {
    key: "profile_id",
    label: "Profile",
    type: "string",
    dynamic: "list_profiles.id.label",
    search: "find_profile.profile_id",
    required: true,
  },
  {
    key: "platform",
    label: "Platform",
    type: "string",
    choices: SOCIAL_PLATFORM_LABELS,
    required: true,
  },
  {
    key: "redirect_url",
    label: "Redirect URL",
    type: "string",
    required: true,
    helpText:
      "HTTPS URL to redirect the customer after connecting, for example `https://example.com/oauth/complete`.",
  },
  {
    key: "ttl_seconds",
    label: "Expiration (Seconds)",
    type: "integer",
    required: false,
    default: "900",
    helpText: "Seconds before the single-use connect link expires (60 to 3600, defaults to 900).",
  },
]);

const outputFields: PlainOutputField[] = [
  { key: "id", label: "ID", type: "string", required: true },
  { key: "session_id", label: "Session ID", type: "string", required: true },
  { key: "profile_id", label: "Profile ID", type: "string", required: true },
  { key: "platform", label: "Platform", type: "string", required: true },
  { key: "status", label: "Status", type: "string", required: true },
  { key: "connect_url", label: "Connect URL", type: "string", required: true },
  { key: "redirect_url", label: "Redirect URL", type: "string", required: true },
  { key: "expires_at", label: "Expires At", type: "datetime", required: true },
  { key: "created_at", label: "Created At", type: "datetime", required: true },
  { key: "app_url", label: "App URL", type: "string", required: true },
];

const sample: Record<string, unknown> = {
  id: "cs_northstar_01",
  session_id: "cs_northstar_01",
  profile_id: "prof_acme_01",
  platform: "linkedin",
  status: "pending",
  connect_url: "https://app.peal.social/connect/cs_northstar_01",
  redirect_url: "https://example.com/oauth/complete",
  expires_at: "2026-12-26T12:15:00.000Z",
  created_at: "2026-12-26T12:00:00.000Z",
  app_url: "https://app.peal.social/northstar/settings/connections",
};

const perform = (async (z, bundle) => {
  const onValidationError: (message: string) => never = (message) => {
    throw new z.errors.Error(message, "VALIDATION_ERROR", 400);
  };

  const ctx = await resolveWorkspaceContext(z, bundle);
  const input = bundle.inputData as Record<string, unknown>;

  const profileId = parseOptionalString(input.profile_id);
  if (!profileId) {
    onValidationError("Profile is required.");
  }
  if (profileId.length > 128) {
    onValidationError("Profile ID must be 128 characters or fewer.");
  }

  const platform = parseOptionalString(input.platform);
  if (!platform || !(SOCIAL_PLATFORMS as readonly string[]).includes(platform)) {
    onValidationError(
      `Platform must be one of: ${SOCIAL_PLATFORMS.join(", ")}.`
    );
  }

  const redirectUrl = parseHttpsUrl(input.redirect_url, "Redirect URL", {
    maxLength: 2048,
    onError: onValidationError,
  });

  const ttlSeconds =
    parseOptionalInt(input.ttl_seconds, "Expiration (Seconds)", {
      min: 60,
      max: 3600,
      onError: onValidationError,
    }) ?? 900;

  const response = await pealRestRequest<ConnectSessionEnvelope>(z, {
    method: "POST",
    path: "/v1/connect-sessions",
    idempotencyKey: generateOpaqueId("idem_connect"),
    body: {
      profileId,
      platform: platform as SocialPlatform,
      redirectUrl,
      ttlSeconds,
    },
  });

  const session = response.data.data;
  return {
    id: session.id,
    session_id: session.id,
    profile_id: session.profileId,
    platform: session.platform,
    status: session.status,
    connect_url: session.connectUrl,
    redirect_url: session.redirectUrl,
    expires_at:
      normalizeIsoDateTime(session.expiresAt) ?? new Date(0).toISOString(),
    created_at:
      normalizeIsoDateTime(session.createdAt) ?? new Date(0).toISOString(),
    app_url: buildAppUrl(ctx.workspaceSlug, { kind: "connections" }),
  };
}) satisfies CreatePerform<typeof inputFields>;

export default defineCreate({
  key: "create_connect_session",
  noun: "Connect Session",
  display: {
    label: "Create Connect Session",
    description:
      "Creates a single-use OAuth connect link for a customer profile. Requires a workspace owner connection.",
  },
  operation: {
    inputFields,
    perform,
    sample,
    outputFields,
  },
});
