import nock from "nock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import zapier from "zapier-platform-core";

import App from "../src/index.js";
import {
  API_BASE_URL,
  OAUTH_AUTHORIZE_URL,
  OAUTH_SCOPE_STRING,
} from "../src/lib/constants.js";
import {
  handlePealErrorResponse,
  includeBearerToken,
  isPealApiUrl,
  parsePealErrorEnvelope,
  parseRetryAfterSeconds,
} from "../src/lib/middleware.js";
import { buildAppUrl, resolveWorkspaceContext } from "../src/lib/workspace.js";

const appTester = zapier.createAppTester(App);

const SYNTHETIC_CLIENT_ID = "peal_oauth_client_synthetic_01";
const SYNTHETIC_CLIENT_SECRET = "peal_oauth_secret_synthetic_01";
const SYNTHETIC_ACCESS_TOKEN = "tok_access_synthetic_01";
const SYNTHETIC_REFRESH_TOKEN = "tok_refresh_synthetic_01";
const SYNTHETIC_ROTATED_REFRESH = "tok_refresh_synthetic_02";

describe("OAuth 2.1 PKCE authentication", () => {
  beforeEach(() => {
    process.env.CLIENT_ID = SYNTHETIC_CLIENT_ID;
    process.env.CLIENT_SECRET = SYNTHETIC_CLIENT_SECRET;
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
    delete process.env.CLIENT_ID;
    delete process.env.CLIENT_SECRET;
  });

  it("configures PKCE S256, autoRefresh, offline_access scopes, and computed fields", () => {
    const auth = App.authentication;
    expect(auth?.type).toBe("oauth2");
    if (auth?.type !== "oauth2") {
      throw new Error("Expected oauth2 authentication");
    }
    expect(auth.oauth2Config.enablePkce).toBe(true);
    expect(auth.oauth2Config.autoRefresh).toBe(true);
    expect(auth.oauth2Config.scope).toBe(OAUTH_SCOPE_STRING);
    expect(auth.oauth2Config.scope).toContain("offline_access");
    expect(auth.oauth2Config.scope).not.toContain("profile");
    expect(auth.connectionLabel).toBe(
      "{{bundle.inputData.workspaceName}} ({{bundle.inputData.planTierLabel}})"
    );
    expect(auth.fields?.map((f) => f.key)).toStrictEqual([
      "workspaceId",
      "workspaceSlug",
      "workspaceName",
      "workspacePlanTier",
    ]);
  });

  it("generates the Peal OAuth 2.1 authorizeUrl with PKCE parameters", async () => {
    const url = await appTester(App.authentication!.oauth2Config.authorizeUrl, {
      inputData: {
        state: "state_synthetic_123",
        redirect_uri: "https://zapier.com/dashboard/auth/oauth/return/App123CLIAPI/",
      },
      environment: {
        CLIENT_ID: SYNTHETIC_CLIENT_ID,
      },
    });

    const parsed = new URL(String(url));
    expect(`${parsed.origin}${parsed.pathname}`).toBe(OAUTH_AUTHORIZE_URL);
    expect(parsed.searchParams.get("client_id")).toBe(SYNTHETIC_CLIENT_ID);
    expect(parsed.searchParams.get("response_type")).toBe("code");
    expect(parsed.searchParams.get("state")).toBe("state_synthetic_123");
    expect(parsed.searchParams.get("redirect_uri")).toBe(
      "https://zapier.com/dashboard/auth/oauth/return/App123CLIAPI/"
    );
  });

  it("exchanges code + code_verifier via client_secret_post and computes flat workspace fields", async () => {
    const tokenScope = nock(API_BASE_URL)
      .post("/api/auth/oauth2/token", (body: Record<string, string>) => {
        return (
          body.grant_type === "authorization_code" &&
          body.code === "auth_code_synthetic_01" &&
          body.code_verifier === "verifier_synthetic_01" &&
          body.client_id === SYNTHETIC_CLIENT_ID &&
          body.client_secret === SYNTHETIC_CLIENT_SECRET
        );
      })
      .reply(200, {
        access_token: SYNTHETIC_ACCESS_TOKEN,
        refresh_token: SYNTHETIC_REFRESH_TOKEN,
        token_type: "Bearer",
        expires_in: 3600,
      });

    const usageScope = nock(API_BASE_URL)
      .get("/v1/usage")
      .matchHeader("authorization", `Bearer ${SYNTHETIC_ACCESS_TOKEN}`)
      .reply(200, {
        data: {
          workspaceId: "ws_northstar",
          planTier: "pro",
          accountsConnected: 4,
          profilesCount: 2,
          postsPublishedThisMonth: 12,
          webhookEndpointsActive: 1,
          dlqCount: 0,
        },
      });

    const membersScope = nock(API_BASE_URL)
      .get("/v1/WorkspaceMembers/ws_northstar")
      .matchHeader("authorization", `Bearer ${SYNTHETIC_ACCESS_TOKEN}`)
      .reply(200, {
        erased: false,
        name: "Northstar Studio",
        slug: "northstar",
        timeZone: "America/New_York",
        members: {},
        invitations: {},
      });

    const result = await appTester(
      App.authentication!.oauth2Config.getAccessToken,
      {
        inputData: {
          code: "auth_code_synthetic_01",
          code_verifier: "verifier_synthetic_01",
          redirect_uri: "https://zapier.com/dashboard/auth/oauth/return/App123CLIAPI/",
        },
      }
    );

    expect(result).toStrictEqual({
      access_token: SYNTHETIC_ACCESS_TOKEN,
      refresh_token: SYNTHETIC_REFRESH_TOKEN,
      workspaceId: "ws_northstar",
      workspaceSlug: "northstar",
      workspaceName: "Northstar Studio",
      workspacePlanTier: "pro",
    });
    expect(tokenScope.isDone()).toBe(true);
    expect(usageScope.isDone()).toBe(true);
    expect(membersScope.isDone()).toBe(true);
  });

  it("rotates refresh_token and preserves workspace fields on refreshAccessToken", async () => {
    const scope = nock(API_BASE_URL)
      .post("/api/auth/oauth2/token", (body: Record<string, string>) => {
        return (
          body.grant_type === "refresh_token" &&
          body.refresh_token === SYNTHETIC_REFRESH_TOKEN &&
          body.client_id === SYNTHETIC_CLIENT_ID &&
          body.client_secret === SYNTHETIC_CLIENT_SECRET
        );
      })
      .reply(200, {
        access_token: "tok_access_synthetic_02",
        refresh_token: SYNTHETIC_ROTATED_REFRESH,
        token_type: "Bearer",
        expires_in: 3600,
      });

    const result = await appTester(
      App.authentication!.oauth2Config.refreshAccessToken!,
      {
        authData: {
          access_token: SYNTHETIC_ACCESS_TOKEN,
          refresh_token: SYNTHETIC_REFRESH_TOKEN,
          workspaceId: "ws_northstar",
          workspaceSlug: "northstar",
          workspaceName: "Northstar Studio",
          workspacePlanTier: "pro",
        },
      }
    );

    expect(result).toStrictEqual({
      access_token: "tok_access_synthetic_02",
      refresh_token: SYNTHETIC_ROTATED_REFRESH,
      workspaceId: "ws_northstar",
      workspaceSlug: "northstar",
      workspaceName: "Northstar Studio",
      workspacePlanTier: "pro",
    });
    expect(scope.isDone()).toBe(true);
  });

  it("throws ExpiredAuthError when refresh_token is invalid_grant or missing", async () => {
    nock(API_BASE_URL)
      .post("/api/auth/oauth2/token")
      .reply(400, {
        error: "invalid_grant",
        error_description: "Refresh token was revoked",
      });

    await expect(
      appTester(App.authentication!.oauth2Config.refreshAccessToken!, {
        authData: {
          refresh_token: SYNTHETIC_REFRESH_TOKEN,
        },
      })
    ).rejects.toMatchObject({
      name: "ExpiredAuthError",
    });

    await expect(
      appTester(App.authentication!.oauth2Config.refreshAccessToken!, {
        authData: {},
      })
    ).rejects.toMatchObject({
      name: "ExpiredAuthError",
    });

    // HTTP 401 on refreshAccessToken must become ExpiredAuthError (not RefreshAuthError loop)
    nock(API_BASE_URL)
      .post("/api/auth/oauth2/token")
      .reply(401, { error: "invalid_client" });

    await expect(
      appTester(App.authentication!.oauth2Config.refreshAccessToken!, {
        authData: {
          refresh_token: SYNTHETIC_REFRESH_TOKEN,
        },
      })
    ).rejects.toMatchObject({
      name: "ExpiredAuthError",
    });

    // HTTP 401 on getAccessToken must surface actionable client error (not empty RefreshAuthError)
    nock(API_BASE_URL)
      .post("/api/auth/oauth2/token")
      .reply(401, { error: "invalid_client" });

    await expect(
      appTester(App.authentication!.oauth2Config.getAccessToken, {
        inputData: {
          code: "auth_code_synthetic_01",
          code_verifier: "verifier_synthetic_01",
          redirect_uri: "https://zapier.com/dashboard/auth/oauth/return/App123CLIAPI/",
        },
      })
    ).rejects.toThrow("Verify CLIENT_ID and CLIENT_SECRET");
  });

  it("tests auth via GET /v1/usage with humanized planTierLabel and survives offline stub inspection", async () => {
    nock(API_BASE_URL)
      .get("/v1/usage")
      .matchHeader("authorization", `Bearer ${SYNTHETIC_ACCESS_TOKEN}`)
      .reply(200, {
        data: {
          workspaceId: "ws_northstar",
          planTier: "selfHosted",
          accountsConnected: 6,
        },
      });

    nock(API_BASE_URL)
      .get("/v1/WorkspaceMembers/ws_northstar")
      .matchHeader("authorization", `Bearer ${SYNTHETIC_ACCESS_TOKEN}`)
      .reply(200, {
        name: "Northstar Studio",
        slug: "northstar",
      });

    const liveResult = await appTester(App.authentication!.test, {
      authData: { access_token: SYNTHETIC_ACCESS_TOKEN },
    });

    expect(liveResult).toStrictEqual({
      workspaceId: "ws_northstar",
      workspaceSlug: "northstar",
      workspaceName: "Northstar Studio",
      planTier: "selfHosted",
      planTierLabel: "Self-Hosted",
      accountsConnected: 6,
    });

    // Offline stub inspection (Auth Outside Zaps / getAuthTemplate): empty 200 payload
    nock(API_BASE_URL).get("/v1/usage").reply(200, {});
    const offlineResult = await appTester(App.authentication!.test, {
      authData: { access_token: SYNTHETIC_ACCESS_TOKEN },
    });
    expect(offlineResult).toStrictEqual({
      workspaceId: "",
      workspaceSlug: "",
      workspaceName: "",
      planTier: "",
      planTierLabel: "",
      accountsConnected: 0,
    });
  });
});

