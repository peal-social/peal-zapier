import type { ZObject } from "zapier-platform-core";

import {
  MAX_IMAGE_BYTES,
  MAX_LAMBDA_MEDIA_BYTES,
  MEDIA_TYPES,
  type MediaType,
} from "./constants.js";
import { parseOptionalString } from "./parsers.js";
import { generateOpaqueId, pealRestRequest } from "./pealClient.js";

const MEDIA_HEAD_TIMEOUT_MS = 5_000;
const MEDIA_FROM_URL_TIMEOUT_MS = 25_000;
const MEDIA_DOWNLOAD_TIMEOUT_MS = 20_000;
const MEDIA_PUT_TIMEOUT_MS = 25_000;
const MAX_URL_LENGTH = 2048;
const MAX_FILENAME_LENGTH = 256;

const REJECTED_ISOBMFF_BRANDS = new Set([
  "avif",
  "avis",
  "heic",
  "heix",
  "hevc",
  "hevx",
  "m4a ",
  "m4b ",
  "m4p ",
  "mif1",
  "msf1",
]);

const MIME_TO_EXTENSION: Readonly<Record<MediaType, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "application/pdf": "pdf",
};

const EXTENSION_TO_MIME: Readonly<Record<string, MediaType>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  qt: "video/quicktime",
  pdf: "application/pdf",
};

export interface UploadedMediaAsset {
  readonly mediaId: string;
  readonly objectKey: string;
  readonly publicUrl: string;
  readonly status: "ready" | "aborted";
  readonly fileName: string;
  readonly mimeType: string;
}

interface MediaFinalizeEnvelope {
  readonly data: {
    readonly mediaId: string;
    readonly objectKey: string;
    readonly publicUrl: string;
    readonly status: "ready" | "aborted";
  };
}

interface MediaUploadInitEnvelope {
  readonly data: {
    readonly mediaId: string;
    readonly objectKey: string;
    readonly publicUrl: string;
    readonly uploadMode: "single_put" | "s3_multipart";
    readonly uploadUrl?: string;
    readonly headers?: Readonly<Record<string, string>>;
  };
}

export function isSupportedMediaType(value: string | undefined): value is MediaType {
  if (!value) {
    return false;
  }
  return (MEDIA_TYPES as readonly string[]).includes(value);
}

export function extensionForMediaType(mimeType: MediaType): string {
  return MIME_TO_EXTENSION[mimeType];
}

