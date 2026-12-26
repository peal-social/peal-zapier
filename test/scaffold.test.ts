import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import zapier from "zapier-platform-core";

import App from "../src/index.js";
import { BRAND_PRIMARY_COLOR, MARKETING_HOMEPAGE_URL } from "../src/lib/constants.js";
import {
  isValidIanaTimeZone,
  parseHttpsUrl,
  parseIsoDateTime,
  parseOptionalBoolean,
  parseOptionalIanaTimeZone,
  parseOptionalInt,
  parseOptionalString,
  parseProfileMetadata,
  parseStringList,
  resolveScheduleTimeZone,
  truncateErrorMessage,
} from "../src/lib/parsers.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const INC_547_BLOCKLIST: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["zapier-platform-cli", new Set(["18.0.2", "18.0.3", "18.0.4"])],
  ["zapier-platform-core", new Set(["18.0.2", "18.0.3", "18.0.4"])],
  ["zapier-platform-schema", new Set(["18.0.2", "18.0.3", "18.0.4"])],
  ["zapier-platform-legacy-scripting-runner", new Set(["4.0.2", "4.0.3", "4.0.4"])],
  ["@zapier/secret-scrubber", new Set(["1.1.3", "1.1.4", "1.1.5"])],
  ["@zapier/zapier-sdk", new Set(["0.15.5", "0.15.6", "0.15.7"])],
  ["zapier-scripts", new Set(["7.8.3", "7.8.4"])],
]);

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

