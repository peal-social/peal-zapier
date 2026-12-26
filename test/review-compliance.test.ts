import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import type { PlainInputField, PlainOutputField } from "zapier-platform-core";

import App from "../src/index.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEY_SCHEMA_RE = /^[a-zA-Z]+[a-zA-Z0-9_]*$/u;
const SENSITIVE_FIELD_RE = /(?:api_?key|api_?token|access_?token|password|secret)/iu;
const ISO_DATETIME_TZ_RE =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2}))$/u;
const VALID_OUTPUT_FIELD_TYPES = new Set([
  "string",
  "number",
  "boolean",
  "datetime",
  "file",
  "password",
  "integer",
]);

function walkSrcTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSrcTs(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

function getStaticFields(
  fields: readonly (PlainInputField | ((...args: never[]) => unknown))[] | undefined
): PlainInputField[] {
  return (fields ?? []).filter(
    (f): f is PlainInputField => typeof f === "object" && f !== null
  );
}

function getStaticOutputFields(
  fields: readonly (PlainOutputField | ((...args: never[]) => unknown))[] | undefined
): PlainOutputField[] {
  return (fields ?? []).filter(
    (f): f is PlainOutputField => typeof f === "object" && f !== null
  );
}

function hasBareUrlOutsideMarkdownOrBackticks(text: string): boolean {
  const stripped = text
    .replaceAll(/`[^`]*`/gu, "")
    .replaceAll(/\[[^\]]*\]\(https?:\/\/[^)]+\)/gu, "");
  return /https?:\/\//iu.test(stripped);
}

function isTitleCaseLabel(label: string): boolean {
  const minorWords = new Set(["a", "an", "and", "at", "by", "for", "in", "of", "on", "or", "the", "to"]);
  const words = label.trim().split(/\s+/u);
  return words.every((word, idx) => {
    if (idx > 0 && minorWords.has(word.toLowerCase())) {
      return true;
    }
    return /^[A-Z0-9]/u.test(word);
  });
}

describe("Zapier Integration Review Automated Compliance Suite (A/C/D/M/T/OpenAPI)", () => {
  const triggers = Object.entries(App.triggers ?? {});
  const visibleTriggers = triggers.filter(([, t]) => t.display?.hidden !== true);
  const creates = Object.entries(App.creates ?? {});
  const searches = Object.entries(App.searches ?? {});
  const searchOrCreates = Object.entries(App.searchOrCreates ?? {});

  it("enforces KeySchema regex, minimum 2 chars, and outer-key === inner.key parity everywhere", () => {
    expect(triggers.length).toBe(11);
    expect(visibleTriggers.length).toBe(6);
    expect(creates.length).toBe(10);
    expect(searches.length).toBe(4);
    expect(searchOrCreates.length).toBe(2);

    for (const [outerKey, item] of [
      ...triggers,
      ...creates,
      ...searches,
      ...searchOrCreates,
    ]) {
      expect(outerKey.length).toBeGreaterThanOrEqual(2);
      expect(KEY_SCHEMA_RE.test(outerKey)).toBe(true);
      expect(item.key).toBe(outerKey);
    }
  });

  it("satisfies D001 (insensitive input keys), D003 (valid connectionLabel), D008 (Markdown links), D011 (non-redundant helpText)", () => {
    const auth = App.authentication;
    expect(auth?.connectionLabel).toBeTruthy();
    const labelStr = String(auth?.connectionLabel ?? "");
    expect(labelStr.toLowerCase()).not.toContain("token");
    expect(labelStr.toLowerCase()).not.toContain("secret");
    expect(labelStr.toLowerCase()).not.toContain("password");
    expect(labelStr.toLowerCase()).not.toContain("api_key");

    for (const [opKey, op] of [...triggers, ...creates, ...searches]) {
      const desc = op.display?.description ?? "";
      expect(
        hasBareUrlOutsideMarkdownOrBackticks(desc),
        `${opKey} description contains bare URL (D008)`
      ).toBe(false);

      for (const field of getStaticFields(op.operation.inputFields)) {
        // D001: No credential-like input field keys
        expect(
          SENSITIVE_FIELD_RE.test(field.key),
          `${opKey}.${field.key} looks sensitive (D001)`
        ).toBe(false);

        // D008: No unescaped bare URLs in helpText
        if (field.helpText) {
          expect(
            hasBareUrlOutsideMarkdownOrBackticks(field.helpText),
            `${opKey}.${field.key} helpText has bare URL (D008)`
          ).toBe(false);

          // D011: Non-redundant helpText
          if (field.label) {
            expect(
              field.helpText.trim().toLowerCase(),
              `${opKey}.${field.key} redundant helpText (D011)`
            ).not.toBe(field.label.trim().toLowerCase());
          }
        }
      }
    }
  });

  it("satisfies D004/D005 (ID fields use existing dynamic dropdowns) and D013/D014/D015 (valid searches & searchOrCreates)", () => {
    const triggerKeys = new Set(Object.keys(App.triggers ?? {}));
    const searchKeys = new Set(Object.keys(App.searches ?? {}));
    const createKeys = new Set(Object.keys(App.creates ?? {}));

    for (const [opKey, op] of [...visibleTriggers, ...creates, ...searches]) {
      for (const field of getStaticFields(op.operation.inputFields)) {
        // D004: Single *_id fields must have dynamic dropdowns (except list_ids like media_ids)
        if (field.key.endsWith("_id")) {
          expect(
            field.dynamic,
            `${opKey}.${field.key} must have a dynamic dropdown (D004)`
          ).toBeTruthy();
        }

        // D005: Dynamic dropdown target trigger must exist
        if (field.dynamic) {
          const targetTriggerKey = field.dynamic.split(".")[0] ?? "";
          expect(
            triggerKeys.has(targetTriggerKey),
            `${opKey}.${field.key} references missing trigger ${targetTriggerKey} (D005)`
          ).toBe(true);
        }

        // D013 & D014: Search connector must reference existing search + valid sample key, no list/dict/children
        if (field.search) {
          const [searchKey, outputKey] = field.search.split(".");
          expect(
            searchKeys.has(searchKey ?? ""),
            `${opKey}.${field.key} references missing search ${searchKey ?? ""} (D013)`
          ).toBe(true);
          const targetSearch = App.searches?.[searchKey ?? ""];
          const targetSample = targetSearch?.operation.sample as
            | Record<string, unknown>
            | undefined;
          expect(
            targetSample && outputKey && outputKey in targetSample,
            `${opKey}.${field.key} search output key ${outputKey ?? ""} missing from ${searchKey ?? ""} sample`
          ).toBe(true);

          expect(["string", "number", "integer"]).toContain(field.type ?? "string");
          expect(field.list).not.toBe(true);
          expect(field.dict).not.toBe(true);
          expect(field.children).toBeUndefined();
        }
      }
    }

    // D009: Every search has >= 1 input field
    for (const [searchKey, search] of searches) {
      expect(
        getStaticFields(search.operation.inputFields).length,
        `${searchKey} must define >= 1 search input field (D009)`
      ).toBeGreaterThanOrEqual(1);
    }

    // D015 & schema parity: searchOrCreates references existing search & create and matches output keys
    for (const [socKey, soc] of searchOrCreates) {
      expect(soc.key).toBe(soc.search);
      expect(searchKeys.has(soc.search), `${socKey} missing search (D015)`).toBe(true);
      expect(createKeys.has(soc.create), `${socKey} missing create (D015)`).toBe(true);

      const searchSample = App.searches?.[soc.search]?.operation.sample as Record<
        string,
        unknown
      >;
      const createSample = App.creates?.[soc.create]?.operation.sample as Record<
        string,
        unknown
      >;
      expect(Object.keys(searchSample).sort()).toStrictEqual(
        Object.keys(createSample).sort()
      );
    }
  });

  it("satisfies D010/D012/D016/D017/D018/D021/D022/D023/D024 & copy guidelines", () => {
    for (const [key, trigger] of visibleTriggers) {
      // D016/D017: Polling triggers only (zero static webhooks)
      expect(trigger.operation.type).toBe("polling");
      // D018: Title Case label
      expect(
        isTitleCaseLabel(trigger.display.label),
        `Trigger ${key} label "${trigger.display.label}" must be Title Case (D018)`
      ).toBe(true);
      // D021: Starts with "Triggers when " and ends with "."
      expect(
        trigger.display.description.startsWith("Triggers when "),
        `Trigger ${key} description must start with "Triggers when " (D021)`
      ).toBe(true);
      expect(trigger.display.description.endsWith(".")).toBe(true);
      expect(trigger.display.description.toLowerCase()).not.toContain("peal");
      expect(trigger.display.description.toLowerCase()).not.toContain("zapier");
      expect(trigger.display.description.toLowerCase()).not.toContain("sync");

      // D010/D012: Static sample with primary key `id`
      const sample = trigger.operation.sample as Record<string, unknown> | undefined;
      expect(sample && typeof sample === "object" && !Array.isArray(sample)).toBe(true);
      expect(sample?.id, `Trigger ${key} sample missing id (D010)`).toBeTruthy();
    }

    for (const [key, create] of creates) {
      expect(isTitleCaseLabel(create.display.label)).toBe(true);
      expect(create.display.description.endsWith(".")).toBe(true);
      expect(create.display.description.toLowerCase()).not.toContain("peal");
      expect(create.display.description.toLowerCase()).not.toContain("zapier");
      expect(create.display.description.toLowerCase()).not.toContain("sync");
      // D022: Every Create has static input fields
      expect(getStaticFields(create.operation.inputFields).length).toBeGreaterThan(0);
    }

    for (const [key, search] of searches) {
      expect(isTitleCaseLabel(search.display.label)).toBe(true);
      expect(search.display.description.startsWith("Finds ")).toBe(true);
      expect(search.display.description.endsWith(".")).toBe(true);
      expect(search.display.description.toLowerCase()).not.toContain("peal");
      expect(search.display.description.toLowerCase()).not.toContain("zapier");
      expect(search.display.description.toLowerCase()).not.toContain("sync");
    }

    // D023 & D024: Validate every static sample against its outputFields types, requiredness & ISO-8601 dates
    for (const [opKey, op] of [...visibleTriggers, ...creates, ...searches]) {
      const sample = op.operation.sample as Record<string, unknown> | undefined;
      expect(sample, `${opKey} missing static sample (D012)`).toBeDefined();
      const outputFields = getStaticOutputFields(op.operation.outputFields);
      expect(outputFields.length, `${opKey} missing outputFields`).toBeGreaterThan(0);

      for (const field of outputFields) {
        if (field.type) {
          expect(
            VALID_OUTPUT_FIELD_TYPES.has(field.type),
            `${opKey} outputField ${field.key} has invalid type ${field.type}`
          ).toBe(true);
        }

        const val = sample?.[field.key];
        if (field.required === true) {
          expect(
            val,
            `${opKey} static sample missing required outputField ${field.key} (D024)`
          ).not.toBeUndefined();
          expect(val).not.toBeNull();
        } else {
          // Enforce T004 safety: nullable/optional outputFields are omitted from static sample
          expect(
            val,
            `${opKey} static sample should omit optional outputField ${field.key} to guarantee T004`
          ).toBeUndefined();
        }

        if (val !== undefined) {
          if (field.list === true) {
            expect(Array.isArray(val), `${opKey}.${field.key} should be array`).toBe(
              true
            );
          } else if (field.dict === true) {
            expect(typeof val === "object" && val !== null && !Array.isArray(val)).toBe(
              true
            );
          } else if (field.type === "integer") {
            expect(Number.isInteger(val), `${opKey}.${field.key} should be integer`).toBe(
              true
            );
          } else if (field.type === "number") {
            expect(typeof val).toBe("number");
          } else if (field.type === "boolean") {
            expect(typeof val).toBe("boolean");
          } else if (field.type === "datetime") {
            expect(
              typeof val === "string" && ISO_DATETIME_TZ_RE.test(val),
              `${opKey}.${field.key}="${String(val)}" must be ISO-8601 with TZ (D023)`
            ).toBe(true);
          } else if (field.type === "string") {
            expect(typeof val).toBe("string");
          }
        }
      }
    }
  });

  it("satisfies D007/D025 (HTTPS-only URLs) and OpenAPI path parity across all src/ calls", () => {
    const openapi = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "contracts", "openapi.json"), "utf8")
    ) as { readonly paths: Record<string, unknown> };
    const openApiPaths = new Set(Object.keys(openapi.paths));

    const srcFiles = walkSrcTs(path.join(REPO_ROOT, "src"));
    for (const file of srcFiles) {
      const content = readFileSync(file, "utf8");
      // D007: Zero http:// API URLs in production code (only protocol check `"http:"` allowed in parsers.ts)
      expect(content).not.toMatch(/http:\/\/[a-z0-9]/iu);
      // D025: Zero dangerous URIs
      expect(content).not.toMatch(/javascript:/iu);

      // Verify every /v1/... REST path literal exists in contracts/openapi.json
      for (const match of content.matchAll(/"(\/v1\/[A-Za-z0-9/_-]+)"/gu)) {
        const literalPath = match[1];
        if (!literalPath) continue;
        // Skip prefix-only fragments used with template suffix (e.g. "/v1/media/uploads")
        expect(
          openApiPaths.has(literalPath),
          `${path.relative(REPO_ROOT, file)} calls undocumented path ${literalPath}`
        ).toBe(true);
      }
    }
  });
});
