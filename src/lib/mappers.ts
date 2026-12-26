import {
  AD_CHANGE_KIND_LABELS,
  AD_CHANGE_STATUS_LABELS,
  AD_NETWORK_LABELS,
  POST_STATUS_LABELS,
  SOCIAL_PLATFORM_LABELS,
  STRICT_SEPARATION_INVARIANT,
  type AdChangeKind,
  type AdChangeStatus,
  type AdNetwork,
  type PostStatus,
  type SocialPlatform,
} from "./constants.js";
import { parseOptionalString } from "./parsers.js";
import { buildAppUrl } from "./workspace.js";

// --- Raw Peal v2 API View & Resource Types (matched against contracts/openapi.json) ---

export interface PealConnectionSummary {
  readonly displayName: string;
  readonly handle: string;
  readonly platform: SocialPlatform;
  readonly loginKind?: string | null;
  readonly profileId?: string;
  readonly paused?: boolean;
  readonly status: "active" | "expiringSoon" | "needsReconnect" | "disconnected";
  readonly tokenExpiresAt?: string | null;
  readonly xAnalyticsOptIn: boolean;
}

export interface WorkspaceConnectionsView {
  readonly connections: Readonly<Record<string, PealConnectionSummary>>;
  readonly connectLinks?: Readonly<Record<string, unknown>>;
}

export interface PealPostTargetSummary {
  readonly targetId: string;
  readonly socialAccountId: string;
  readonly platform: SocialPlatform;
  readonly status?: "pending" | "published" | "failed" | "unconfirmed" | "cancelled";
  readonly options?: Record<string, unknown>;
  readonly firstComment?: string;
  readonly overrideParts?: readonly PealPostPartSummary[];
}

export interface PealPostPartSummary {
  readonly text: string;
  readonly mediaIds: readonly string[];
  readonly altTextByMediaId?: Readonly<Record<string, string>>;
}

export interface PealPostSummary {
  readonly status: PostStatus;
  readonly previewText: string;
  readonly partCount: number;
  readonly parts?: readonly PealPostPartSummary[];
  readonly targetCount: number;
  readonly targets?: readonly PealPostTargetSummary[];
  readonly scheduledAt?: string | null;
  readonly publishedAt?: string | null;
  readonly timeZone?: string | null;
  readonly revision?: number;
  readonly title?: string;
}

export interface WorkspacePostsView {
  readonly posts: Readonly<Record<string, PealPostSummary>>;
}

export interface PealReviewBatchSummary {
  readonly title: string;
  readonly expiresAt: string;
  readonly postCount: number;
  readonly decidedCount: number;
  readonly status: "open" | "completed" | "revoked";
  readonly answeredRevisions?: Readonly<Record<string, number>>;
}

export interface WorkspaceReviewsView {
  readonly batches: Readonly<Record<string, PealReviewBatchSummary>>;
}

export interface PealAdAccountSummary {
  readonly displayName: string;
  readonly externalAccountId?: string;
  readonly network: AdNetwork;
  readonly currency?: string;
  readonly status: "connectedReadOnly" | "writesApproved" | "paused" | "disconnected";
  readonly ceiling?: {
    readonly currency: string;
    readonly dailyBudgetCapCents: number;
    readonly monthlySpendCeilingCents: number;
  };
}

export interface PealAdProposalSummary {
  readonly adAccountId: string;
  readonly network: AdNetwork;
  readonly kind: AdChangeKind;
  readonly targetRef?: string;
  readonly campaignId?: string | null;
  readonly field: string;
  readonly currentValue: string;
  readonly proposedValue: string;
  readonly rationale: string;
  readonly status: AdChangeStatus;
  readonly estimatedDailySpendDeltaCents?: number;
  readonly currentDailyBudgetCents?: number | null;
  readonly proposedDailyBudgetCents?: number | null;
  readonly approvedBy?: string | null;
  readonly liveVerifiedValue?: string | null;
  readonly failureReason?: string | null;
}

export interface WorkspaceAdsView {
  readonly accounts: Readonly<Record<string, PealAdAccountSummary>>;
  readonly proposals: Readonly<Record<string, PealAdProposalSummary>>;
}