describe("Zapier integration scaffold & governance invariants", () => {
  const pkg = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")
  ) as {
    readonly version: string;
    readonly license: string;
    readonly description: string;
    readonly homepage: string;
    readonly engines: { readonly node: string };
    readonly dependencies?: Record<string, string>;
    readonly devDependencies?: Record<string, string>;
  };

  it("wires App version, platformVersion, and flags cleanly", () => {
    expect(App.version).toBe(pkg.version);
    expect(App.platformVersion).toBe(zapier.version);
    expect(App.flags?.cleanInputData).toBe(false);
  });

  it("pins all dependencies without ^ or ~ and enforces Node >= 22 + Apache-2.0", () => {
    expect(pkg.license).toBe("Apache-2.0");
    expect(pkg.engines.node).toBe(">=22");
    expect(existsSync(path.join(REPO_ROOT, "LICENSE"))).toBe(true);
    expect(existsSync(path.join(REPO_ROOT, "NOTICE"))).toBe(true);
    expect(readFileSync(path.join(REPO_ROOT, "CLAUDE.md"), "utf8").trim()).toBe(
      "@AGENTS.md"
    );

    const unpinned: string[] = [];
    for (const bucket of [pkg.dependencies ?? {}, pkg.devDependencies ?? {}]) {
      for (const [dep, ver] of Object.entries(bucket)) {
        if (ver.startsWith("^") || ver.startsWith("~")) {
          unpinned.push(`${dep}=${ver}`);
        }
      }
    }
    expect(unpinned).toStrictEqual([]);
  });

  it("contains zero INC-547 supply-chain compromised package versions in lockfile", () => {
    const lockPath = path.join(REPO_ROOT, "package-lock.json");
    expect(existsSync(lockPath)).toBe(true);
    const lock = JSON.parse(readFileSync(lockPath, "utf8")) as {
      readonly packages?: Record<string, { readonly version?: string }>;
    };

    const hits: string[] = [];
    for (const [pkgPath, meta] of Object.entries(lock.packages ?? {})) {
      const name = pkgPath.replace(/^.*node_modules\//u, "");
      const blocked = INC_547_BLOCKLIST.get(name);
      if (blocked && meta.version && blocked.has(meta.version)) {
        hits.push(`${name}@${meta.version}`);
      }
    }
    expect(hits).toStrictEqual([]);
  });

  it("satisfies Zapier branding rules (M002, M004, M006, primary color, CHANGELOG H1)", () => {
    // M002: 40-140 chars, starts with "Peal is a", zero "Zapier", "sync", or links
    expect(pkg.description.length).toBeGreaterThanOrEqual(40);
    expect(pkg.description.length).toBeLessThanOrEqual(140);
    expect(pkg.description.startsWith("Peal is a ")).toBe(true);
    expect(pkg.description.toLowerCase()).not.toContain("zapier");
    expect(pkg.description.toLowerCase()).not.toContain("sync");
    expect(pkg.description).not.toMatch(/https?:\/\//iu);

    // M006: Marketing homepage URL (not app dashboard)
    expect(pkg.homepage).toBe(MARKETING_HOMEPAGE_URL);
    expect(BRAND_PRIMARY_COLOR.toLowerCase()).not.toBe("#ffffff");

    // Changesets CI requirement: H1 must not be a version number
    const changelogFirstLine =
      readFileSync(path.join(REPO_ROOT, "CHANGELOG.md"), "utf8").split("\n")[0] ??
      "";
    expect(changelogFirstLine).toBe("# Peal for Zapier");

    // M004 + Branding Guidelines: 512x512 square RGBA PNG >= 72 DPI
    const pngPath = path.join(REPO_ROOT, "assets", "peal-icon-512.png");
    expect(existsSync(pngPath)).toBe(true);
    const png = readFileSync(pngPath);
    expect(png.subarray(0, 8)).toStrictEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    );
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    const colorType = png[25];
    expect(width).toBe(512);
    expect(height).toBe(512);
    expect(colorType).toBe(6); // RGBA transparent

    // Verify pHYs chunk reports >= 72 DPI (2835 pixels/meter)
    const physIndex = png.indexOf(Buffer.from("pHYs", "ascii"));
    expect(physIndex).toBeGreaterThan(0);
    const pxPerMeterX = png.readUInt32BE(physIndex + 4);
    const pxPerMeterY = png.readUInt32BE(physIndex + 8);
    const unit = png[physIndex + 12];
    expect(unit).toBe(1);
    expect(pxPerMeterX).toBeGreaterThanOrEqual(2835);
    expect(pxPerMeterY).toBeGreaterThanOrEqual(2835);
  });

  it("contains zero inline lint/type suppressions across src and test", () => {
    const pattern =
      /oxlint-disable|eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck|\bas\s+any\b/u;
    const files = [
      ...walkTsFiles(path.join(REPO_ROOT, "src")),
      ...walkTsFiles(path.join(REPO_ROOT, "test")),
    ].filter((f) => path.basename(f) !== "scaffold.test.ts");

    const violations = files
      .filter((f) => pattern.test(readFileSync(f, "utf8")))
      .map((f) => path.relative(REPO_ROOT, f));

    expect(violations).toStrictEqual([]);
  });
});

