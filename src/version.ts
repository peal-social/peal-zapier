import { readFileSync } from "node:fs";

interface PackageManifest {
  readonly version: string;
}

const raw = readFileSync(new URL("../package.json", import.meta.url), "utf8");
const parsed = JSON.parse(raw) as PackageManifest;

export const APP_VERSION: string = parsed.version;