export interface PealOrganicPostAnalyticsRow {
  readonly postId?: string | null;
  readonly platform: SocialPlatform;
  readonly socialAccountId?: string;
  readonly source: "peal" | "native";
  readonly impressions: number;
  readonly views: number;
  readonly likes: number;
  readonly comments: number;
  readonly shares: number;
  readonly saves: number;
  readonly syncedAt?: string;
}

export interface WorkspaceOrganicAnalyticsView {
  readonly organicPosts: Readonly<Record<string, PealOrganicPostAnalyticsRow>>;
}

export interface PealProfile {
  readonly id: string;
  readonly organizationId: string;
  readonly externalId: string;
  readonly displayName: string;
  readonly timeZone: string;
  readonly metadata: Readonly<Record<string, string>>;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ProfilesListEnvelope {
  readonly data: readonly PealProfile[];
  readonly pagination: {
    readonly hasMore: boolean;
    readonly nextCursor: string | null;
  };
}

// --- Timestamp & Deduplication Helpers ---

/**
 * Normalizes a non-empty timestamp string into an ISO-8601 UTC string with timezone
 * offset (`...Z`), satisfying Zapier checks D023 and T003. Returns `undefined` if
 * null, empty, or invalid (never returns `""`).
 */
export function normalizeIsoDateTime(value: string | null | undefined): string | undefined {
  const trimmed = parseOptionalString(value);
  if (!trimmed) {
    return undefined;
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }
  return date.toISOString();
}

/**
 * Computes a deterministic signature of `answeredRevisions` so re-reviewing an edited
 * post (where `decidedCount` does not increment) still produces a distinct dedupe ID.
 */
export function computeAnsweredRevisionsSignature(
  answeredRevisions: Readonly<Record<string, number>> | undefined
): string {
  if (!answeredRevisions) {
    return "none";
  }
  const entries = Object.entries(answeredRevisions).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  if (entries.length === 0) {
    return "none";
  }
  return entries.map(([postId, rev]) => `${postId}@${String(rev)}`).join(",");
}

// --- Canonical Zapier Output Mappers ---
// Guarantee: every key in static `sample` is ALWAYS present and non-null in live output (T004),
// while nullable fields are omitted when absent and declared `required: false` in `outputFields`.

export interface MappedPost {
  readonly id: string;
  readonly post_id: string;
  readonly status: PostStatus;
  readonly status_label: string;
  readonly title: string;
  readonly preview_text: string;
  readonly part_count: number;
  readonly target_count: number;
  readonly platforms: readonly SocialPlatform[];
  readonly target_account_ids: readonly string[];
  readonly revision: number;
  readonly app_url: string;
  readonly scheduled_at?: string;
  readonly published_at?: string;
  readonly time_zone?: string;
}

export function mapPostSummary(
  postId: string,
  summary: PealPostSummary,
  workspaceSlug: string,
  dedupeId?: string
): MappedPost {
  const targets = summary.targets ?? [];
  const platforms = Array.from(new Set(targets.map((t) => t.platform)));
  const targetAccountIds = Array.from(new Set(targets.map((t) => t.socialAccountId)));

  const scheduledAt = normalizeIsoDateTime(summary.scheduledAt);
  const publishedAt = normalizeIsoDateTime(summary.publishedAt);
  const timeZone = parseOptionalString(summary.timeZone);

  return {
    id: dedupeId ?? postId,
    post_id: postId,
    status: summary.status,
    status_label: POST_STATUS_LABELS[summary.status] ?? summary.status,
    title: summary.title ?? "",
    preview_text: summary.previewText,
    part_count: summary.partCount,
    target_count: summary.targetCount,
    platforms,
    target_account_ids: targetAccountIds,
    revision: summary.revision ?? 0,
    app_url: buildAppUrl(workspaceSlug, { kind: "publishPost", postId }),
    ...(scheduledAt !== undefined ? { scheduled_at: scheduledAt } : {}),
    ...(publishedAt !== undefined ? { published_at: publishedAt } : {}),
    ...(timeZone !== undefined ? { time_zone: timeZone } : {}),
  };
}

export interface MappedReviewBatch {
  readonly id: string;
  readonly review_batch_id: string;
  readonly title: string;
  readonly status: "open" | "completed" | "revoked";
  readonly post_count: number;
  readonly decided_count: number;
  readonly expires_at: string;
  readonly app_url: string;
  readonly review_url?: string;
}

export function mapReviewBatch(
  reviewBatchId: string,
  batch: PealReviewBatchSummary,
  workspaceSlug: string,
  options?: {
    readonly dedupeId?: string;
    readonly reviewUrl?: string;
  }
): MappedReviewBatch {
  const expiresAt =
    normalizeIsoDateTime(batch.expiresAt) ?? new Date(0).toISOString();
  const reviewUrl = parseOptionalString(options?.reviewUrl);

  return {
    id: options?.dedupeId ?? reviewBatchId,
    review_batch_id: reviewBatchId,
    title: batch.title,
    status: batch.status,
    post_count: batch.postCount,
    decided_count: batch.decidedCount,
    expires_at: expiresAt,
    app_url: buildAppUrl(workspaceSlug, { kind: "publish" }),
    ...(reviewUrl !== undefined ? { review_url: reviewUrl } : {}),
  };
}

export interface MappedSocialAccount {
  readonly id: string;
  readonly social_account_id: string;
  readonly display_name: string;
  readonly handle: string;
  readonly platform: SocialPlatform;
  readonly platform_label: string;
  readonly status: "active" | "expiringSoon" | "needsReconnect" | "disconnected";
  readonly paused: boolean;
  readonly x_analytics_opt_in: boolean;
  readonly app_url: string;
  readonly profile_id?: string;
  readonly login_kind?: string;
  readonly token_expires_at?: string;
}

export function mapSocialAccount(
  socialAccountId: string,
  conn: PealConnectionSummary,
  workspaceSlug: string,
  dedupeId?: string
): MappedSocialAccount {
  const profileId = parseOptionalString(conn.profileId);
  const loginKind = parseOptionalString(conn.loginKind);
  const tokenExpiresAt = normalizeIsoDateTime(conn.tokenExpiresAt);

  return {
    id: dedupeId ?? socialAccountId,
    social_account_id: socialAccountId,
    display_name: conn.displayName,
    handle: conn.handle,
    platform: conn.platform,
    platform_label: SOCIAL_PLATFORM_LABELS[conn.platform] ?? conn.platform,
    status: conn.status,
    paused: Boolean(conn.paused),
    x_analytics_opt_in: Boolean(conn.xAnalyticsOptIn),
    app_url: buildAppUrl(workspaceSlug, { kind: "connections" }),
    ...(profileId !== undefined ? { profile_id: profileId } : {}),
    ...(loginKind !== undefined ? { login_kind: loginKind } : {}),
    ...(tokenExpiresAt !== undefined ? { token_expires_at: tokenExpiresAt } : {}),
  };
}

export interface MappedAdProposal {
  readonly id: string;
  readonly proposal_id: string;
  readonly ad_account_id: string;
  readonly ad_account_name: string;
  readonly network: AdNetwork;
  readonly network_label: string;
  readonly currency: string;
  readonly kind: AdChangeKind;
  readonly kind_label: string;
  readonly field: string;
  readonly current_value: string;
  readonly proposed_value: string;
  readonly rationale: string;
  readonly status: AdChangeStatus;
  readonly status_label: string;
  readonly estimated_daily_spend_delta_minor_units: number;
  readonly app_url: string;
  readonly target_ref?: string;
  readonly campaign_id?: string;
  readonly approved_by?: string;
  readonly current_daily_budget_minor_units?: number;
  readonly proposed_daily_budget_minor_units?: number;
  readonly live_verified_value?: string;
  readonly failure_reason?: string;
}

export function mapAdProposal(
  proposalId: string,
  proposal: PealAdProposalSummary,
  account: PealAdAccountSummary | undefined,
  workspaceSlug: string,
  dedupeId?: string
): MappedAdProposal {
  const currency = account?.currency ?? account?.ceiling?.currency ?? "USD";
  const adAccountName = account?.displayName ?? proposal.adAccountId;
  const targetRef = parseOptionalString(proposal.targetRef);
  const campaignId = parseOptionalString(proposal.campaignId);
  const approvedBy = parseOptionalString(proposal.approvedBy);
  const liveVerifiedValue = parseOptionalString(proposal.liveVerifiedValue);
  const failureReason = parseOptionalString(proposal.failureReason);

  return {
    id: dedupeId ?? proposalId,
    proposal_id: proposalId,
    ad_account_id: proposal.adAccountId,
    ad_account_name: adAccountName,
    network: proposal.network,
    network_label: AD_NETWORK_LABELS[proposal.network] ?? proposal.network,
    currency,
    kind: proposal.kind,
    kind_label: AD_CHANGE_KIND_LABELS[proposal.kind] ?? proposal.kind,
    field: proposal.field,
    current_value: proposal.currentValue,
    proposed_value: proposal.proposedValue,
    rationale: proposal.rationale,
    status: proposal.status,
    status_label: AD_CHANGE_STATUS_LABELS[proposal.status] ?? proposal.status,
    estimated_daily_spend_delta_minor_units:
      proposal.estimatedDailySpendDeltaCents ?? 0,
    app_url: buildAppUrl(workspaceSlug, { kind: "ads" }),
    ...(targetRef !== undefined ? { target_ref: targetRef } : {}),
    ...(campaignId !== undefined ? { campaign_id: campaignId } : {}),
    ...(approvedBy !== undefined ? { approved_by: approvedBy } : {}),
    ...(typeof proposal.currentDailyBudgetCents === "number"
      ? { current_daily_budget_minor_units: proposal.currentDailyBudgetCents }
      : {}),
    ...(typeof proposal.proposedDailyBudgetCents === "number"
      ? { proposed_daily_budget_minor_units: proposal.proposedDailyBudgetCents }
      : {}),
    ...(liveVerifiedValue !== undefined
      ? { live_verified_value: liveVerifiedValue }
      : {}),
    ...(failureReason !== undefined ? { failure_reason: failureReason } : {}),
  };
}

export interface MappedOrganicAnalytics {
  readonly id: string;
  readonly row_key: string;
  readonly platform: SocialPlatform;
  readonly platform_label: string;
  readonly source: "peal" | "native";
  readonly impressions: number;
  readonly views: number;
  readonly likes: number;
  readonly comments: number;
  readonly shares: number;
  readonly saves: number;
  readonly strict_separation_invariant: typeof STRICT_SEPARATION_INVARIANT;
  readonly app_url: string;
  readonly post_id?: string;
  readonly social_account_id?: string;
  readonly synced_at?: string;
}

export function mapOrganicAnalyticsRow(
  rowKey: string,
  row: PealOrganicPostAnalyticsRow,
  workspaceSlug: string
): MappedOrganicAnalytics {
  const syncedAt = normalizeIsoDateTime(row.syncedAt);
  const postId = parseOptionalString(row.postId);
  const socialAccountId = parseOptionalString(row.socialAccountId);
  const dedupeId = `${rowKey}:${syncedAt ?? "initial"}`;

  return {
    id: dedupeId,
    row_key: rowKey,
    platform: row.platform,
    platform_label: SOCIAL_PLATFORM_LABELS[row.platform] ?? row.platform,
    source: row.source,
    impressions: row.impressions,
    views: row.views,
    likes: row.likes,
    comments: row.comments,
    shares: row.shares,
    saves: row.saves,
    strict_separation_invariant: STRICT_SEPARATION_INVARIANT,
    app_url: buildAppUrl(workspaceSlug, { kind: "analytics" }),
    ...(postId !== undefined ? { post_id: postId } : {}),
    ...(socialAccountId !== undefined ? { social_account_id: socialAccountId } : {}),
    ...(syncedAt !== undefined ? { synced_at: syncedAt } : {}),
  };
}

export interface MappedProfile {
  readonly id: string;
  readonly profile_id: string;
  readonly external_id: string;
  readonly display_name: string;
  readonly time_zone: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly metadata: Readonly<Record<string, string>>;
  readonly app_url: string;
}

export function mapProfile(
  profile: PealProfile,
  workspaceSlug: string
): MappedProfile {
  return {
    id: profile.id,
    profile_id: profile.id,
    external_id: profile.externalId,
    display_name: profile.displayName,
    time_zone: profile.timeZone,
    created_at:
      normalizeIsoDateTime(profile.createdAt) ?? new Date(0).toISOString(),
    updated_at:
      normalizeIsoDateTime(profile.updatedAt) ?? new Date(0).toISOString(),
    metadata: profile.metadata ?? {},
    app_url: buildAppUrl(workspaceSlug, { kind: "connections" }),
  };
}
