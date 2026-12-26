import type { PlainOutputField } from "zapier-platform-core";

import type {
  MappedAdProposal,
  MappedPost,
  MappedProfile,
  MappedReviewBatch,
} from "./mappers.js";

// Static samples contain ONLY universally present, non-null keys (T004),
// ISO-8601 UTC date-times (D023/T003), and strict outputFields type parity (D024/T005).

export const POST_OUTPUT_FIELDS: PlainOutputField[] = [
  { key: "id", label: "ID", type: "string", required: true },
  { key: "post_id", label: "Post ID", type: "string", required: true },
  { key: "status", label: "Status", type: "string", required: true },
  { key: "status_label", label: "Status Label", type: "string", required: true },
  { key: "title", label: "Title", type: "string", required: true },
  { key: "preview_text", label: "Preview Text", type: "string", required: true },
  { key: "part_count", label: "Part Count", type: "integer", required: true },
  { key: "target_count", label: "Target Count", type: "integer", required: true },
  { key: "platforms", label: "Platforms", type: "string", list: true, required: true },
  {
    key: "target_account_ids",
    label: "Target Account IDs",
    type: "string",
    list: true,
    required: true,
  },
  { key: "revision", label: "Revision", type: "integer", required: true },
  { key: "app_url", label: "App URL", type: "string", required: true },
  { key: "scheduled_at", label: "Scheduled At", type: "datetime", required: false },
  { key: "published_at", label: "Published At", type: "datetime", required: false },
  { key: "time_zone", label: "Time Zone", type: "string", required: false },
];

export const POST_SAMPLE: Record<string, unknown> = {
  id: "post_winter_launch",
  post_id: "post_winter_launch",
  status: "draft",
  status_label: "Draft",
  title: "Winter Launch Announcement",
  preview_text: "Our winter collection goes live next Tuesday.",
  part_count: 1,
  target_count: 1,
  platforms: ["linkedin"],
  target_account_ids: ["sa_northstar_li"],
  revision: 0,
  app_url: "https://app.peal.social/northstar/publish/post_winter_launch",
} satisfies Omit<MappedPost, "scheduled_at" | "published_at" | "time_zone">;

export const REVIEW_BATCH_OUTPUT_FIELDS: PlainOutputField[] = [
  { key: "id", label: "ID", type: "string", required: true },
  {
    key: "review_batch_id",
    label: "Review Batch ID",
    type: "string",
    required: true,
  },
  { key: "title", label: "Title", type: "string", required: true },
  { key: "status", label: "Status", type: "string", required: true },
  { key: "post_count", label: "Post Count", type: "integer", required: true },
  { key: "decided_count", label: "Decided Count", type: "integer", required: true },
  { key: "expires_at", label: "Expires At", type: "datetime", required: true },
  { key: "app_url", label: "App URL", type: "string", required: true },
  { key: "review_url", label: "Review URL", type: "string", required: false },
];

export const REVIEW_BATCH_SAMPLE: Record<string, unknown> = {
  id: "rb_winter_campaign",
  review_batch_id: "rb_winter_campaign",
  title: "Winter Campaign Sign-Off",
  status: "open",
  post_count: 2,
  decided_count: 0,
  expires_at: "2026-12-30T15:00:00.000Z",
  app_url: "https://app.peal.social/northstar/publish",
} satisfies Omit<MappedReviewBatch, "review_url">;

export const PROFILE_OUTPUT_FIELDS: PlainOutputField[] = [
  { key: "id", label: "ID", type: "string", required: true },
  { key: "profile_id", label: "Profile ID", type: "string", required: true },
  { key: "external_id", label: "External Key", type: "string", required: true },
  { key: "display_name", label: "Display Name", type: "string", required: true },
  { key: "time_zone", label: "Time Zone", type: "string", required: true },
  { key: "created_at", label: "Created At", type: "datetime", required: true },
  { key: "updated_at", label: "Updated At", type: "datetime", required: true },
  { key: "app_url", label: "App URL", type: "string", required: true },
];

export const PROFILE_SAMPLE: Record<string, unknown> = {
  id: "prof_acme_01",
  profile_id: "prof_acme_01",
  external_id: "cust_acme",
  display_name: "Acme Brand",
  time_zone: "America/New_York",
  created_at: "2026-12-01T10:00:00.000Z",
  updated_at: "2026-12-26T10:00:00.000Z",
  app_url: "https://app.peal.social/northstar/settings/connections",
} satisfies Omit<MappedProfile, "metadata">;

export const AD_PROPOSAL_OUTPUT_FIELDS: PlainOutputField[] = [
  { key: "id", label: "ID", type: "string", required: true },
  { key: "proposal_id", label: "Proposal ID", type: "string", required: true },
  { key: "ad_account_id", label: "Ad Account ID", type: "string", required: true },
  {
    key: "ad_account_name",
    label: "Ad Account Name",
    type: "string",
    required: true,
  },
  { key: "network", label: "Network", type: "string", required: true },
  { key: "network_label", label: "Network Label", type: "string", required: true },
  { key: "currency", label: "Currency", type: "string", required: true },
  { key: "kind", label: "Change Kind", type: "string", required: true },
  { key: "kind_label", label: "Change Kind Label", type: "string", required: true },
  { key: "field", label: "Field", type: "string", required: true },
  { key: "current_value", label: "Current Value", type: "string", required: true },
  { key: "proposed_value", label: "Proposed Value", type: "string", required: true },
  { key: "rationale", label: "Rationale", type: "string", required: true },
  { key: "status", label: "Status", type: "string", required: true },
  { key: "status_label", label: "Status Label", type: "string", required: true },
  {
    key: "estimated_daily_spend_delta_minor_units",
    label: "Estimated Daily Spend Delta (Minor Units)",
    type: "integer",
    required: true,
  },
  { key: "app_url", label: "App URL", type: "string", required: true },
  { key: "target_ref", label: "Target Reference", type: "string", required: false },
  { key: "campaign_id", label: "Campaign ID", type: "string", required: false },
  { key: "approved_by", label: "Approved By", type: "string", required: false },
  {
    key: "current_daily_budget_minor_units",
    label: "Current Daily Budget (Minor Units)",
    type: "integer",
    required: false,
  },
  {
    key: "proposed_daily_budget_minor_units",
    label: "Proposed Daily Budget (Minor Units)",
    type: "integer",
    required: false,
  },
  {
    key: "live_verified_value",
    label: "Live Verified Value",
    type: "string",
    required: false,
  },
  {
    key: "failure_reason",
    label: "Failure Reason",
    type: "string",
    required: false,
  },
];

export const AD_PROPOSAL_SAMPLE: Record<string, unknown> = {
  id: "prop_budget_01",
  proposal_id: "prop_budget_01",
  ad_account_id: "ad_meta_northstar",
  ad_account_name: "Northstar Main",
  network: "meta",
  network_label: "Meta Ads",
  currency: "USD",
  kind: "updateBudget",
  kind_label: "Update Budget",
  field: "daily_budget",
  current_value: "5000",
  proposed_value: "6500",
  rationale: "ROAS exceeded 4.2x over the last 7 days.",
  status: "pendingApproval",
  status_label: "Pending Approval",
  estimated_daily_spend_delta_minor_units: 1500,
  app_url: "https://app.peal.social/northstar/ads",
} satisfies Omit<
  MappedAdProposal,
  | "target_ref"
  | "campaign_id"
  | "approved_by"
  | "current_daily_budget_minor_units"
  | "proposed_daily_budget_minor_units"
  | "live_verified_value"
  | "failure_reason"
>;
