const MAX_URL_LENGTH = 2_000;
const BLOCKED_REASON = "URL must be a public http or https address";
const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata",
  "metadata.google.internal",
  "metadata.google.com",
]);

export type DnsOutcome = "public" | "blocked" | "nxdomain" | "unavailable";
export type DnsCombined = "public" | "blocked" | "nxdomain" | "unavailable";

export type ParsedUrl =
  | { kind: "invalid"; reason: string }
  | { kind: "blocked" }
  | { kind: "ip"; url: string }
  | { kind: "name"; url: string; hostname: string };

type DnsAnswer = { type?: number; data?: string };
type DnsPayload = { Status?: number; Answer?: DnsAnswer[] };

export function parseMonitorUrl(raw: string): ParsedUrl {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_URL_LENGTH) {
    return { kind: "invalid", reason: BLOCKED_REASON };
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { kind: "invalid", reason: BLOCKED_REASON };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { kind: "invalid", reason: BLOCKED_REASON };
  }
  if (url.username || url.password) return { kind: "blocked" };
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host || isBlockedHostname(host) || isAmbiguousLiteral(host)) return { kind: "blocked" };
  url.hash = "";
  if (looksLikeIpv4(host) || host.includes(":")) {
    if (!isPublicAddress(host)) return { kind: "blocked" };
    return { kind: "ip", url: url.href };
  }
  return { kind: "name", url: url.href, hostname: host };
}

export function isPublicAddress(host: string): boolean {
  const ipv4 = canonicalIpv4(host);
  if (ipv4) return !isBlockedIpv4(ipv4);
  const groups = ipv6Groups(host);
  if (!groups) return false;
  return !isBlockedIpv6(groups);
}

export function addressesFromDns(payload: unknown, type: "A" | "AAAA"): DnsOutcome {
  if (!payload || typeof payload !== "object") return "unavailable";
  const body = payload as DnsPayload;
  if (body.Status === 3) return "nxdomain";
  if (body.Status !== 0 || !Array.isArray(body.Answer)) return "unavailable";
  const recordType = type === "A" ? 1 : 28;
  const addresses = body.Answer.filter((answer) => answer.type === recordType && typeof answer.data === "string");
  if (addresses.length === 0) return "nxdomain";
  for (const answer of addresses) {
    if (!answer.data || !isPublicAddress(answer.data)) return "blocked";
  }
  return "public";
}

export function combineDns(ipv4: DnsOutcome, ipv6: DnsOutcome): DnsCombined {
  if (ipv4 === "blocked" || ipv6 === "blocked") return "blocked";
  if (ipv4 === "public" || ipv6 === "public") return "public";
  if (ipv4 === "unavailable" || ipv6 === "unavailable") return "unavailable";
  return "nxdomain";
}

export async function resolveHost(host: string, fetchImpl: typeof fetch = fetch): Promise<DnsCombined> {
  const ipv4 = await cloudflareResolve(host, "A", fetchImpl);
  if (ipv4 === "blocked") return "blocked";
  const ipv6 = await cloudflareResolve(host, "AAAA", fetchImpl);
  return combineDns(ipv4, ipv6);
}

export async function cloudflareResolve(
  host: string,
  type: "A" | "AAAA",
  fetchImpl: typeof fetch = fetch,
): Promise<DnsOutcome> {
  const endpoint = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`;
  try {
    const response = await fetchImpl(endpoint, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return "unavailable";
    }
    return addressesFromDns(await response.json(), type);
  } catch {
    return "unavailable";
  }
}

function isBlockedHostname(host: string): boolean {
  if (BLOCKED_HOSTS.has(host)) return true;
  return host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal");
}

function isAmbiguousLiteral(host: string): boolean {
  return /^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host);
}

function looksLikeIpv4(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

function canonicalIpv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    octets.push(octet);
  }
  return octets;
}

function isBlockedIpv4(octets: number[]): boolean {
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return a >= 224;
}

function ipv6Groups(host: string): number[] | null {
  let value = host.toLowerCase();
  if (value.startsWith("[") && value.endsWith("]")) value = value.slice(1, -1);
  const zone = value.indexOf("%");
  if (zone !== -1) value = value.slice(0, zone);
  const mapped = value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return mappedIpv4(mapped[1]);
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = splitGroups(halves[0]);
  const right = halves.length === 2 ? splitGroups(halves[1]) : [];
  if (!left || !right) return null;
  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && left.length + right.length >= 8) return null;
  const missing = 8 - (left.length + right.length);
  return [...left, ...Array(missing).fill(0), ...right];
}

function mappedIpv4(host: string): number[] | null {
  const octets = canonicalIpv4(host);
  if (!octets) return null;
  return [0, 0, 0, 0, 0, 0xffff, (octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]];
}

function splitGroups(value: string): number[] | null {
  if (!value) return [];
  const parts = value.split(":");
  const groups: number[] = [];
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}

function isBlockedIpv6(groups: number[]): boolean {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  if (groups.every((group) => group === 0)) return true;
  if (groups.slice(0, 7).every((group) => group === 0) && g7 === 1) return true;
  if (g0 >= 0xfe80 && g0 <= 0xfebf) return true;
  if ((g0 & 0xfe00) === 0xfc00) return true;
  if ((g0 & 0xff00) === 0xff00) return true;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return isBlockedIpv4([(g6 >> 8) & 255, g6 & 255, (g7 >> 8) & 255, g7 & 255]);
  }
  return false;
}