describe("input parsers under cleanInputData: false", () => {
  const fail = (msg: string): never => {
    throw new Error(msg);
  };

  it("handles empty strings, zero, false, null, and undefined cleanly", () => {
    expect(parseOptionalString("")).toBeUndefined();
    expect(parseOptionalString("   ")).toBeUndefined();
    expect(parseOptionalString("  hello  ")).toBe("hello");
    expect(parseOptionalString(null)).toBeUndefined();

    expect(parseOptionalInt("", "Revision", { onError: fail })).toBeUndefined();
    expect(parseOptionalInt(0, "Revision", { min: 0, onError: fail })).toBe(0);
    expect(parseOptionalInt("0", "Revision", { min: 0, onError: fail })).toBe(0);
    expect(parseOptionalInt("42", "Revision", { min: 0, onError: fail })).toBe(42);
    expect(() =>
      parseOptionalInt("-1", "Revision", { min: 0, onError: fail })
    ).toThrow("at least 0");
    expect(() =>
      parseOptionalInt("12.5", "Revision", { onError: fail })
    ).toThrow("whole number");

    expect(parseOptionalBoolean(false)).toBe(false);
    expect(parseOptionalBoolean(true)).toBe(true);
    expect(parseOptionalBoolean(0)).toBe(false);
    expect(parseOptionalBoolean(1)).toBe(true);
    expect(parseOptionalBoolean("false")).toBe(false);
    expect(parseOptionalBoolean("1")).toBe(true);
    expect(parseOptionalBoolean("")).toBeUndefined();

    expect(parseStringList([" a ", "", "  ", "b"])).toStrictEqual(["a", "b"]);
    expect(parseStringList(" single ")).toStrictEqual(["single"]);
    expect(parseStringList(null)).toStrictEqual([]);
  });

  it("normalizes ISO datetimes, HTTPS URLs, metadata bounds, and 250-char errors", () => {
    expect(parseIsoDateTime("2026-12-26T10:00:00-05:00", "Scheduled At", fail)).toBe(
      "2026-12-26T15:00:00.000Z"
    );
    expect(() => parseIsoDateTime("not-a-date", "Scheduled At", fail)).toThrow(
      "ISO-8601"
    );

    expect(
      parseHttpsUrl("https://example.com/cb", "Redirect URL", { onError: fail })
    ).toBe("https://example.com/cb");
    expect(() =>
      parseHttpsUrl("http://example.com/cb", "Redirect URL", { onError: fail })
    ).toThrow("https://");
    expect(
      parseHttpsUrl("http://localhost:3000/cb", "Redirect URL", {
        allowLocalhostHttp: true,
        onError: fail,
      })
    ).toBe("http://localhost:3000/cb");

    expect(
      parseProfileMetadata({ plan: "pro", empty: "   ", "": "ignored" }, fail)
    ).toStrictEqual({ plan: "pro" });
    expect(parseProfileMetadata({ empty: "" }, fail)).toBeUndefined();

    const longMsg = "A".repeat(300);
    const truncated = truncateErrorMessage(longMsg);
    expect(truncated.length).toBe(250);
    expect(truncated.endsWith("...")).toBe(true);
  });

  it("validates canonical IANA time zones matching Peal TimeZone rules", () => {
    expect(isValidIanaTimeZone("UTC")).toBe(true);
    expect(isValidIanaTimeZone("GMT")).toBe(true);
    expect(isValidIanaTimeZone("America/New_York")).toBe(true);
    expect(isValidIanaTimeZone("Europe/Paris")).toBe(true);
    expect(isValidIanaTimeZone("Etc/GMT+5")).toBe(true);
    expect(isValidIanaTimeZone("US/Eastern")).toBe(true);

    // Rejected by Peal's TimeZone schema or ambiguous abbreviations
    expect(isValidIanaTimeZone("PST")).toBe(false);
    expect(isValidIanaTimeZone("CST")).toBe(false);
    expect(isValidIanaTimeZone("EST")).toBe(false);
    expect(isValidIanaTimeZone("+01:00")).toBe(false);
    expect(isValidIanaTimeZone("america/new_york")).toBe(false);
    expect(isValidIanaTimeZone("America/NEW_YORK")).toBe(false);
    expect(isValidIanaTimeZone("Utc")).toBe(false);
    expect(isValidIanaTimeZone("Invalid/Zone")).toBe(false);

    expect(parseOptionalIanaTimeZone("  ", "Time Zone", fail)).toBeUndefined();
    expect(parseOptionalIanaTimeZone("Europe/Paris", "Time Zone", fail)).toBe(
      "Europe/Paris"
    );
    expect(() => parseOptionalIanaTimeZone("PST", "Time Zone", fail)).toThrow(
      "IANA time zone"
    );

    expect(resolveScheduleTimeZone(undefined, "America/Chicago", fail)).toBe(
      "America/Chicago"
    );
    // Invalid bundle.meta.timezone safely falls back to UTC
    expect(resolveScheduleTimeZone(undefined, "PST", fail)).toBe("UTC");
    expect(() => resolveScheduleTimeZone("+01:00", "UTC", fail)).toThrow(
      "IANA time zone"
    );
  });
});
