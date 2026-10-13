import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

function parseIPv4(address: string): number[] | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return nums.every((n) => n >= 0 && n <= 255) ? nums : null;
}

/** True when the IPv4 address is loopback, private, link-local, CGNAT, multicast, reserved or unspecified. */
export function isPrivateIPv4(address: string): boolean {
  const n = parseIPv4(address);
  if (!n) return true;
  const [a, b] = n;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** True when the IPv6 address is loopback, unique-local, link-local, multicast, unspecified or maps to a private IPv4. */
export function isPrivateIPv6(address: string): boolean {
  const lower = address.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (lower === "::" || lower === "::1") return true;
  const mapped = lower.match(/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  const mappedHex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isPrivateIPv4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  const first = parseInt(lower.split(":")[0] || "0", 16);
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (first & 0xffc0) === 0xfe80 || // fe80::/10 link local
    (first & 0xff00) === 0xff00 // multicast
  );
}

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isPrivateIPv4(address);
  if (family === 6) return isPrivateIPv6(address);
  return true;
}

export type UrlPolicy = {
  /** Allow http:// in addition to https:// */
  allowHttp?: boolean;
  /** Allow loopback/private destinations (local development, self-hosted LLM). */
  allowPrivate?: boolean;
  /** If set, hostname must equal or be a subdomain of one of these. */
  allowedHostSuffixes?: string[];
  /** Resolve DNS and verify every address (guards DNS names that point inside). Default true. */
  resolveDns?: boolean;
};

export function hostMatchesSuffix(hostname: string, suffixes: string[]): boolean {
  const host = hostname.toLowerCase();
  return suffixes.some((s) => {
    const suffix = s.toLowerCase().replace(/^\./, "");
    return host === suffix || host.endsWith(`.${suffix}`);
  });
}

/** Validates the URL shape and host synchronously (no DNS). Returns the parsed URL. */
export function validateUrlShape(raw: string, policy: UrlPolicy = {}): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("Invalid URL");
  }
  if (url.protocol !== "https:" && !(policy.allowHttp && url.protocol === "http:")) {
    throw new UnsafeUrlError("URL must use https");
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError("URL must not contain credentials");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (policy.allowedHostSuffixes && !hostMatchesSuffix(host, policy.allowedHostSuffixes)) {
    throw new UnsafeUrlError("URL host is not allowed");
  }
  if (!policy.allowPrivate) {
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
      throw new UnsafeUrlError("URL host is not allowed");
    }
    if (isIP(host) && isPrivateAddress(host)) {
      throw new UnsafeUrlError("URL points to a private or reserved address");
    }
    // Numeric-looking hosts such as 2130706433 or 0x7f.1 are normalised by WHATWG URL to dotted form, covered above.
  }
  return url;
}

/** Full check including DNS resolution of every returned address. */
export async function assertSafeOutboundUrl(raw: string, policy: UrlPolicy = {}): Promise<URL> {
  const url = validateUrlShape(raw, policy);
  if (policy.allowPrivate || policy.resolveDns === false) return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return url;
  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new UnsafeUrlError("URL host could not be resolved");
  }
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
    throw new UnsafeUrlError("URL resolves to a private or reserved address");
  }
  return url;
}

export const ICLOUD_HOST_SUFFIXES = ["icloud.com"];

export function icloudUrlPolicy(): UrlPolicy {
  const extra = (process.env.ICLOUD_CALDAV_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return { allowedHostSuffixes: [...ICLOUD_HOST_SUFFIXES, ...extra] };
}

/** Policy for user supplied LLM endpoints. Private hosts are allowed outside production unless disabled. */
export function llmUrlPolicy(): UrlPolicy {
  const flag = process.env.LLM_ALLOW_PRIVATE_HOSTS;
  const allowPrivate = flag ? flag === "true" : process.env.NODE_ENV !== "production";
  return { allowHttp: allowPrivate, allowPrivate };
}
