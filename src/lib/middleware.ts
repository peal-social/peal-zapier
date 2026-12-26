import type {
  AfterResponseMiddleware,
  BeforeRequestMiddleware,
} from "zapier-platform-core";

import { API_ORIGIN } from "./constants.js";
import { parseOptionalString, truncateErrorMessage } from "./parsers.js";

const DEFAULT_RETRY_AFTER_SECONDS = 5;
const MIN_RETRY_AFTER_SECONDS = 1;
const MAX_RETRY_AFTER_SECONDS = 300;

export function isPealApiUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  try {
    return new URL(url).origin === API_ORIGIN;
  } catch {
    return false;
  }
}

function isOAuthTokenUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return (
      parsed.origin === API_ORIGIN &&
      parsed.pathname.startsWith("/api/auth/oauth2/token")
    );
  } catch {
    return false;
  }
}

/**
 * Injects the OAuth 2.1 Bearer token ONLY for `https://api.peal.social` requests
 * (excluding `/api/auth/oauth2/token`), never leaking credentials to presigned S3
 * upload URLs or external file URLs, and never sending `x-peal-workspace-id`.
 */
export const includeBearerToken: BeforeRequestMiddleware = (request, _z, bundle) => {
  if (!isPealApiUrl(request.url) || isOAuthTokenUrl(request.url)) {
    return request;
  }

  const headers = request.headers ?? {};
  const hasExplicitAuth = Object.keys(headers).some(
    (key) => key.toLowerCase() === "authorization"
  );
  const accessToken = parseOptionalString(bundle.authData.access_token);

  if (!hasExplicitAuth && accessToken) {
    request.headers = {
      ...headers,
      Authorization: `Bearer ${accessToken}`,
    };
  }
  return request;
};

/**
 * Sets `Accept: application/json` for Peal API requests when not already set.
 */
export const includeDefaultHeaders: BeforeRequestMiddleware = (request) => {
  if (!isPealApiUrl(request.url)) {
    return request;
  }
  const headers = request.headers ?? {};
  const hasAccept = Object.keys(headers).some(
    (key) => key.toLowerCase() === "accept"
  );
  if (!hasAccept) {
    request.headers = {
      ...headers,
      Accept: "application/json",
    };
  }
  return request;
};

export function parseRetryAfterSeconds(headerValue: string | undefined): number {
  if (!headerValue) {
    return DEFAULT_RETRY_AFTER_SECONDS;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/u.test(trimmed)) {
    const secs = Number.parseInt(trimmed, 10);
    return Math.min(
      MAX_RETRY_AFTER_SECONDS,
      Math.max(MIN_RETRY_AFTER_SECONDS, secs)
    );
  }
  const asDateMs = Date.parse(trimmed);
  if (!Number.isNaN(asDateMs)) {
    const deltaSecs = Math.ceil((asDateMs - Date.now()) / 1000);
    return Math.min(
      MAX_RETRY_AFTER_SECONDS,
      Math.max(MIN_RETRY_AFTER_SECONDS, deltaSecs)
    );
  }
  return DEFAULT_RETRY_AFTER_SECONDS;
}

