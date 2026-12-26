import type { Authentication, Bundle, ZObject } from "zapier-platform-core";

import {
  API_BASE_URL,
  OAUTH_AUTHORIZE_URL,
  OAUTH_SCOPE_STRING,
  OAUTH_TOKEN_URL,
} from "./lib/constants.js";
import { parsePealErrorEnvelope } from "./lib/middleware.js";
import { parseOptionalString, truncateErrorMessage } from "./lib/parsers.js";
import {
  humanizePlanTier,
  type UsageEnvelope,
  type WorkspaceMembersView,
} from "./lib/workspace.js";

interface OAuthTokenResponse {
  readonly access_token?: string;
  readonly refresh_token?: string;
  readonly token_type?: string;
  readonly expires_in?: number;
  readonly scope?: string;
  readonly error?: string;
  readonly error_description?: string;
}

function getClientCredentials(z: ZObject): {
  readonly clientId: string;
  readonly clientSecret: string;
} {
  const clientId = parseOptionalString(process.env.CLIENT_ID);
  const clientSecret = parseOptionalString(process.env.CLIENT_SECRET);
  if (!clientId || !clientSecret) {
    throw new z.errors.Error(
      "Peal OAuth client credentials (CLIENT_ID / CLIENT_SECRET) are not configured.",
      "OAUTH_CONFIG_MISSING",
      500
    );
  }
  return { clientId, clientSecret };
}

async function fetchWorkspaceMetadata(
  z: ZObject,
  accessToken: string
): Promise<{
  readonly workspaceId: string;
  readonly workspaceSlug: string;
  readonly workspaceName: string;
  readonly workspacePlanTier: string;
}> {
  const usageResp = await z.request<UsageEnvelope>({
    method: "GET",
    url: `${API_BASE_URL}/v1/usage`,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });

  const usage = usageResp.data?.data;
  const workspaceId = parseOptionalString(usage?.workspaceId);
  if (!workspaceId) {
    throw new z.errors.Error(
      "Connected Peal token did not return a workspace ID from /v1/usage.",
      "WORKSPACE_UNRESOLVED",
      401
    );
  }

  const workspacePlanTier = parseOptionalString(usage?.planTier) ?? "free";

  const membersResp = await z.request<WorkspaceMembersView | null>({
    method: "GET",
    url: `${API_BASE_URL}/v1/WorkspaceMembers/${encodeURIComponent(workspaceId)}`,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    skipThrowForStatus: true,
  });

  const members = membersResp.status === 200 ? membersResp.data : null;
  const workspaceSlug = parseOptionalString(members?.slug) ?? workspaceId;
  const workspaceName = parseOptionalString(members?.name) ?? workspaceSlug;

  return {
    workspaceId,
    workspaceSlug,
    workspaceName,
    workspacePlanTier,
  };
}

/**
 * Exchanges the OAuth 2.1 authorization code + PKCE S256 `code_verifier` for tokens
 * using `client_secret_post`, then resolves and persists flat computed workspace fields
 * into `bundle.authData`.
 */
