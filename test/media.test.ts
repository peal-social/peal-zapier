import nock from "nock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import zapier from "zapier-platform-core";

import App from "../src/index.js";
import {
  API_BASE_URL,
  MAX_IMAGE_BYTES,
  MAX_LAMBDA_MEDIA_BYTES,
} from "../src/lib/constants.js";
import {
  detectMediaTypeFromBytes,
  ingestMediaFromUrl,
  uploadFileToPeal,
} from "../src/lib/media.js";

const appTester = zapier.createAppTester(App);

const AUTH_DATA = {
  access_token: "tok_access_synthetic_media_01",
  workspaceId: "ws_northstar",
  workspaceSlug: "northstar",
  workspaceName: "Northstar Studio",
  workspacePlanTier: "pro",
};

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP_BYTES = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
  Buffer.from("VP8 ", "ascii"),
]);
const GIF89_BYTES = Buffer.from("GIF89a\x01\x00\x01\x00", "binary");
const PDF_BYTES = Buffer.from("%PDF-1.7\n%synthetic\n", "ascii");
const MP4_BYTES = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from("ftypisom", "ascii"),
  Buffer.from([0x00, 0x00, 0x02, 0x00]),
  Buffer.from("isomiso2", "ascii"),
]);
const MOV_BYTES = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x14]),
  Buffer.from("ftypqt  ", "ascii"),
  Buffer.from([0x20, 0x05, 0x03, 0x00]),
  Buffer.from("qt  ", "ascii"),
]);
const AVIF_BYTES = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x1c]),
  Buffer.from("ftypavif", "ascii"),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),
  Buffer.from("avifmif1", "ascii"),
]);
const HEIC_BYTES = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from("ftypheic", "ascii"),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),
  Buffer.from("mif1heic", "ascii"),
]);
const MIF1_BYTES = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from("ftypmif1", "ascii"),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),
  Buffer.from("mif1heic", "ascii"),
]);

describe("detectMediaTypeFromBytes", () => {
  it("identifies all 7 supported Peal media formats", () => {
    expect(detectMediaTypeFromBytes(JPEG_BYTES)).toBe("image/jpeg");
    expect(detectMediaTypeFromBytes(PNG_BYTES)).toBe("image/png");
    expect(detectMediaTypeFromBytes(WEBP_BYTES)).toBe("image/webp");
    expect(detectMediaTypeFromBytes(GIF89_BYTES)).toBe("image/gif");
    expect(detectMediaTypeFromBytes(Buffer.from("GIF87a\x01\x00", "binary"))).toBe(
      "image/gif"
    );
    expect(detectMediaTypeFromBytes(PDF_BYTES)).toBe("application/pdf");
    expect(detectMediaTypeFromBytes(MP4_BYTES)).toBe("video/mp4");
    expect(detectMediaTypeFromBytes(MOV_BYTES)).toBe("video/quicktime");

    // Real-world HandBrake/Apple/HEVC MP4s listing M4A or hevc in compatible_brands (matches Peal MediaIngest.ts)
    const mp4WithM4aAndHevcCompat = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x20]),
      Buffer.from("ftypmp42", "ascii"),
      Buffer.from([0x00, 0x00, 0x00, 0x00]),
      Buffer.from("isomM4A hevcmp42", "ascii"),
    ]);
    expect(detectMediaTypeFromBytes(mp4WithM4aAndHevcCompat)).toBe("video/mp4");

    // Standalone M4A audio container (major brand M4A ) is still rejected
    const m4aAudioOnly = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x18]),
      Buffer.from("ftypM4A ", "ascii"),
      Buffer.from([0x00, 0x00, 0x00, 0x00]),
      Buffer.from("M4A isom", "ascii"),
    ]);
    expect(detectMediaTypeFromBytes(m4aAudioOnly)).toBeUndefined();
  });

  it("rejects AVIF, HEIC/HEIF, HTML, plain text, and empty buffers", () => {
    expect(detectMediaTypeFromBytes(AVIF_BYTES)).toBeUndefined();
    expect(detectMediaTypeFromBytes(HEIC_BYTES)).toBeUndefined();
    expect(detectMediaTypeFromBytes(MIF1_BYTES)).toBeUndefined();
    expect(
      detectMediaTypeFromBytes(Buffer.from("<!DOCTYPE html><html></html>", "utf8"))
    ).toBeUndefined();
    expect(
      detectMediaTypeFromBytes(Buffer.from("hello plain text file", "utf8"))
    ).toBeUndefined();
    expect(detectMediaTypeFromBytes(Buffer.alloc(0))).toBeUndefined();
  });
});

