import { MAX_ZAPIER_ERROR_CHARS } from "./constants.js";

/**
 * Truncates user-facing error messages to <= 250 characters so Zapier
 * does not clip critical guidance mid-sentence.
 */
export function truncateErrorMessage(message: string): string {
  const normalized = message.replace(/\s+/gu, " ").trim();
  if (normalized.length <= MAX_ZAPIER_ERROR_CHARS) {
    return normalized;
  }
  return `${normalized.slice(0, MAX_ZAPIER_ERROR_CHARS - 3).trimEnd()}...`;
}

/**
 * Parses an optional string under `flags.cleanInputData = false`,
 * treating empty or whitespace-only values as `undefined`.
 */
export function parseOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Parses an optional integer (accepting numbers or trimmed integer strings).
 * Returns `undefined` for empty/null/undefined values, and throws a descriptive
 * error via `onError` when a non-empty value is not a valid integer within bounds.
 */
export function parseOptionalInt(
  value: unknown,
  fieldLabel: string,
  options: {
    readonly min?: number;
    readonly max?: number;
    readonly onError: (message: string) => never;
  }
): number | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "string" && value.trim() === "") {
    return undefined;
  }

  let parsed: number;
  if (typeof value === "number") {
    parsed = value;
  } else if (typeof value === "string") {
    if (!/^-?\d+$/u.test(value.trim())) {
      options.onError(`${fieldLabel} must be a whole number.`);
    }
    parsed = Number.parseInt(value.trim(), 10);
  } else {
    options.onError(`${fieldLabel} must be a whole number.`);
  }

  if (!Number.isSafeInteger(parsed)) {
    options.onError(`${fieldLabel} must be a valid integer.`);
  }
  if (options.min !== undefined && parsed < options.min) {
    options.onError(`${fieldLabel} must be at least ${String(options.min)}.`);
  }
  if (options.max !== undefined && parsed > options.max) {
    options.onError(`${fieldLabel} must be at most ${String(options.max)}.`);
  }
  return parsed;
}

/**
 * Parses an optional boolean (handles native booleans as well as "true"/"false"/"1"/"0").
 */
export function parseOptionalBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (value === 1) return true;
    if (value === 0) return false;
    return undefined;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "yes") {
      return true;
    }
    if (normalized === "false" || normalized === "0" || normalized === "no") {
      return false;
    }
  }
  return undefined;
}

/**
 * Parses a Zapier `list: true` string input into a deduplicated/trimmed array
 * of non-empty strings.
 */
export function parseStringList(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  const items = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  for (const item of items) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed.length > 0) {
        out.push(trimmed);
      }
    }
  }
  return out;
}

/**
 * Normalizes a date/datetime input to a UTC ISO-8601 string with `Z` offset.
 */
export function parseIsoDateTime(
  value: unknown,
  fieldLabel: string,
  onError: (message: string) => never
): string {
  const raw = parseOptionalString(value);
  if (!raw) {
    onError(`${fieldLabel} is required.`);
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    onError(`${fieldLabel} must be a valid ISO-8601 date and time.`);
  }
  return parsed.toISOString();
}

/**
 * Validates and normalizes Peal profile metadata (max 50 keys, <= 64-char keys,
 * <= 512-char string values).
 */
export function parseProfileMetadata(
  value: unknown,
  onError: (message: string) => never
): Record<string, string> | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const out: Record<string, string> = {};
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(value)) {
    const key = rawKey.trim();
    if (key.length === 0) {
      continue;
    }
    if (key.length > 64) {
      onError(`Metadata key "${key.slice(0, 20)}..." exceeds 64 characters.`);
    }
    const stringVal =
      rawVal === undefined || rawVal === null ? "" : String(rawVal).trim();
    if (stringVal.length === 0) {
      continue;
    }
    if (stringVal.length > 512) {
      onError(`Metadata value for "${key}" exceeds 512 characters.`);
    }
    count += 1;
    if (count > 50) {
      onError("Profile metadata supports at most 50 key-value pairs.");
    }
    out[key] = stringVal;
  }

  return count > 0 ? out : undefined;
}

/**
 * Ensures an HTTP URL string is a valid `https://` URL (or optional localhost for dev links).
 */
export function parseHttpsUrl(
  value: unknown,
  fieldLabel: string,
  options: {
    readonly allowLocalhostHttp?: boolean;
    readonly maxLength?: number;
    readonly onError: (message: string) => never;
  }
): string {
  const raw = parseOptionalString(value);
  if (!raw) {
    options.onError(`${fieldLabel} is required.`);
  }
  if (options.maxLength !== undefined && raw.length > options.maxLength) {
    options.onError(
      `${fieldLabel} must be at most ${String(options.maxLength)} characters.`
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    options.onError(`${fieldLabel} must be a valid HTTPS URL.`);
  }
  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    options.allowLocalhostHttp === true &&
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  if (!isHttps && !isLocalHttp) {
    options.onError(`${fieldLabel} must start with https://.`);
  }
  return raw;
}
