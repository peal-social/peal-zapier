import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  AD_CHANGE_KINDS,
  AD_CHANGE_STATUSES,
  AD_NETWORKS,
  MEDIA_TYPES,
  OAUTH_SCOPES,
  SOCIAL_PLATFORMS,
} from "../src/lib/constants.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

interface OpenApiSpec {
  readonly openapi: string;
  readonly info: { readonly version: string };
  readonly paths: Record<string, Record<string, unknown>>;
  readonly components: {
    readonly schemas: Record<string, { readonly enum?: readonly string[] }>;
  };
}

describe("Peal v2 OpenAPI 3.1.0 contract parity", () => {
  const spec = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "contracts", "openapi.json"), "utf8")
  ) as OpenApiSpec;

  it("tracks the complete Peal v2.0.0 OpenAPI snapshot (86 paths / 87 operations)", () => {
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info.version).toBe("2.0.0");

    const paths = Object.keys(spec.paths);
    const ops = Object.values(spec.paths).reduce(
      (sum, methods) =>
        sum +
        Object.keys(methods).filter((m) =>
          ["get", "post", "put", "patch", "delete"].includes(m.toLowerCase())
        ).length,
      0
    );

    expect(paths.length).toBe(86);
    expect(ops).toBe(87);
  });

  it("matches every enum constant against contracts/openapi.json schemas", () => {
    const schemaEnum = (name: string): readonly string[] => {
      const schema = spec.components.schemas[name];
      if (!schema?.enum) {
        throw new Error(`Missing enum schema ${name} in contracts/openapi.json`);
      }
      return [...schema.enum].sort();
    };

    expect([...SOCIAL_PLATFORMS].sort()).toStrictEqual(schemaEnum("SocialPlatform"));
    expect([...AD_NETWORKS].sort()).toStrictEqual(schemaEnum("AdNetwork"));
    expect([...MEDIA_TYPES].sort()).toStrictEqual(schemaEnum("MediaType"));
    expect([...AD_CHANGE_KINDS].sort()).toStrictEqual(schemaEnum("AdChangeKind"));
    expect([...AD_CHANGE_STATUSES].sort()).toStrictEqual(schemaEnum("AdChangeStatus"));

    const apiScopes = OAUTH_SCOPES.filter(
      (s) => s !== "openid" && s !== "offline_access"
    );
    expect([...apiScopes].sort()).toStrictEqual(schemaEnum("ApiScope"));
  });
});