export function inferMediaTypeFromName(name: string | undefined): MediaType | undefined {
  if (!name) {
    return undefined;
  }
  const clean = name.split(/[?#]/u)[0] ?? "";
  const dotIdx = clean.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === clean.length - 1) {
    return undefined;
  }
  const ext = clean.slice(dotIdx + 1).toLowerCase();
  return EXTENSION_TO_MIME[ext];
}

/**
 * Validates that a URL is a public `https://` URL and rejects localhost/loopback targets.
 */
export function assertPublicHttpsUrl(
  z: ZObject,
  value: unknown,
  fieldLabel: string
): string {
  const raw = parseOptionalString(value);
  if (!raw) {
    throw new z.errors.Error(`${fieldLabel} is required.`, "MEDIA_URL_REQUIRED", 400);
  }
  if (raw.length > MAX_URL_LENGTH) {
    throw new z.errors.Error(
      `${fieldLabel} must be at most ${String(MAX_URL_LENGTH)} characters.`,
      "MEDIA_URL_TOO_LONG",
      400
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new z.errors.Error(
      `${fieldLabel} must be a valid public HTTPS URL.`,
      "MEDIA_URL_INVALID",
      400
    );
  }

  if (parsed.protocol !== "https:") {
    throw new z.errors.Error(
      `${fieldLabel} must start with https://.`,
      "MEDIA_URL_NOT_HTTPS",
      400
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "[::1]"
  ) {
    throw new z.errors.Error(
      `${fieldLabel} must be a public HTTPS URL and cannot target localhost.`,
      "MEDIA_URL_LOCALHOST_REJECTED",
      400
    );
  }

  return raw;
}

/**
 * Inspects file magic bytes to identify supported media types:
 * - `image/jpeg` (`FF D8 FF`)
 * - `image/png` (`89 50 4E 47`)
 * - `image/webp` (`RIFF....WEBP`)
 * - `image/gif` (`GIF87a` / `GIF89a`)
 * - `application/pdf` (`%PDF-`)
 * - `video/mp4` / `video/quicktime` (`....ftyp`, explicitly rejecting AVIF/HEIC/HEIF brands)
 */
export function detectMediaTypeFromBytes(buf: Buffer): MediaType | undefined {
  if (buf.length < 3) {
    return undefined;
  }

  const b0 = buf[0];
  const b1 = buf[1];
  const b2 = buf[2];
  const b3 = buf[3];

  // JPEG: FF D8 FF
  if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47
  if (buf.length >= 4 && b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) {
    return "image/png";
  }

  // PDF: %PDF-
  if (buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "application/pdf";
  }

  // GIF: GIF87a / GIF89a
  if (buf.length >= 6) {
    const gifSig = buf.subarray(0, 6).toString("ascii");
    if (gifSig === "GIF87a" || gifSig === "GIF89a") {
      return "image/gif";
    }
  }

  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  // ISO Base Media File Format: ....ftyp<brand>
  if (buf.length >= 12 && buf.subarray(4, 8).toString("ascii") === "ftyp") {
    const majorBrandRaw = buf.subarray(8, 12).toString("ascii");
    const majorBrand = majorBrandRaw.toLowerCase();

    if (REJECTED_ISOBMFF_BRANDS.has(majorBrand)) {
      return undefined;
    }

    if (majorBrand === "qt  ") {
      return "video/quicktime";
    }

    // Also reject AVIF/HEIF hidden inside compatible brands when major brand is generic ISO
    const boxSize = buf.readUInt32BE(0);
    const scanEnd = Math.min(buf.length, boxSize >= 16 ? boxSize : buf.length, 64);
    for (let offset = 16; offset + 4 <= scanEnd; offset += 4) {
      const compatBrand = buf.subarray(offset, offset + 4).toString("ascii").toLowerCase();
      if (REJECTED_ISOBMFF_BRANDS.has(compatBrand)) {
        return undefined;
      }
    }

    return "video/mp4";
  }

  // Legacy pre-ftyp QuickTime container atoms (`moov` / `wide`)
  if (buf.length >= 8) {
    const atom = buf.subarray(4, 8).toString("ascii");
    if (atom === "moov" || atom === "wide") {
      return "video/quicktime";
    }
  }

  return undefined;
}

function isLikelyHtmlOrPlainText(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 256)).toString("utf8").trimStart();
  if (
    sample.startsWith("<!DOCTYPE") ||
    sample.startsWith("<!doctype") ||
    sample.startsWith("<html") ||
    sample.startsWith("<HTML") ||
    sample.startsWith("<?xml")
  ) {
    return true;
  }
  return false;
}

function isRejectedAvifOrHeic(buf: Buffer): boolean {
  if (buf.length >= 12 && buf.subarray(4, 8).toString("ascii") === "ftyp") {
    const majorBrand = buf.subarray(8, 12).toString("ascii").toLowerCase();
    if (REJECTED_ISOBMFF_BRANDS.has(majorBrand)) {
      return true;
    }
  }
  return false;
}

export function extractFileNameFromContentDisposition(
  headerValue: string | undefined
): string | undefined {
  if (!headerValue) {
    return undefined;
  }

  // RFC 5987: filename*=UTF-8''encoded-name.png
  const extMatch = /filename\*\s*=\s*(?:UTF-8''|utf-8'')?([^;\s]+)/u.exec(headerValue);
  if (extMatch?.[1]) {
    const rawVal = extMatch[1].replace(/^["']|["']$/gu, "");
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return rawVal;
    }
  }

  // Standard: filename="photo.jpg" or filename=photo.jpg
  const stdMatch = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\s]+)/u.exec(headerValue);
  const candidate = stdMatch?.[1] ?? stdMatch?.[2];
  return candidate ? candidate.trim() : undefined;
}

