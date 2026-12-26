export const API_BASE_URL = "https://api.peal.social" as const;
export const API_ORIGIN = "https://api.peal.social" as const;
export const APP_BASE_URL = "https://app.peal.social" as const;
export const MARKETING_HOMEPAGE_URL = "https://peal.social" as const;
export const BRAND_PRIMARY_COLOR = "#415eee" as const;

export const OAUTH_AUTHORIZE_URL = `${API_BASE_URL}/api/auth/oauth2/authorize` as const;
export const OAUTH_TOKEN_URL = `${API_BASE_URL}/api/auth/oauth2/token` as const;

export const OAUTH_SCOPES = [
  "openid",
  "offline_access",
  "workspace:read",
  "workspace:write",
  "workspace:publish",
  "ads:read",
  "ads:propose",
] as const;

export const OAUTH_SCOPE_STRING = OAUTH_SCOPES.join(" ");

export const SOCIAL_PLATFORMS = [
  "linkedin",
  "x",
  "instagram",
  "facebook",
  "tiktok",
  "youtube",
  "threads",
  "bluesky",
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const SOCIAL_PLATFORM_LABELS: Readonly<Record<SocialPlatform, string>> = {
  linkedin: "LinkedIn",
  x: "X",
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  threads: "Threads",
  bluesky: "Bluesky",
};

export const AD_NETWORKS = ["meta", "google", "tiktok", "x"] as const;
export type AdNetwork = (typeof AD_NETWORKS)[number];

export const AD_NETWORK_LABELS: Readonly<Record<AdNetwork, string>> = {
  meta: "Meta Ads",
  google: "Google Ads",
  tiktok: "TikTok Ads",
  x: "X Ads",
};

export const MEDIA_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
  "application/pdf",
] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

export const MEDIA_TYPE_LABELS: Readonly<Record<MediaType, string>> = {
  "image/jpeg": "JPEG Image (image/jpeg)",
  "image/png": "PNG Image (image/png)",
  "image/webp": "WebP Image (image/webp)",
  "image/gif": "GIF Image (image/gif)",
  "video/mp4": "MP4 Video (video/mp4)",
  "video/quicktime": "QuickTime Video (video/quicktime)",
  "application/pdf": "PDF Document (application/pdf)",
};

export const POST_STATUSES = [
  "draft",
  "inReview",
  "approved",
  "scheduled",
  "publishing",
  "published",
  "partialFailure",
  "failed",
  "unconfirmed",
  "cancelled",
] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

export const POST_STATUS_LABELS: Readonly<Record<PostStatus, string>> = {
  draft: "Draft",
  inReview: "In Review",
  approved: "Approved",
  scheduled: "Scheduled",
  publishing: "Publishing",
  published: "Published",
  partialFailure: "Partial Failure",
  failed: "Failed",
  unconfirmed: "Unconfirmed",
  cancelled: "Cancelled",
};

export const AD_CHANGE_KINDS = [
  "pauseCampaign",
  "resumeCampaign",
  "updateBudget",
  "createPausedCampaign",
  "boostOrganicPost",
  "addNegativeKeyword",
] as const;
export type AdChangeKind = (typeof AD_CHANGE_KINDS)[number];

export const AD_CHANGE_KIND_LABELS: Readonly<Record<AdChangeKind, string>> = {
  pauseCampaign: "Pause Campaign",
  resumeCampaign: "Resume Campaign",
  updateBudget: "Update Budget",
  createPausedCampaign: "Create Paused Campaign",
  boostOrganicPost: "Boost Organic Post",
  addNegativeKeyword: "Add Negative Keyword",
};

export const AD_CHANGE_STATUSES = [
  "pendingApproval",
  "approved",
  "executing",
  "verified",
  "failed",
  "rejected",
  "rolledBack",
] as const;
export type AdChangeStatus = (typeof AD_CHANGE_STATUSES)[number];

export const AD_CHANGE_STATUS_LABELS: Readonly<Record<AdChangeStatus, string>> = {
  pendingApproval: "Pending Approval",
  approved: "Approved",
  executing: "Executing",
  verified: "Verified",
  failed: "Failed",
  rejected: "Rejected",
  rolledBack: "Rolled Back",
};

export const PLAN_TIER_LABELS: Readonly<Record<string, string>> = {
  free: "Free",
  pro: "Pro",
  agency: "Agency",
  scale: "Scale",
  selfHosted: "Self-Hosted",
};

export const STRICT_SEPARATION_INVARIANT = "organic_and_paid_never_blended" as const;
export const MAX_ZAPIER_ERROR_CHARS = 250;
export const MAX_POLL_ITEMS = 100;
export const MAX_STATUS_POLL_ITEMS = 500;
export const MAX_SAMPLE_ITEMS = 3;
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024; // 50 MiB (Peal limit)
export const MAX_LAMBDA_MEDIA_BYTES = 80 * 1024 * 1024; // 80 MiB (safe Lambda ceiling below 90 MiB multipart / 100 MiB OOM)
