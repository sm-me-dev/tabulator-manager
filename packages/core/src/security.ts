const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#039;",
};

const SAFE_URL_PROTOCOLS = new Set(["http:", "https:"]);

/**
 * Escape untrusted text for safe insertion into HTML markup or attributes.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

/**
 * Validate and sanitize a URL destination or image source.
 * Allows only `http:`, `https:`, or single-slash/relative paths when enabled.
 * Rejects `javascript:`, `vbscript:`, `data:`, `file:`, and protocol-relative URLs.
 */
export function sanitizeUrl(
  rawUrl: unknown,
  options: { baseUrl?: string; allowRelative?: boolean } = {}
): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Reject control characters (newlines, tabs, null bytes) used to obfuscate schemes.
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null;

  const allowRelative = options.allowRelative !== false;

  // Protocol-relative URLs like //evil.example could redirect unexpectedly when relative is expected.
  if (trimmed.startsWith("//")) {
    return null;
  }

  // Explicitly check for scheme prefix.
  const schemeMatch = /^([a-zA-Z][a-zA-Z\d+\-.]*):/.exec(trimmed);
  if (schemeMatch) {
    const scheme = `${schemeMatch[1].toLowerCase()}:`;
    if (!SAFE_URL_PROTOCOLS.has(scheme)) {
      return null;
    }
    try {
      return new URL(trimmed).toString();
    } catch {
      return null;
    }
  }

  if (!allowRelative) {
    return null;
  }

  if (options.baseUrl) {
    try {
      const base = new URL(options.baseUrl);
      if (!SAFE_URL_PROTOCOLS.has(base.protocol)) return null;
      const resolved = new URL(trimmed, base);
      if (!SAFE_URL_PROTOCOLS.has(resolved.protocol)) return null;
      return resolved.toString();
    } catch {
      return null;
    }
  }

  // Relative URL without scheme.
  if (trimmed.startsWith("/") || trimmed.startsWith("./") || trimmed.startsWith("../") || !trimmed.includes(":")) {
    return trimmed;
  }

  return null;
}

/**
 * Safely read a nested dotted property path without prototype pollution.
 */
export function getNestedProperty(obj: unknown, path: string | undefined): unknown {
  if (obj === null || obj === undefined || !path) return undefined;
  const segments = path.split(".");
  let current: unknown = obj;

  for (const segment of segments) {
    if (segment === "__proto__" || segment === "constructor" || segment === "prototype") {
      return undefined;
    }
    if (Array.isArray(current)) {
      current = current
        .map((item) =>
          item && typeof item === "object" && Object.prototype.hasOwnProperty.call(item, segment)
            ? (item as Record<string, unknown>)[segment]
            : undefined
        )
        .filter((v) => v !== undefined);
    } else if (
      current !== null &&
      typeof current === "object" &&
      Object.prototype.hasOwnProperty.call(current, segment)
    ) {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }

  return current;
}