export function extractFileNameFromUrl(urlStr: string): string | undefined {
  try {
    const parsed = new URL(urlStr);
    const segments = parsed.pathname.split("/").filter((s) => s.length > 0);
    const last = segments[segments.length - 1];
    if (!last) {
      return undefined;
    }
    try {
      return decodeURIComponent(last);
    } catch {
      return last;
    }
  } catch {
    return undefined;
  }
}

export function sanitizeFileName(
  candidates: readonly (string | undefined)[],
  fallbackExt: string
): string {
  for (const raw of candidates) {
    if (!raw) {
      continue;
    }
    const base = raw
      .replace(/[\r\n\0]/gu, "")
      .split(/[/\\]/u)
      .pop()
      ?.trim();
    if (!base || base === "." || base === "..") {
      continue;
    }
    if (base.length <= MAX_FILENAME_LENGTH) {
      return base;
    }
    const dotIdx = base.lastIndexOf(".");
    if (dotIdx > 0 && base.length - dotIdx <= 12) {
      const ext = base.slice(dotIdx);
      return `${base.slice(0, MAX_FILENAME_LENGTH - ext.length)}${ext}`;
    }
    return base.slice(0, MAX_FILENAME_LENGTH);
  }

  const safeExt = fallbackExt.replace(/[^a-z0-9]/giu, "").toLowerCase() || "bin";
  return `upload.${safeExt}`;
}

export interface IngestMediaFromUrlInput {
  readonly sourceUrl: string;
  readonly fileName?: string;
  readonly mimeType?: string;
  readonly profileId?: string;
}

/**
 * Registers/ingests media from a public HTTPS URL via `POST /v1/media/from-url`.
 */
export async function ingestMediaFromUrl(
  z: ZObject,
  input: IngestMediaFromUrlInput
): Promise<UploadedMediaAsset> {
  const sourceUrl = assertPublicHttpsUrl(z, input.sourceUrl, "Source URL");
  const explicitMimeType = parseOptionalString(input.mimeType);
  if (explicitMimeType && !isSupportedMediaType(explicitMimeType)) {
    throw new z.errors.Error(
      `Unsupported MIME type "${explicitMimeType}". Supported types: JPEG, PNG, WebP, GIF, MP4, MOV, and PDF.`,
      "MEDIA_UNSUPPORTED_TYPE",
      400
    );
  }

  const urlName = extractFileNameFromUrl(sourceUrl);
  let resolvedMime: MediaType | undefined =
    (explicitMimeType as MediaType | undefined) ??
    inferMediaTypeFromName(input.fileName) ??
    inferMediaTypeFromName(urlName);

  // Best-effort HEAD Content-Type probe for extensionless CDN URLs (Unsplash, Cloudinary, etc.)
  if (!resolvedMime) {
    try {
      const headRes = await z.request({
        method: "HEAD",
        url: sourceUrl,
        raw: true,
        skipThrowForStatus: true,
        timeout: MEDIA_HEAD_TIMEOUT_MS,
      });
      if (headRes.status >= 200 && headRes.status < 300) {
        const rawCt = headRes.getHeader("content-type")?.split(";")[0]?.trim().toLowerCase();
        if (isSupportedMediaType(rawCt)) {
          resolvedMime = rawCt;
        }
      }
      if (
        headRes.body &&
        "destroy" in headRes.body &&
        typeof headRes.body.destroy === "function"
      ) {
        headRes.body.destroy();
      }
    } catch {
      // Best-effort HEAD probe must never block or rotate Peal OAuth tokens
    }
  }

  const fallbackExt = resolvedMime ? extensionForMediaType(resolvedMime) : "bin";
  let fileName = sanitizeFileName([input.fileName, urlName], fallbackExt);
  if (resolvedMime && !inferMediaTypeFromName(fileName)) {
    const ext = extensionForMediaType(resolvedMime);
    const maxBase = MAX_FILENAME_LENGTH - ext.length - 1;
    fileName = `${fileName.slice(0, maxBase)}.${ext}`;
  }
  const profileId = parseOptionalString(input.profileId);

  const response = await pealRestRequest<MediaFinalizeEnvelope>(z, {
    method: "POST",
    path: "/v1/media/from-url",
    idempotencyKey: generateOpaqueId("idem_media_url"),
    timeout: MEDIA_FROM_URL_TIMEOUT_MS,
    body: {
      fileName,
      sourceUrl,
      ...(resolvedMime ? { mimeType: resolvedMime } : {}),
      ...(profileId ? { profileId } : {}),
    },
  });

  const asset = response.data?.data;
  if (!asset?.mediaId) {
    throw new z.errors.Error(
      "Media ingestion did not return a valid media asset ID.",
      "MEDIA_INGEST_INVALID_RESPONSE",
      502
    );
  }

  const resolvedMimeType =
    resolvedMime ??
    inferMediaTypeFromName(asset.objectKey) ??
    "application/octet-stream";

  return {
    mediaId: asset.mediaId,
    objectKey: asset.objectKey,
    publicUrl: asset.publicUrl,
    status: asset.status,
    fileName,
    mimeType: resolvedMimeType,
  };
}