describe("middleware, error envelopes, and workspace helpers", () => {
  beforeEach(() => {
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });

  it("attaches Bearer token only to api.peal.social (never to S3 presigned URLs or OAuth token endpoint)", () => {
    expect(isPealApiUrl("https://api.peal.social/v1/usage")).toBe(true);
    expect(isPealApiUrl("https://api.peal.social.evil.example/v1/usage")).toBe(false);
    expect(isPealApiUrl("https://s3.eu-central-1.amazonaws.com/bucket/key")).toBe(false);

    const mockBundle = {
      authData: { access_token: SYNTHETIC_ACCESS_TOKEN },
      inputData: {},
      inputDataRaw: {},
      meta: {},
    } as Parameters<typeof includeBearerToken>[2];
    const mockZ = {} as Parameters<typeof includeBearerToken>[1];

    const pealReq = includeBearerToken(
      { url: "https://api.peal.social/v1/usage", headers: {} },
      mockZ,
      mockBundle
    );
    expect((pealReq as { headers?: Record<string, string> }).headers?.Authorization).toBe(
      `Bearer ${SYNTHETIC_ACCESS_TOKEN}`
    );
    expect(
      (pealReq as { headers?: Record<string, string> }).headers?.["x-peal-workspace-id"]
    ).toBeUndefined();

    const s3Req = includeBearerToken(
      { url: "https://s3.eu-central-1.amazonaws.com/bucket/object", headers: {} },
      mockZ,
      mockBundle
    );
    expect(
      (s3Req as { headers?: Record<string, string> }).headers?.Authorization
    ).toBeUndefined();

    const tokenReq = includeBearerToken(
      { url: "https://api.peal.social/api/auth/oauth2/token", headers: {} },
      mockZ,
      mockBundle
    );
    expect(
      (tokenReq as { headers?: Record<string, string> }).headers?.Authorization
    ).toBeUndefined();
  });

  it("parses all 5 Peal error envelopes and clamps Retry-After seconds", () => {
    // 1. REST canonical
    expect(
      parsePealErrorEnvelope(
        {
          _tag: "ApiForbiddenError",
          error: {
            code: "FORBIDDEN_SCOPE",
            message: "Missing workspace:publish scope.",
            hint: "Reconnect with workspace:publish.",
            retryable: false,
          },
        },
        403
      )
    ).toStrictEqual({
      code: "FORBIDDEN_SCOPE",
      message: "Missing workspace:publish scope. Reconnect with workspace:publish.",
    });

    // 2. Limiter
    expect(
      parsePealErrorEnvelope(
        {
          _tag: "RateLimited",
          code: "RATE_LIMITED",
          error: "Too many requests at once.",
        },
        429
      )
    ).toStrictEqual({
      code: "RATE_LIMITED",
      message: "Too many requests at once.",
    });

    // 3. Domain rejection
    expect(
      parsePealErrorEnvelope(
        { _tag: "HumanSessionRequired", action: "SchedulePost (YouTube)" },
        403
      )
    ).toMatchObject({
      code: "HumanSessionRequired",
    });

    // 3b. Strict-consistency DomainSyncError preserves actionable reason
    expect(
      parsePealErrorEnvelope(
        {
          commandName: "CreatePost",
          error: "DomainSyncError",
          reason: "Command committed, but workspace view projection timed out.",
        },
        422
      )
    ).toStrictEqual({
      code: "DomainSyncError",
      message: "Command committed, but workspace view projection timed out.",
    });

    // 4. 413 payload limit
    expect(
      parsePealErrorEnvelope(
        { error: "Request payload exceeds 2097152 byte limit" },
        413
      )
    ).toStrictEqual({
      code: "PAYLOAD_TOO_LARGE",
      message: "Request payload exceeds 2097152 byte limit",
    });

    // 5. OAuth2
    expect(
      parsePealErrorEnvelope(
        { error: "invalid_request", error_description: "pkce is required" },
        400
      )
    ).toStrictEqual({
      code: "invalid_request",
      message: "pkce is required",
    });

    expect(parseRetryAfterSeconds("12")).toBe(12);
    expect(parseRetryAfterSeconds("999")).toBe(300);
    expect(parseRetryAfterSeconds("0")).toBe(1);
    expect(parseRetryAfterSeconds(undefined)).toBe(5);
    expect(parseRetryAfterSeconds("invalid")).toBe(5);
  });

  it("maps 429 and 503 to ThrottledError and skips non-Peal and raw responses in afterResponse", async () => {
    nock(API_BASE_URL)
      .get("/v1/usage")
      .reply(
        429,
        {
          _tag: "RateLimited",
          code: "RATE_LIMITED",
          error: "Too many requests at once.",
        },
        { "Retry-After": "9" }
      );

    await expect(
      appTester(App.authentication!.test, {
        authData: { access_token: SYNTHETIC_ACCESS_TOKEN },
      })
    ).rejects.toMatchObject({
      name: "ThrottledError",
    });

    nock(API_BASE_URL)
      .get("/v1/usage")
      .reply(
        503,
        {
          _tag: "ServerBusy",
          code: "SERVER_BUSY",
          error: "Peal is busy right now.",
        },
        { "Retry-After": "5" }
      );

    await expect(
      appTester(App.authentication!.test, {
        authData: { access_token: SYNTHETIC_ACCESS_TOKEN },
      })
    ).rejects.toMatchObject({
      name: "ThrottledError",
    });

    // Non-Peal URL and raw: true responses pass through untouched
    const passthroughNonPeal = handlePealErrorResponse(
      {
        status: 403,
        request: { url: "https://s3.eu-central-1.amazonaws.com/bucket/key" },
        data: undefined,
        getHeader: () => undefined,
      } as unknown as Parameters<typeof handlePealErrorResponse>[0],
      {} as Parameters<typeof handlePealErrorResponse>[1],
      {} as Parameters<typeof handlePealErrorResponse>[2]
    );
    expect((passthroughNonPeal as { status: number }).status).toBe(403);

    const passthroughRaw = handlePealErrorResponse(
      {
        status: 500,
        request: { url: "https://api.peal.social/v1/usage", raw: true },
        data: undefined,
        getHeader: () => undefined,
      } as unknown as Parameters<typeof handlePealErrorResponse>[0],
      {} as Parameters<typeof handlePealErrorResponse>[1],
      {} as Parameters<typeof handlePealErrorResponse>[2]
    );
    expect((passthroughRaw as { status: number }).status).toBe(500);
  });

  it("builds verified Peal app deep-link URLs and resolves workspace context fallback", async () => {
    expect(buildAppUrl("northstar", { kind: "publish" })).toBe(
      "https://app.peal.social/northstar/publish"
    );
    expect(buildAppUrl("northstar", { kind: "publishPost", postId: "post_1" })).toBe(
      "https://app.peal.social/northstar/publish/post_1"
    );
    expect(buildAppUrl("northstar", { kind: "connections" })).toBe(
      "https://app.peal.social/northstar/settings/connections"
    );
    expect(buildAppUrl("northstar", { kind: "ads" })).toBe(
      "https://app.peal.social/northstar/ads"
    );

    nock(API_BASE_URL)
      .get("/v1/usage")
      .reply(200, { data: { workspaceId: "ws_fallback", planTier: "pro" } });

    const ctx = await appTester(
      (z, bundle) => resolveWorkspaceContext(z, bundle),
      { authData: { access_token: SYNTHETIC_ACCESS_TOKEN } }
    );
    expect(ctx.workspaceId).toBe("ws_fallback");
    expect(ctx.workspacePlanTier).toBe("pro");
  });
});