export async function getAccessToken(
  z: ZObject,
  bundle: Bundle
): Promise<Record<string, string>> {
  const { clientId, clientSecret } = getClientCredentials(z);
  const code = parseOptionalString(bundle.inputData.code);
  const redirectUri = parseOptionalString(bundle.inputData.redirect_uri);
  const codeVerifier = parseOptionalString(bundle.inputData.code_verifier);

  if (!code || !redirectUri) {
    throw new z.errors.Error(
      "Missing authorization code or redirect URI from Peal OAuth callback.",
      "OAUTH_CALLBACK_INVALID",
      400
    );
  }

  const formBody: Record<string, string> = {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    client_secret: clientSecret,
  };
  if (codeVerifier) {
    formBody.code_verifier = codeVerifier;
  }

  let tokenResp;
  try {
    tokenResp = await z.request<OAuthTokenResponse>({
      method: "POST",
      url: OAUTH_TOKEN_URL,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: formBody,
      skipThrowForStatus: true,
    });
  } catch (err) {
    // zapier-platform-core's throwForStaleAuth intercepts HTTP 401 before skipThrowForStatus
    if (err instanceof Error && err.name === "RefreshAuthError") {
      throw new z.errors.Error(
        "Unable to complete Peal OAuth sign-in (HTTP 401). Verify CLIENT_ID and CLIENT_SECRET.",
        "invalid_client",
        401
      );
    }
    throw err;
  }

  if (tokenResp.status >= 400) {
    const parsed = parsePealErrorEnvelope(tokenResp.data, tokenResp.status);
    throw new z.errors.Error(
      truncateErrorMessage(
        `Unable to complete Peal OAuth sign-in: ${parsed.message}`
      ),
      parsed.code,
      tokenResp.status
    );
  }

  const accessToken = parseOptionalString(tokenResp.data?.access_token);
  if (!accessToken) {
    throw new z.errors.Error(
      "Peal OAuth token endpoint did not return an access token.",
      "OAUTH_MISSING_ACCESS_TOKEN",
      502
    );
  }

  const refreshToken = parseOptionalString(tokenResp.data?.refresh_token) ?? "";
  const workspace = await fetchWorkspaceMetadata(z, accessToken);

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    workspaceId: workspace.workspaceId,
    workspaceSlug: workspace.workspaceSlug,
    workspaceName: workspace.workspaceName,
    workspacePlanTier: workspace.workspacePlanTier,
  };
}

/**
 * Refreshes an expired Peal OAuth 2.1 access token.
 * Peal enforces single-use refresh token rotation (`refreshTokenReuseInterval: 0`),
 * so the newly rotated `refresh_token` is ALWAYS returned and persisted.
 * On `400`/`401` (`invalid_grant`), throws `ExpiredAuthError` to prompt reconnection.
 */
export async function refreshAccessToken(
  z: ZObject,
  bundle: Bundle
): Promise<Record<string, string>> {
  const existingRefreshToken = parseOptionalString(bundle.authData.refresh_token);
  if (!existingRefreshToken) {
    throw new z.errors.ExpiredAuthError(
      "Your Peal connection is missing a refresh token. Please reconnect your Peal account."
    );
  }

  const { clientId, clientSecret } = getClientCredentials(z);

  let tokenResp;
  try {
    tokenResp = await z.request<OAuthTokenResponse>({
      method: "POST",
      url: OAUTH_TOKEN_URL,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: {
        grant_type: "refresh_token",
        refresh_token: existingRefreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      },
      skipThrowForStatus: true,
    });
  } catch (err) {
    // zapier-platform-core's throwForStaleAuth intercepts HTTP 401 before skipThrowForStatus
    if (err instanceof Error && err.name === "RefreshAuthError") {
      throw new z.errors.ExpiredAuthError(
        "Your Peal connection expired or was revoked. Please reconnect your Peal account."
      );
    }
    throw err;
  }

  if (tokenResp.status === 400 || tokenResp.status === 401) {
    throw new z.errors.ExpiredAuthError(
      "Your Peal connection expired or was revoked. Please reconnect your Peal account."
    );
  }

  if (tokenResp.status >= 400) {
    const parsed = parsePealErrorEnvelope(tokenResp.data, tokenResp.status);
    throw new z.errors.Error(
      truncateErrorMessage(`Unable to refresh Peal token: ${parsed.message}`),
      parsed.code,
      tokenResp.status
    );
  }

  const accessToken = parseOptionalString(tokenResp.data?.access_token);
  if (!accessToken) {
    throw new z.errors.ExpiredAuthError(
      "Peal did not return a refreshed access token. Please reconnect your Peal account."
    );
  }

  const rotatedRefreshToken =
    parseOptionalString(tokenResp.data?.refresh_token) ?? existingRefreshToken;

  const existingWorkspaceId = parseOptionalString(bundle.authData.workspaceId);
  if (existingWorkspaceId) {
    const existingSlug =
      parseOptionalString(bundle.authData.workspaceSlug) ?? existingWorkspaceId;
    const existingName =
      parseOptionalString(bundle.authData.workspaceName) ?? existingSlug;
    const existingTier =
      parseOptionalString(bundle.authData.workspacePlanTier) ?? "free";
    return {
      access_token: accessToken,
      refresh_token: rotatedRefreshToken,
      workspaceId: existingWorkspaceId,
      workspaceSlug: existingSlug,
      workspaceName: existingName,
      workspacePlanTier: existingTier,
    };
  }

  const workspace = await fetchWorkspaceMetadata(z, accessToken);
  return {
    access_token: accessToken,
    refresh_token: rotatedRefreshToken,
    workspaceId: workspace.workspaceId,
    workspaceSlug: workspace.workspaceSlug,
    workspaceName: workspace.workspaceName,
    workspacePlanTier: workspace.workspacePlanTier,
  };
}