export interface UploadFileToPealInput {
  readonly fileUrl: string;
  readonly fileName?: string;
  readonly mimeType?: string;
  readonly profileId?: string;
}

function getFetchErrorType(err: unknown): string | undefined {
  if (
    typeof err === "object" &&
    err !== null &&
    "type" in err &&
    typeof (err as { readonly type?: unknown }).type === "string"
  ) {
    return (err as { readonly type: string }).type;
  }
  return undefined;
}

/**
 * Downloads a file from an HTTPS URL (such as Zapier's dehydrated file URL),
 * validates size and magic bytes, initiates a direct single PUT upload,
 * uploads bytes without leaking Peal auth headers, and finalizes the asset.
 * Performs best-effort cleanup (`DELETE /v1/media/uploads/:mediaId`) on failure.
 */
export async function uploadFileToPeal(
  z: ZObject,
  input: UploadFileToPealInput
): Promise<UploadedMediaAsset> {
  const fileUrl = assertPublicHttpsUrl(z, input.fileUrl, "File URL");
  const explicitMimeType = parseOptionalString(input.mimeType);
  if (explicitMimeType && !isSupportedMediaType(explicitMimeType)) {
    throw new z.errors.Error(
      `Unsupported MIME type "${explicitMimeType}". Supported types: JPEG, PNG, WebP, GIF, MP4, MOV, and PDF.`,
      "MEDIA_UNSUPPORTED_TYPE",
      400
    );
  }

  let downloadRes;
  try {
    downloadRes = await z.request({
      method: "GET",
      url: fileUrl,
      raw: true,
      skipThrowForStatus: true,
      timeout: MEDIA_DOWNLOAD_TIMEOUT_MS,
      size: MAX_LAMBDA_MEDIA_BYTES + 1,
    });
  } catch (err) {
    // Prevent zapier-platform-core's throwForStaleAuth on external 401s from rotating Peal tokens
    if (err instanceof Error && err.name === "RefreshAuthError") {
      throw new z.errors.Error(
        "Could not download media file from URL (HTTP 401 Unauthorized). Verify the file link is publicly accessible.",
        "MEDIA_DOWNLOAD_FAILED",
        401
      );
    }
    const fetchType = getFetchErrorType(err);
    if (fetchType === "request-timeout" || fetchType === "body-timeout") {
      throw new z.errors.Error(
        "Timed out downloading the media file (20s limit). Pass a public Source URL or upload a smaller file.",
        "MEDIA_DOWNLOAD_TIMEOUT",
        504
      );
    }
    throw new z.errors.Error(
      "Could not download media file from the provided URL. Verify the file link is reachable and try again.",
      "MEDIA_DOWNLOAD_FAILED",
      502
    );
  }

  if (downloadRes.status >= 400) {
    if (
      downloadRes.body &&
      "destroy" in downloadRes.body &&
      typeof downloadRes.body.destroy === "function"
    ) {
      downloadRes.body.destroy();
    }
    throw new z.errors.Error(
      `Could not download media file from URL (HTTP ${String(downloadRes.status)}). Verify the file link is accessible.`,
      "MEDIA_DOWNLOAD_FAILED",
      downloadRes.status
    );
  }

  // Check Content-Length BEFORE buffering into Lambda memory
  const contentLengthRaw = downloadRes.getHeader("content-length");
  if (contentLengthRaw && /^\d+$/u.test(contentLengthRaw.trim())) {
    const declaredBytes = Number.parseInt(contentLengthRaw.trim(), 10);
    if (declaredBytes > MAX_LAMBDA_MEDIA_BYTES) {
      if (
        downloadRes.body &&
        "destroy" in downloadRes.body &&
        typeof downloadRes.body.destroy === "function"
      ) {
        downloadRes.body.destroy();
      }
      throw new z.errors.Error(
        "File exceeds the 80 MiB direct upload limit. Pass a public Source URL (up to 100 MiB) or upload in the dashboard (up to 1 GiB).",
        "MEDIA_FILE_TOO_LARGE",
        413
      );
    }
  }

  let buffer: Buffer;
  try {
    buffer = await downloadRes.buffer();
  } catch (err) {
    const fetchType = getFetchErrorType(err);
    if (fetchType === "max-size") {
      throw new z.errors.Error(
        "File exceeds the 80 MiB direct upload limit. Pass a public Source URL (up to 100 MiB) or upload in the dashboard (up to 1 GiB).",
        "MEDIA_FILE_TOO_LARGE",
        413
      );
    }
    if (fetchType === "body-timeout" || fetchType === "request-timeout") {
      throw new z.errors.Error(
        "Timed out downloading the media file (20s limit). Pass a public Source URL or upload a smaller file.",
        "MEDIA_DOWNLOAD_TIMEOUT",
        504
      );
    }
    throw new z.errors.Error(
      "Could not read media file from the provided URL. Verify the file link is reachable and try again.",
      "MEDIA_DOWNLOAD_FAILED",
      502
    );
  }
  if (buffer.byteLength === 0) {
    throw new z.errors.Error(
      "Downloaded media file is empty (0 bytes).",
      "MEDIA_FILE_EMPTY",
      400
    );
  }

  if (buffer.byteLength > MAX_LAMBDA_MEDIA_BYTES) {
    throw new z.errors.Error(
      "File exceeds the 80 MiB direct upload limit. Pass a public Source URL (up to 100 MiB) or upload in the dashboard (up to 1 GiB).",
      "MEDIA_FILE_TOO_LARGE",
      413
    );
  }

  const detectedMimeType = detectMediaTypeFromBytes(buffer);
  if (!detectedMimeType) {
    if (isRejectedAvifOrHeic(buffer)) {
      throw new z.errors.Error(
        "AVIF and HEIC/HEIF files are not supported. Convert the image to JPEG, PNG, WebP, or GIF and retry.",
        "MEDIA_UNSUPPORTED_FORMAT",
        400
      );
    }
    if (isLikelyHtmlOrPlainText(buffer)) {
      throw new z.errors.Error(
        "File URL returned HTML or XML instead of a binary media file. Provide a direct download URL for a JPEG, PNG, WebP, GIF, MP4, MOV, or PDF.",
        "MEDIA_NOT_BINARY",
        400
      );
    }
    throw new z.errors.Error(
      "Unrecognized or unsupported file content (plain text files are not accepted). Provide a valid JPEG, PNG, WebP, GIF, MP4, MOV, or PDF file.",
      "MEDIA_UNSUPPORTED_FORMAT",
      400
    );
  }

  const resolvedMimeType: MediaType =
    detectedMimeType === "video/mp4" && explicitMimeType === "video/quicktime"
      ? "video/quicktime"
      : detectedMimeType;

  // Enforce Peal's 50 MiB cap on images
  if (resolvedMimeType.startsWith("image/") && buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new z.errors.Error(
      "Image files must be 50 MiB or smaller. Compress the image and try again.",
      "MEDIA_IMAGE_TOO_LARGE",
      413
    );
  }

  const dispositionName = extractFileNameFromContentDisposition(
    downloadRes.getHeader("content-disposition")
  );
  const urlName = extractFileNameFromUrl(fileUrl);
  const resolvedFileName = sanitizeFileName(
    [input.fileName, dispositionName, urlName],
    extensionForMediaType(resolvedMimeType)
  );
  const profileId = parseOptionalString(input.profileId);

  const initRes = await pealRestRequest<MediaUploadInitEnvelope>(z, {
    method: "POST",
    path: "/v1/media/uploads",
    idempotencyKey: generateOpaqueId("idem_media_init"),
    body: {
      byteSize: buffer.byteLength,
      fileName: resolvedFileName,
      mimeType: resolvedMimeType,
      multipart: false,
      ...(profileId ? { profileId } : {}),
    },
  });

  const initData = initRes.data?.data;
  const mediaId = parseOptionalString(initData?.mediaId);
  if (!mediaId) {
    throw new z.errors.Error(
      "Media upload initiation did not return a valid media ID.",
      "MEDIA_INIT_INVALID_RESPONSE",
      502
    );
  }

  try {
    const uploadUrl = parseOptionalString(initData?.uploadUrl);
    if (!uploadUrl) {
      throw new z.errors.Error(
        "Media upload initiation did not return a presigned upload URL.",
        "MEDIA_INIT_MISSING_URL",
        502
      );
    }

    // Forward exact presigned headers (never Authorization)
    const putHeaders: Record<string, string> = {};
    for (const [key, val] of Object.entries(initData?.headers ?? {})) {
      if (key.toLowerCase() === "authorization") {
        continue;
      }
      putHeaders[key] = val;
    }

    let putRes;
    try {
      putRes = await z.request({
        method: "PUT",
        url: uploadUrl,
        body: buffer,
        headers: putHeaders,
        skipThrowForStatus: true,
        timeout: MEDIA_PUT_TIMEOUT_MS,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "RefreshAuthError") {
        throw new z.errors.Error(
          "Presigned storage upload failed (HTTP 401).",
          "MEDIA_STORAGE_PUT_FAILED",
          401
        );
      }
      const fetchType = getFetchErrorType(err);
      if (fetchType === "request-timeout" || fetchType === "body-timeout") {
        throw new z.errors.Error(
          "Timed out uploading media to storage. Please retry or pass a public Source URL.",
          "MEDIA_STORAGE_PUT_TIMEOUT",
          504
        );
      }
      throw new z.errors.Error(
        "Presigned storage upload failed due to a network error. Please retry.",
        "MEDIA_STORAGE_PUT_FAILED",
        502
      );
    }

    if (putRes.status >= 400) {
      throw new z.errors.Error(
        `Presigned storage upload failed (HTTP ${String(putRes.status)}).`,
        "MEDIA_STORAGE_PUT_FAILED",
        putRes.status
      );
    }

    const completeRes = await pealRestRequest<MediaFinalizeEnvelope>(z, {
      method: "POST",
      path: `/v1/media/uploads/${encodeURIComponent(mediaId)}/complete`,
      body: {},
    });

    const completed = completeRes.data?.data;
    return {
      mediaId: completed?.mediaId ?? mediaId,
      objectKey: completed?.objectKey ?? initData.objectKey,
      publicUrl: completed?.publicUrl ?? initData.publicUrl,
      status: completed?.status ?? "ready",
      fileName: resolvedFileName,
      mimeType: resolvedMimeType,
    };
  } catch (error) {
    try {
      await pealRestRequest(z, {
        method: "DELETE",
        path: `/v1/media/uploads/${encodeURIComponent(mediaId)}`,
        skipThrowForStatus: true,
      });
    } catch {
      // Best-effort cleanup must never mask the primary error.
    }
    throw error;
  }
}
