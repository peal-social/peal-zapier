import { randomBytes } from "node:crypto";

import type { HttpResponse, ZObject } from "zapier-platform-core";

import { API_BASE_URL } from "./constants.js";

export interface CommandCommit {
  readonly stream: string;
  readonly version: number;
  readonly sig?: string | null;
}

export interface CommandReceipt<TReply = null> {
  readonly reply: TReply;
  readonly stream: string;
  readonly version: number;
  readonly sig?: string | null;
  readonly commits: readonly CommandCommit[];
}

export interface ConsistencyReadHint {
  readonly stream: string;
  readonly version: number;
  readonly sig?: string | null;
}

/**
 * Generates a Peal-compatible `OpaqueId` matching `^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`.
 */
export function generateOpaqueId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9_-]/gu, "");
  const safePrefix = /^[A-Za-z0-9]/u.test(cleanPrefix) ? cleanPrefix : `id_${cleanPrefix}`;
  return `${safePrefix}_${randomBytes(8).toString("hex")}`.slice(0, 128);
}

/**
 * Sends a Peal Domain Command (`POST /v1/<CommandName>`) with standard envelope
 * `{ commandId, consistency, input }`.
 */
export async function sendDomainCommand<TInput extends object, TReply = null>(
  z: ZObject,
  commandName: string,
  input: TInput,
  options?: {
    readonly commandId?: string;
    readonly consistency?: "strong" | "eventual";
  }
): Promise<CommandReceipt<TReply>> {
  const response = await z.request<CommandReceipt<TReply>>({
    method: "POST",
    url: `${API_BASE_URL}/v1/${commandName}`,
    body: {
      commandId: options?.commandId ?? generateOpaqueId(`cmd_${commandName.toLowerCase()}`),
      consistency: options?.consistency ?? "strong",
      input,
    },
  });
  return response.data;
}

/**
 * Reads a Peal Domain View (`GET /v1/<ViewName>/:workspaceId`), forwarding optional
 * read-your-writes consistency query params (`stream`, `version`, `sig`) and returning
 * `null` cleanly for empty workspaces.
 */
export async function readDomainView<TView>(
  z: ZObject,
  viewName: string,
  workspaceId: string,
  consistency?: ConsistencyReadHint
): Promise<TView | null> {
  const params: Record<string, string> = {};
  if (consistency) {
    params.stream = consistency.stream;
    params.version = String(consistency.version);
    if (consistency.sig) {
      params.sig = consistency.sig;
    }
  }

  const response = await z.request<TView | null>({
    method: "GET",
    url: `${API_BASE_URL}/v1/${viewName}/${encodeURIComponent(workspaceId)}`,
    params: Object.keys(params).length > 0 ? params : undefined,
  });
  return response.data ?? null;
}

/**
 * Sends a Peal REST API request under `https://api.peal.social/v1/...`.
 */
export async function pealRestRequest<TResponse>(
  z: ZObject,
  options: {
    readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    readonly path: string;
    readonly params?: Record<string, string>;
    readonly body?: unknown;
    readonly idempotencyKey?: string;
    readonly skipThrowForStatus?: boolean;
    readonly timeout?: number;
  }
): Promise<HttpResponse<TResponse>> {
  const headers: Record<string, string> = {};
  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  return z.request<TResponse>({
    method: options.method,
    url: `${API_BASE_URL}${options.path}`,
    params: options.params,
    body: options.body as string | object | undefined,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
    skipThrowForStatus: options.skipThrowForStatus,
    timeout: options.timeout,
  });
}