describe("media upload pipeline", () => {
  beforeEach(() => {
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });

  it("ingestMediaFromUrl sends Idempotency-Key, derives fileName, and rejects localhost/HTTP", async () => {
    let seenBody: Record<string, unknown> | undefined;

    nock(API_BASE_URL)
      .post("/v1/media/from-url", (body) => {
        seenBody = body as Record<string, unknown>;
        return true;
      })
      .matchHeader("authorization", `Bearer ${AUTH_DATA.access_token}`)
      .matchHeader("idempotency-key", /^idem_media_url_/u)
      .reply(200, {
        data: {
          mediaId: "med_url_01",
          objectKey: "ws_northstar/media/med_url_01/launch-photo.png",
          publicUrl: "https://cdn.peal.social/ws_northstar/media/med_url_01/launch-photo.png",
          status: "ready",
        },
      });

    const result = await appTester(
      (z) =>
        ingestMediaFromUrl(z, {
          sourceUrl: "https://assets.example.com/campaigns/launch-photo.png?v=1",
          profileId: "prof_acme_01",
        }),
      { authData: AUTH_DATA }
    );

    expect(seenBody).toStrictEqual({
      fileName: "launch-photo.png",
      mimeType: "image/png",
      sourceUrl: "https://assets.example.com/campaigns/launch-photo.png?v=1",
      profileId: "prof_acme_01",
    });
    expect(result).toMatchObject({
      mediaId: "med_url_01",
      fileName: "launch-photo.png",
      mimeType: "image/png",
      status: "ready",
    });

    // Rejects HTTP and localhost
    await expect(
      appTester(
        (z) => ingestMediaFromUrl(z, { sourceUrl: "http://assets.example.com/a.jpg" }),
        { authData: AUTH_DATA }
      )
    ).rejects.toThrow("https://");

    await expect(
      appTester(
        (z) => ingestMediaFromUrl(z, { sourceUrl: "https://localhost:8443/a.jpg" }),
        { authData: AUTH_DATA }
      )
    ).rejects.toThrow("localhost");
  });

  it("uploadFileToPeal downloads without Peal Authorization, validates magic bytes, forwards exact presigned PUT headers, and completes", async () => {
    const downloadScope = nock("https://zapier-files.example.com", {
      badheaders: ["authorization"],
    })
      .get("/hydrate/file-123")
      .reply(200, PNG_BYTES, {
        "content-type": "application/octet-stream",
        "content-length": String(PNG_BYTES.byteLength),
        "content-disposition": 'attachment; filename="banner.png"',
      });

    nock(API_BASE_URL)
      .post("/v1/media/uploads", {
        byteSize: PNG_BYTES.byteLength,
        fileName: "banner.png",
        mimeType: "image/png",
        multipart: false,
      })
      .reply(200, {
        data: {
          mediaId: "med_put_01",
          objectKey: "ws_northstar/media/med_put_01/banner.png",
          publicUrl: "https://cdn.peal.social/ws_northstar/media/med_put_01/banner.png",
          uploadMode: "single_put",
          uploadUrl: "https://s3.r2.example.com/bucket/med_put_01?sig=synthetic",
          headers: {
            "content-type": "image/png",
            "content-length": String(PNG_BYTES.byteLength),
            "if-none-match": "*",
          },
        },
      });

    const putScope = nock("https://s3.r2.example.com", {
      badheaders: ["authorization"],
    })
      .put("/bucket/med_put_01")
      .query({ sig: "synthetic" })
      .matchHeader("content-type", "image/png")
      .matchHeader("content-length", String(PNG_BYTES.byteLength))
      .matchHeader("if-none-match", "*")
      .reply(200, "");

    nock(API_BASE_URL)
      .post("/v1/media/uploads/med_put_01/complete", {})
      .reply(200, {
        data: {
          mediaId: "med_put_01",
          objectKey: "ws_northstar/media/med_put_01/banner.png",
          publicUrl: "https://cdn.peal.social/ws_northstar/media/med_put_01/banner.png",
          status: "ready",
        },
      });

    const result = await appTester(
      (z) =>
        uploadFileToPeal(z, {
          fileUrl: "https://zapier-files.example.com/hydrate/file-123",
        }),
      { authData: AUTH_DATA }
    );

    expect(downloadScope.isDone()).toBe(true);
    expect(putScope.isDone()).toBe(true);
    expect(result).toStrictEqual({
      mediaId: "med_put_01",
      objectKey: "ws_northstar/media/med_put_01/banner.png",
      publicUrl: "https://cdn.peal.social/ws_northstar/media/med_put_01/banner.png",
      status: "ready",
      fileName: "banner.png",
      mimeType: "image/png",
    });
  });

  it("rejects >80 MiB Content-Length before buffering and >50 MiB images before upload init", async () => {
    nock("https://zapier-files.example.com")
      .get("/huge-video.mp4")
      .reply(200, MP4_BYTES, {
        "content-length": String(MAX_LAMBDA_MEDIA_BYTES + 1),
        "content-type": "video/mp4",
      });

    await expect(
      appTester(
        (z) =>
          uploadFileToPeal(z, {
            fileUrl: "https://zapier-files.example.com/huge-video.mp4",
          }),
        { authData: AUTH_DATA }
      )
    ).rejects.toThrow("80 MiB");

    // 50 MiB + 1 byte PNG triggers MAX_IMAGE_BYTES cap
    const oversizedPng = Buffer.alloc(MAX_IMAGE_BYTES + 1, 0);
    PNG_BYTES.copy(oversizedPng, 0);

    nock("https://zapier-files.example.com")
      .get("/huge-image.png")
      .reply(200, oversizedPng, {
        "content-length": String(oversizedPng.byteLength),
        "content-type": "image/png",
      });

    await expect(
      appTester(
        (z) =>
          uploadFileToPeal(z, {
            fileUrl: "https://zapier-files.example.com/huge-image.png",
          }),
        { authData: AUTH_DATA }
      )
    ).rejects.toThrow("50 MiB");
  });

  it("rejects HTML and AVIF bytes even when mimeType is passed as image/jpeg", async () => {
    nock("https://zapier-files.example.com")
      .get("/login-page")
      .reply(200, Buffer.from("<!DOCTYPE html><html><body>Login</body></html>"), {
        "content-type": "text/html",
      });

    await expect(
      appTester(
        (z) =>
          uploadFileToPeal(z, {
            fileUrl: "https://zapier-files.example.com/login-page",
            mimeType: "image/jpeg",
          }),
        { authData: AUTH_DATA }
      )
    ).rejects.toThrow("HTML or XML");

    nock("https://zapier-files.example.com")
      .get("/photo.avif")
      .reply(200, AVIF_BYTES, {
        "content-type": "image/avif",
      });

    await expect(
      appTester(
        (z) =>
          uploadFileToPeal(z, {
            fileUrl: "https://zapier-files.example.com/photo.avif",
            mimeType: "image/jpeg",
          }),
        { authData: AUTH_DATA }
      )
    ).rejects.toThrow("AVIF");
  });

  it("runs best-effort DELETE cleanup when PUT fails and never masks the primary error", async () => {
    nock("https://zapier-files.example.com")
      .get("/photo.jpg")
      .reply(200, JPEG_BYTES, { "content-length": String(JPEG_BYTES.byteLength) });

    nock(API_BASE_URL)
      .post("/v1/media/uploads")
      .reply(200, {
        data: {
          mediaId: "med_cleanup_01",
          objectKey: "ws_northstar/media/med_cleanup_01/photo.jpg",
          publicUrl: "https://cdn.peal.social/ws_northstar/media/med_cleanup_01/photo.jpg",
          uploadMode: "single_put",
          uploadUrl: "https://s3.r2.example.com/bucket/med_cleanup_01",
          headers: { "content-type": "image/jpeg" },
        },
      });

    nock("https://s3.r2.example.com")
      .put("/bucket/med_cleanup_01")
      .reply(403, "<Error><Code>AccessDenied</Code></Error>");

    let cleanupCalled = false;
    nock(API_BASE_URL)
      .delete("/v1/media/uploads/med_cleanup_01")
      .reply(500, () => {
        cleanupCalled = true;
        return { error: "cleanup failed" };
      });

    await expect(
      appTester(
        (z) =>
          uploadFileToPeal(z, {
            fileUrl: "https://zapier-files.example.com/photo.jpg",
          }),
        { authData: AUTH_DATA }
      )
    ).rejects.toThrow("Presigned storage upload failed (HTTP 403)");

    expect(cleanupCalled).toBe(true);
  });

  it("runs best-effort DELETE cleanup when /complete fails", async () => {
    nock("https://zapier-files.example.com")
      .get("/clip.mp4")
      .reply(200, MP4_BYTES, { "content-length": String(MP4_BYTES.byteLength) });

    nock(API_BASE_URL)
      .post("/v1/media/uploads")
      .reply(200, {
        data: {
          mediaId: "med_cleanup_02",
          objectKey: "ws_northstar/media/med_cleanup_02/clip.mp4",
          publicUrl: "https://cdn.peal.social/ws_northstar/media/med_cleanup_02/clip.mp4",
          uploadMode: "single_put",
          uploadUrl: "https://s3.r2.example.com/bucket/med_cleanup_02",
          headers: { "content-type": "video/mp4" },
        },
      });

    nock("https://s3.r2.example.com")
      .put("/bucket/med_cleanup_02")
      .reply(200, "");

    nock(API_BASE_URL)
      .post("/v1/media/uploads/med_cleanup_02/complete", {})
      .reply(500, {
        _tag: "ApiInternalError",
        error: { code: "COMPLETE_FAILED", message: "Storage verification failed." },
      });

    const cleanupScope = nock(API_BASE_URL)
      .delete("/v1/media/uploads/med_cleanup_02")
      .reply(200, {
        data: {
          mediaId: "med_cleanup_02",
          objectKey: "ws_northstar/media/med_cleanup_02/clip.mp4",
          publicUrl: "https://cdn.peal.social/ws_northstar/media/med_cleanup_02/clip.mp4",
          status: "aborted",
        },
      });

    await expect(
      appTester(
        (z) =>
          uploadFileToPeal(z, {
            fileUrl: "https://zapier-files.example.com/clip.mp4",
          }),
        { authData: AUTH_DATA }
      )
    ).rejects.toThrow("Storage verification failed.");

    expect(cleanupScope.isDone()).toBe(true);
  });

  it("maps external 401 file download and presigned PUT 401 to MEDIA_* errors instead of RefreshAuthError", async () => {
    nock("https://private-storage.example.com")
      .get("/secret.png")
      .reply(401, "Unauthorized");

    await expect(
      appTester(
        (z) =>
          uploadFileToPeal(z, {
            fileUrl: "https://private-storage.example.com/secret.png",
          }),
        { authData: AUTH_DATA }
      )
    ).rejects.toMatchObject({
      name: "AppError",
      message: expect.stringContaining("HTTP 401 Unauthorized"),
    });

    // Presigned storage PUT 401 triggers DELETE cleanup without throwing RefreshAuthError
    nock("https://zapier-files.example.com")
      .get("/banner.png")
      .reply(200, PNG_BYTES, { "content-type": "image/png" });

    nock(API_BASE_URL)
      .post("/v1/media/uploads")
      .reply(200, {
        data: {
          mediaId: "med_put_401",
          objectKey: "ws_northstar/media/med_put_401/banner.png",
          publicUrl: "https://cdn.peal.social/ws_northstar/media/med_put_401/banner.png",
          uploadMode: "single_put",
          uploadUrl: "https://s3.r2.example.com/bucket/med_put_401",
          headers: { "content-type": "image/png" },
        },
      });

    nock("https://s3.r2.example.com").put("/bucket/med_put_401").reply(401, "Expired");

    const abortScope = nock(API_BASE_URL)
      .delete("/v1/media/uploads/med_put_401")
      .reply(200, {
        data: {
          mediaId: "med_put_401",
          objectKey: "ws_northstar/media/med_put_401/banner.png",
          publicUrl: "https://cdn.peal.social/ws_northstar/media/med_put_401/banner.png",
          status: "aborted",
        },
      });

    await expect(
      appTester(
        (z) =>
          uploadFileToPeal(z, {
            fileUrl: "https://zapier-files.example.com/banner.png",
          }),
        { authData: AUTH_DATA }
      )
    ).rejects.toMatchObject({
      name: "AppError",
      message: expect.stringContaining("Presigned storage upload failed (HTTP 401)"),
    });
    expect(abortScope.isDone()).toBe(true);
  });

  it("infers mimeType for .m4v URLs and probes HEAD Content-Type for extensionless CDN URLs", async () => {
    let m4vBody: Record<string, unknown> | undefined;
    nock(API_BASE_URL)
      .post("/v1/media/from-url", (body: Record<string, unknown>) => {
        m4vBody = body;
        return true;
      })
      .reply(200, {
        data: {
          mediaId: "med_m4v_01",
          objectKey: "ws_northstar/media/med_m4v_01/promo.m4v",
          publicUrl: "https://cdn.peal.social/ws_northstar/media/med_m4v_01/promo.m4v",
          status: "ready",
        },
      });

    await appTester(
      (z) =>
        ingestMediaFromUrl(z, {
          sourceUrl: "https://cdn.example.com/promo.m4v",
        }),
      { authData: AUTH_DATA }
    );
    expect(m4vBody?.mimeType).toBe("video/mp4");

    // Extensionless Unsplash-style CDN URL probed via HEAD Content-Type
    nock("https://images.unsplash.example.com")
      .head("/photo-12345")
      .reply(200, "", { "content-type": "image/jpeg; charset=utf-8" });

    let cdnBody: Record<string, unknown> | undefined;
    nock(API_BASE_URL)
      .post("/v1/media/from-url", (body: Record<string, unknown>) => {
        cdnBody = body;
        return true;
      })
      .reply(200, {
        data: {
          mediaId: "med_cdn_01",
          objectKey: "ws_northstar/media/med_cdn_01/photo-12345.jpg",
          publicUrl: "https://cdn.peal.social/ws_northstar/media/med_cdn_01/photo-12345.jpg",
          status: "ready",
        },
      });

    const cdnAsset = await appTester(
      (z) =>
        ingestMediaFromUrl(z, {
          sourceUrl: "https://images.unsplash.example.com/photo-12345",
        }),
      { authData: AUTH_DATA }
    );
    expect(cdnBody?.mimeType).toBe("image/jpeg");
    expect(cdnBody?.fileName).toBe("photo-12345.jpg");
    expect(cdnAsset.mimeType).toBe("image/jpeg");
  });

  it("maps FetchError max-size, body-timeout, and stream errors from downloadRes.buffer() without leaking signed URLs", async () => {
    const signedUrl =
      "https://zapier-files.example.com/hydrate/secret?signature=super_secret_sig_999";

    const makeMockZ = (bufferError: Error) => ({
      errors: zapier.errors,
      request: async () => ({
        status: 200,
        getHeader: () => undefined,
        buffer: async () => {
          throw bufferError;
        },
      }),
    });

    const maxSizeErr = Object.assign(
      new Error(`content size at ${signedUrl} over limit: 83886081`),
      { name: "FetchError", type: "max-size" }
    );
    await expect(
      uploadFileToPeal(
        makeMockZ(maxSizeErr) as unknown as Parameters<typeof uploadFileToPeal>[0],
        { fileUrl: signedUrl }
      )
    ).rejects.toSatisfy((err: unknown) => {
      const e = err as Error & { code?: string };
      return (
        e.name === "AppError" &&
        e.message.includes("80 MiB") &&
        !e.message.includes("super_secret_sig_999")
      );
    });

    const timeoutErr = Object.assign(
      new Error(`Response timeout while trying to fetch ${signedUrl} (over 20000ms)`),
      { name: "FetchError", type: "body-timeout" }
    );
    await expect(
      uploadFileToPeal(
        makeMockZ(timeoutErr) as unknown as Parameters<typeof uploadFileToPeal>[0],
        { fileUrl: signedUrl }
      )
    ).rejects.toSatisfy((err: unknown) => {
      const e = err as Error;
      return (
        e.name === "AppError" &&
        e.message.includes("Timed out downloading") &&
        !e.message.includes("super_secret_sig_999")
      );
    });

    const genericStreamErr = Object.assign(
      new Error(`network error at ${signedUrl}`),
      { name: "FetchError", type: "system" }
    );
    await expect(
      uploadFileToPeal(
        makeMockZ(genericStreamErr) as unknown as Parameters<typeof uploadFileToPeal>[0],
        { fileUrl: signedUrl }
      )
    ).rejects.toSatisfy((err: unknown) => {
      const e = err as Error;
      return (
        e.name === "AppError" &&
        e.message.includes("Could not read media file") &&
        !e.message.includes("super_secret_sig_999")
      );
    });
  });
});