/**
 * Verifies the connected Peal account via `GET /v1/usage` (1st request uses `beforeRequest`
 * Bearer auth for Auth Outside Zaps / MCP / SDK compatibility, with an offline-stub guard
 * when Zapier inspects `test` with network disabled).
 */
export async function testAuth(
  z: ZObject
): Promise<{
  readonly workspaceId: string;
  readonly workspaceSlug: string;
  readonly workspaceName: string;
  readonly planTier: string;
  readonly planTierLabel: string;
  readonly accountsConnected: number;
}> {
  const usageResp = await z.request<UsageEnvelope>({
    method: "GET",
    url: `${API_BASE_URL}/v1/usage`,
  });

  // Guard offline inspection (Auth Outside Zaps / `getAuthTemplate`), where
  // Zapier stubs `z.request` with an empty response to capture the first request.
  const usage = usageResp?.data?.data;
  const workspaceId = parseOptionalString(usage?.workspaceId);
  if (!workspaceId) {
    return {
      workspaceId: "",
      workspaceSlug: "",
      workspaceName: "",
      planTier: "",
      planTierLabel: "",
      accountsConnected: 0,
    };
  }

  const planTier = parseOptionalString(usage?.planTier) ?? "free";
  const membersResp = await z.request<WorkspaceMembersView | null>({
    method: "GET",
    url: `${API_BASE_URL}/v1/WorkspaceMembers/${encodeURIComponent(workspaceId)}`,
    skipThrowForStatus: true,
  });

  const members = membersResp.status === 200 ? membersResp.data : null;
  const workspaceSlug = parseOptionalString(members?.slug) ?? workspaceId;
  const workspaceName = parseOptionalString(members?.name) ?? workspaceSlug;

  return {
    workspaceId,
    workspaceSlug,
    workspaceName,
    planTier,
    planTierLabel: humanizePlanTier(planTier),
    accountsConnected: usage?.accountsConnected ?? 0,
  };
}

const authentication = {
  type: "oauth2",
  oauth2Config: {
    authorizeUrl: {
      method: "GET",
      url: OAUTH_AUTHORIZE_URL,
      params: {
        client_id: "{{process.env.CLIENT_ID}}",
        state: "{{bundle.inputData.state}}",
        redirect_uri: "{{bundle.inputData.redirect_uri}}",
        response_type: "code",
      },
    },
    getAccessToken,
    refreshAccessToken,
    scope: OAUTH_SCOPE_STRING,
    autoRefresh: true,
    enablePkce: true,
  },
  fields: [
    { key: "workspaceId", type: "string", computed: true, required: false },
    { key: "workspaceSlug", type: "string", computed: true, required: false },
    { key: "workspaceName", type: "string", computed: true, required: false },
    { key: "workspacePlanTier", type: "string", computed: true, required: false },
  ],
  test: testAuth,
  connectionLabel: "{{bundle.inputData.workspaceName}} ({{bundle.inputData.planTierLabel}})",
} satisfies Authentication;

export default authentication;
