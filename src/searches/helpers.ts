import type { HttpResponse, ZObject } from "zapier-platform-core";

import {
  parsePealErrorEnvelope,
  parseRetryAfterSeconds,
} from "../lib/middleware.js";
import { truncateErrorMessage } from "../lib/parsers.js";
import { readDomainView } from "../lib/pealClient.js";

function extractZapierErrorStatus(err: unknown): number | undefined {
  if (!(err instanceof Error)) {
    return undefined;
  }
  if (err.name !== "AppError" && err.name !== "ResponseError") {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(err.message);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "status" in parsed &&
      typeof parsed.status === "number"
    ) {
      return parsed.status;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Reads a Peal Domain View, returning `null` on empty workspace or HTTP 404
 * while rethrowing authentication, throttling, and unexpected server errors.
 */
export async function readDomainViewOrNullOn404<TView>(
  z: ZObject,
  viewName: string,
  workspaceId: string
): Promise<TView | null> {
  try {
    return await readDomainView<TView>(z, viewName, workspaceId);
  } catch (err) {
    if (extractZapierErrorStatus(err) === 404) {
      return null;
    }
    throw err;
  }
}

/**
 * Maps non-404 error responses from `skipThrowForStatus: true` calls into the
 * same Zapier error classes used by `handlePealErrorResponse`.
 */
export function throwForUnexpectedStatus(
  z: ZObject,
  response: HttpResponse<unknown>
): void {
  if (response.status < 400 || response.status === 404) {
    return;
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
    const retryAfter = parseRetryAfterSeconds(
      response.getHeader("retry-after")
    );
    throw new z.errors.ThrottledError(message, retryAfter);
  }

  throw new z.errors.Error(message, parsed.code, response.status);
}
