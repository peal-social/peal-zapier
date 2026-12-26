import {
  defineCreate,
  defineInputFields,
  type CreatePerform,
  type PlainOutputField,
} from "zapier-platform-core";

import { MEDIA_TYPE_LABELS } from "../lib/constants.js";
import { ingestMediaFromUrl, uploadFileToPeal } from "../lib/media.js";
import { parseOptionalString } from "../lib/parsers.js";
import { buildAppUrl, resolveWorkspaceContext } from "../lib/workspace.js";

const inputFields = defineInputFields([
  {
    key: "file",
    label: "File",
    type: "file",
    required: false,
    helpText:
      "Direct file upload (images up to 50 MiB, videos or PDFs up to 80 MiB). Provide either File or Source URL.",
  },
  {
    key: "source_url",
    label: "Source URL",
    type: "string",
    required: false,
    helpText:
      "Public HTTPS URL of an image, video, or PDF (up to 100 MiB), for example `https://example.com/photo.jpg`. Provide either File or Source URL.",
  },
  {
    key: "file_name",
    label: "File Name",
    type: "string",
    required: false,
    helpText: "Optional file name (1 to 256 characters) overriding the detected name.",
  },
  {
    key: "mime_type",
    label: "MIME Type",
    type: "string",
    required: false,
    choices: MEDIA_TYPE_LABELS,
  },
  {
    key: "profile_id",
    label: "Profile",
    type: "string",
    dynamic: "list_profiles.id.label",
    search: "find_profile.profile_id",
    required: false,
    helpText: "Optional customer profile to associate with this media asset.",
  },
]);

const outputFields: PlainOutputField[] = [
  { key: "id", label: "ID", type: "string", required: true },
  { key: "media_id", label: "Media ID", type: "string", required: true },
  { key: "object_key", label: "Object Key", type: "string", required: true },
  { key: "public_url", label: "Public URL", type: "string", required: true },
  { key: "status", label: "Status", type: "string", required: true },
  { key: "file_name", label: "File Name", type: "string", required: true },
  { key: "mime_type", label: "MIME Type", type: "string", required: true },
  { key: "app_url", label: "App URL", type: "string", required: true },
];

const sample: Record<string, unknown> = {
  id: "med_winter_hero_01",
  media_id: "med_winter_hero_01",
  object_key: "ws_northstar/media/med_winter_hero_01/hero.jpg",
  public_url: "https://cdn.peal.social/ws_northstar/media/med_winter_hero_01/hero.jpg",
  status: "ready",
  file_name: "hero.jpg",
  mime_type: "image/jpeg",
  app_url: "https://app.peal.social/northstar/media",
};

const perform = (async (z, bundle) => {
  const ctx = await resolveWorkspaceContext(z, bundle);
  const input = bundle.inputData as Record<string, unknown>;

  const fileUrl = parseOptionalString(input.file);
  const sourceUrl = parseOptionalString(input.source_url);

  if (!fileUrl && !sourceUrl) {
    throw new z.errors.Error(
      "Provide either a File or a public HTTPS Source URL to upload.",
      "MEDIA_INPUT_REQUIRED",
      400
    );
  }

  const fileName = parseOptionalString(input.file_name);
  const mimeType = parseOptionalString(input.mime_type);
  const profileId = parseOptionalString(input.profile_id);

  const asset = fileUrl
    ? await uploadFileToPeal(z, { fileUrl, fileName, mimeType, profileId })
    : await ingestMediaFromUrl(z, {
        sourceUrl: sourceUrl!,
        fileName,
        mimeType,
        profileId,
      });

  return {
    id: asset.mediaId,
    media_id: asset.mediaId,
    object_key: asset.objectKey,
    public_url: asset.publicUrl,
    status: asset.status,
    file_name: asset.fileName,
    mime_type: asset.mimeType,
    app_url: buildAppUrl(ctx.workspaceSlug, { kind: "media" }),
  };
}) satisfies CreatePerform<typeof inputFields>;

export default defineCreate({
  key: "upload_media",
  noun: "Media Asset",
  display: {
    label: "Upload Media",
    description:
      "Uploads an image, video, or PDF file or public HTTPS URL to media storage.",
  },
  operation: {
    inputFields,
    perform,
    sample,
    outputFields,
  },
});
