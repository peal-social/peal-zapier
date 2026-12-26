/**
 * Verifies that `zapier-platform build --skip-dep-install` succeeds cleanly,
 * passes Zapier's own build smoke test (`zapierwrapper.js` ESM import),
 * bundles compiled `dist/index.js`, `definition.json`, `package.json`, and
 * `zapierwrapper.js` inside `build/build.zip`, and cleans up `build/` afterward.
 */
import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUILD_DIR = path.join(REPO_ROOT, "build");
const BUILD_ZIP = path.join(BUILD_DIR, "build.zip");
const ZAPIER_BIN = path.join(REPO_ROOT, "node_modules", ".bin", "zapier-platform");
const KEEP_BUILD = process.argv.includes("--keep");

try {
  rmSync(BUILD_DIR, { recursive: true, force: true });

  execFileSync(ZAPIER_BIN, ["build", "--skip-dep-install"], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });

  if (!existsSync(BUILD_ZIP)) {
    throw new Error("zapier-platform build did not produce build/build.zip");
  }

  const listing = execFileSync("unzip", ["-Z1", BUILD_ZIP], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const requiredEntries = [
    "dist/index.js",
    "dist/version.js",
    "definition.json",
    "package.json",
    "zapierwrapper.js",
  ];
  const missing = requiredEntries.filter((entry) => !listing.includes(entry));
  if (missing.length > 0) {
    throw new Error(
      `build/build.zip is missing required entries: ${missing.join(", ")}`
    );
  }

  const distJsCount = listing.filter(
    (entry) => entry.startsWith("dist/") && entry.endsWith(".js")
  ).length;
  if (distJsCount < 25) {
    throw new Error(
      `Expected >= 25 compiled dist/*.js files in build/build.zip, found ${String(distJsCount)}`
    );
  }

  console.log(
    `Verified build/build.zip (${String(listing.length)} total entries, ${String(distJsCount)} dist/*.js files)`
  );
} finally {
  if (!KEEP_BUILD) {
    rmSync(BUILD_DIR, { recursive: true, force: true });
  }
}
