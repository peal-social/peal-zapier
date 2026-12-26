/**
 * Verifies that `zapier-platform invoke auth template` reports `supported: true`
 * with OAuth2 Bearer header injection via `authentication.test` so Peal connections
 * work reliably in Zapier MCP and Zapier SDK (Auth Outside Zaps).
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ZAPIER_BIN = path.join(REPO_ROOT, "node_modules", ".bin", "zapier-platform");

const stdout = execFileSync(ZAPIER_BIN, ["invoke", "auth", "template"], {
  cwd: REPO_ROOT,
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
});

const jsonStart = stdout.indexOf("{");
const jsonEnd = stdout.lastIndexOf("}");
if (jsonStart === -1 || jsonEnd === -1 || jsonEnd < jsonStart) {
  throw new Error(`Expected JSON output from zapier-platform invoke auth template, got:\n${stdout}`);
}

const parsed = JSON.parse(stdout.slice(jsonStart, jsonEnd + 1));

if (parsed.supported !== true) {
  throw new Error(`Auth Outside Zaps template is not supported:\n${JSON.stringify(parsed, null, 2)}`);
}
if (parsed.authType !== "oauth2") {
  throw new Error(`Expected authType "oauth2", got "${String(parsed.authType)}"`);
}
if (parsed.source !== "authentication.test") {
  throw new Error(`Expected source "authentication.test", got "${String(parsed.source)}"`);
}
if (parsed.template?.headers?.Authorization !== "Bearer {{bundle.authData.access_token}}") {
  throw new Error(
    `Expected Authorization Bearer template header, got "${String(parsed.template?.headers?.Authorization)}"`
  );
}

console.log(
  `Verified Auth Outside Zaps template (authType=${parsed.authType}, source=${parsed.source})`
);
