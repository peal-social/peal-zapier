import type { Bundle, ZObject } from "zapier-platform-core";

import { API_BASE_URL, APP_BASE_URL, PLAN_TIER_LABELS } from "./constants.js";
import { parseOptionalString } from "./parsers.js";

export interface WorkspaceContext {
  readonly workspaceId: string;
  readonly workspaceSlug: string;
  readonly workspaceName: string;
  readonly workspacePlanTier: string;
}

export interface UsageEnvelope {
  readonly data?: {
    readonly workspaceId?: string;
    readonly planTier?: string;
    readonly accountsConnected?: number;
    readonly profilesCount?: number;
    readonly postsPublishedThisMonth?: number;
    readonly webhookEndpointsActive?: number;
    readonly dlqCount?: number;
  };
}

export interface WorkspaceMembersView {
  readonly erased?: boolean;
  readonly name?: string | null;
  readonly slug?: string | null;
  readonly timeZone?: string | null;
}

const RESERVED_WORKSPACE_SLUGS = new Set([
  "account",
  "api",
  "connect",
  "demo",
  "invite",
  "login",
  "oauth",
  "onboarding",
  "review",
  "signup",
]);

export function safeWorkspaceAddress(
  slug: string | null | undefined,
  workspaceId: string
): string {
  const clean = parseOptionalString(slug);
  if (!clean || RESERVED_WORKSPACE_SLUGS.has(clean.toLowerCase())) {
    return workspaceId;
  }
  return clean;
}

export function humanizePlanTier(planTier: string | undefined): string {
  if (!planTier) {
    return "Workspace";
  }
  return PLAN_TIER_LABELS[planTier] ?? planTier;
}

/**
 * Resolves the workspace context from persisted computed OAuth authData,
 * falling back to `GET /v1/usage` once if `workspaceId` is absent.
 */
export async function resolveWorkspaceContext(
  z: ZObject,
  bundle: Bundle
): Promise<WorkspaceContext> {
  const authWorkspaceId = parseOptionalString(bundle.authData.workspaceId);
  if (authWorkspaceId) {
    const slug = safeWorkspaceAddress(
      parseOptionalString(bundle.authData.workspaceSlug),
      authWorkspaceId
    );
    const name = parseOptionalString(bundle.authData.workspaceName) ?? slug;
    const planTier = parseOptionalString(bundle.authData.workspacePlanTier) ?? "free";
    return {
      workspaceId: authWorkspaceId,
      workspaceSlug: slug,
      workspaceName: name,
      workspacePlanTier: planTier,
    };
  }

  const usageRes = await z.request<UsageEnvelope>({
    method: "GET",
    url: `${API_BASE_URL}/v1/usage`,
  });

  const usage = usageRes.data?.data;
  const workspaceId = parseOptionalString(usage?.workspaceId);
  if (!workspaceId) {
    throw new z.errors.Error(
      "Unable to resolve Peal workspace ID from your connection. Please reconnect your Peal account.",
      "WORKSPACE_UNRESOLVED",
      401
    );
  }

  const planTier = parseOptionalString(usage?.planTier) ?? "free";
  return {
    workspaceId,
    workspaceSlug: workspaceId,
    workspaceName: workspaceId,
    workspacePlanTier: planTier,
  };
}

export type PealAppRoute =
  | { readonly kind: "publish" }
  | { readonly kind: "publishPost"; readonly postId: string }
  | { readonly kind: "media" }
  | { readonly kind: "connections" }
  | { readonly kind: "ads" }
  | { readonly kind: "analytics" };

/**
 * Builds canonical deep-link URLs matching verified routes in `packages/app/src/routes.ts`.
 */
export function buildAppUrl(workspaceSlugOrId: string, route: PealAppRoute): string {
  const ws = encodeURIComponent(workspaceSlugOrId);
  switch (route.kind) {
    case "publish":
      return `${APP_BASE_URL}/${ws}/publish`;
    case "publishPost":
      return `${APP_BASE_URL}/${ws}/publish/${encodeURIComponent(route.postId)}`;
    case "media":
      return `${APP_BASE_URL}/${ws}/media`;
    case "connections":
      return `${APP_BASE_URL}/${ws}/settings/connections`;
    case "ads":
      return `${APP_BASE_URL}/${ws}/ads`;
    case "analytics":
      return `${APP_BASE_URL}/${ws}/analytics`;
  }
}