interface ParsedPealError {
  readonly code: string;
  readonly message: string;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function formatDomainRejection(body: Record<string, unknown>): ParsedPealError | undefined {
  const tag = parseOptionalString(body._tag);
  if (!tag) {
    return undefined;
  }

  const reason =
    parseOptionalString(body.reason) ?? parseOptionalString(body.message);
  const action = parseOptionalString(body.action);
  const option = parseOptionalString(body.option);
  const platform = parseOptionalString(body.platform);

  switch (tag) {
    case "HumanSessionRequired": {
      if (action?.toLowerCase().includes("schedule") || action?.toLowerCase().includes("youtube")) {
        return {
          code: tag,
          message:
            "YouTube posts require human approval in Peal before scheduling. Submit for review, approve in Peal, then schedule.",
        };
      }
      return {
        code: tag,
        message: action
          ? `${action} requires an interactive human browser session in Peal.`
          : "This action requires an interactive human browser session in Peal.",
      };
    }
    case "NotSignedIn":
      return {
        code: tag,
        message: "Your Peal authentication token is invalid or expired.",
      };
    case "Forbidden":
      return {
        code: tag,
        message:
          reason ??
          "Your Peal connection lacks permission for this action. Check your workspace role and OAuth scopes.",
      };
    case "PostContentChanged":
      return {
        code: tag,
        message:
          reason ??
          "The post was modified since it was last read. Refresh the post revision and try again.",
      };
    case "PostOptionNotSent":
      return {
        code: tag,
        message:
          reason ??
          `Option "${option ?? "unknown"}" is not supported for ${platform ?? "this platform"} in Peal.`,
      };
    case "MediaFileMissing":
      return {
        code: tag,
        message:
          reason ??
          "Referenced media file was not found or has not finished uploading. Complete the media upload first.",
      };
    case "PostNotEditable":
      return {
        code: tag,
        message: "This post can no longer be edited because it is publishing, published, or cancelled.",
      };
    case "PostCannotSchedule":
      return {
        code: tag,
        message: "This post cannot be scheduled in its current state.",
      };
    case "PostNotFound":
      return {
        code: tag,
        message: "The specified post was not found in your Peal workspace.",
      };
    case "PostAlreadyExists":
      return {
        code: tag,
        message: "A post with this ID already exists in your Peal workspace.",
      };
    case "EmptyPostParts":
      return {
        code: tag,
        message: "A post must contain at least one text or media part.",
      };
    case "EmptyPostTargets":
      return {
        code: tag,
        message: "Select at least one connected social account to target.",
      };
    case "WorkspacePostsFull":
      return {
        code: tag,
        message:
          reason ??
          "Your Peal workspace open-posts buffer is full. Cancel or publish older drafts first.",
      };
    case "WorkspaceListFull":
      return {
        code: tag,
        message:
          reason ??
          "Your Peal workspace reached its open item limit for this resource.",
      };
    case "AdSpendCeilingExceeded":
      return {
        code: tag,
        message:
          "Proposed ad budget exceeds the ad account's configured daily or monthly spend ceiling.",
      };
    case "AdBudgetChangeLimitExceeded":
      return {
        code: tag,
        message:
          "Proposed budget change exceeds the ad account's 24-hour budget delta limit.",
      };
    case "AdAccountNotFound":
      return {
        code: tag,
        message: "The specified ad account was not found in your Peal workspace.",
      };
    case "ReviewBatchEmpty":
      return {
        code: tag,
        message: "A review batch must include at least one post.",
      };
    case "ShareLinkExpiryOutOfRange":
      return {
        code: tag,
        message: reason ?? "Review link expiry must be in the future and within 30 days.",
      };
    case "CommandIdReused":
      return {
        code: tag,
        message: "Idempotency conflict: commandId was already used with different input.",
      };
    case "ConsistencyTimeout":
      return {
        code: tag,
        message: "Peal read-your-writes consistency timed out. Please retry shortly.",
      };
    case "MediaCheckUnavailable":
      return {
        code: tag,
        message: reason ?? "Peal media storage check is temporarily unavailable. Retrying.",
      };
    default:
      return {
        code: tag,
        message: reason ?? `Peal rejected the request (${tag}).`,
      };
  }
}

/**
 * Parses all 5 Peal HTTP error envelopes:
 * 1. REST canonical `{ _tag: "Api*Error", error: { code, message, hint? } }`
 * 2. Limiter `{ _tag: "RateLimited"|"ServerBusy"|"RequestTimeout", code, error: string }`
 * 3. Domain rejection `{ _tag, reason?, action?, option? }`
 * 4. 413 payload limit `{ error: string }`
 * 5. OAuth 2.1 `{ error, error_description }`
 */
export function parsePealErrorEnvelope(
  data: unknown,
  status: number
): ParsedPealError {
  const body = asRecord(data);
  if (!body) {
    return {
      code: `HTTP_${String(status)}`,
      message: `Peal API returned HTTP ${String(status)}.`,
    };
  }

  // 1. REST canonical envelope: { _tag: "Api*Error", error: { code, message, hint? } }
  const nestedError = asRecord(body.error);
  if (nestedError) {
    const code = parseOptionalString(nestedError.code) ?? `HTTP_${String(status)}`;
    const message = parseOptionalString(nestedError.message);
    const hint = parseOptionalString(nestedError.hint);
    if (message) {
      const combined = hint && !message.includes(hint) ? `${message} ${hint}` : message;
      return { code, message: combined };
    }
  }

  // 2. Limiter envelope: { _tag, code, error: string }
  const topCode = parseOptionalString(body.code);
  const topErrorStr = parseOptionalString(body.error);
  if (topCode && topErrorStr) {
    return { code: topCode, message: topErrorStr };
  }

  // 5. OAuth 2.1 error: { error, error_description }
  const oauthDesc = parseOptionalString(body.error_description);
  if (topErrorStr && oauthDesc) {
    return { code: topErrorStr, message: oauthDesc };
  }

  // 3. Domain rejection envelope: { _tag, reason?, action?, option? }
  const domainErr = formatDomainRejection(body);
  if (domainErr) {
    return domainErr;
  }

  // 3b. Strict-consistency DomainSyncError: { commandName?, error: "DomainSyncError", reason: string }
  const topReason = parseOptionalString(body.reason);
  if (topErrorStr && topReason) {
    return {
      code: topErrorStr,
      message: topReason,
    };
  }

  // 4. 413 payload limit or generic string error: { error: string }
  if (topErrorStr) {
    return {
      code: status === 413 ? "PAYLOAD_TOO_LARGE" : `HTTP_${String(status)}`,
      message: topErrorStr,
    };
  }

  return {
    code: `HTTP_${String(status)}`,
    message: `Peal API returned HTTP ${String(status)}.`,
  };
}

/**
 * Global afterResponse middleware mapping Peal's 5 error envelopes into Zapier error classes
 * (`RefreshAuthError`, `ThrottledError`, `Error`) with <= 250-char messages.
 * Skips non-Peal URLs (e.g., S3 presigned PUTs, Zapier file downloads) and `raw: true` streams.
 */
export const handlePealErrorResponse: AfterResponseMiddleware = (response, z) => {
  if (
    response.status < 400 ||
    response.request?.skipThrowForStatus === true ||
    response.request?.raw === true ||
    !isPealApiUrl(response.request?.url)
  ) {
    return response;
  }

  const parsed = parsePealErrorEnvelope(response.data, response.status);
  const message = truncateErrorMessage(parsed.message);

  if (response.status === 401) {
    throw new z.errors.RefreshAuthError(message);
  }

  if (
    response.status === 429 ||
    response.status === 503 ||
    response.status === 408
  ) {
    const retryAfter = parseRetryAfterSeconds(response.getHeader("retry-after"));
    throw new z.errors.ThrottledError(message, retryAfter);
  }

  throw new z.errors.Error(message, parsed.code, response.status);
};
