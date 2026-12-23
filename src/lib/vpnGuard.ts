import type { NextFunction, Request, Response } from 'express';

export const ADMIN_VPN_ERROR_CODE = 'ADMIN_VPN_REQUIRED';
export const ADMIN_VPN_ERROR_MESSAGE =
  'Admin pages are restricted to the local VPN.';

export const DEFAULT_ADMIN_VPN_CIDRS = [
  '127.0.0.1/32',
  '::1/128',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '100.64.0.0/10',
  'fc00::/7',
  'fe80::/10',
] as const;

type ParsedIp =
  | { version: 4; value: number }
  | { version: 6; value: bigint };

type ParsedCidr =
  | { version: 4; network: number; mask: number }
  | { version: 6; network: bigint; mask: bigint };

const warnedInvalidCidrs = new Set<string>();

function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;

  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    result = ((result << 8) | octet) >>> 0;
  }
  return result >>> 0;
}

function parseIpv6ToBigInt(rawIp: string): bigint | null {
  const zoneIndex = rawIp.indexOf('%');
  const withoutZone = zoneIndex >= 0 ? rawIp.slice(0, zoneIndex) : rawIp;
  let candidate = withoutZone.toLowerCase();

  if (!candidate || !candidate.includes(':')) return null;

  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:192.168.1.5) into two hextets
  const lastColon = candidate.lastIndexOf(':');
  const tail = candidate.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseIpv4ToUint32(tail);
    if (v4 === null) return null;
    const high = ((v4 >>> 16) & 0xffff).toString(16);
    const low = (v4 & 0xffff).toString(16);
    candidate = `${candidate.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const doubleColonParts = candidate.split('::');
  if (doubleColonParts.length > 2) return null;

  const leftParts = doubleColonParts[0]
    ? doubleColonParts[0].split(':')
    : [];
  const rightParts =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(':')
      : [];

  let hextets: string[];
  if (doubleColonParts.length === 2) {
    const missing = 8 - (leftParts.length + rightParts.length);
    if (missing < 1) return null;
    hextets = [...leftParts, ...Array<string>(missing).fill('0'), ...rightParts];
  } else {
    if (leftParts.length !== 8) return null;
    hextets = leftParts;
  }

  let value = 0n;
  for (const part of hextets) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    value = (value << 16n) | BigInt(parseInt(part, 16));
  }
  return value;
}

function isIpv4MappedIpv6(value: bigint): boolean {
  return value >> 32n === 0xffffn;
}

function parseRawIp(rawIp: string): ParsedIp | null {
  let cleaned = rawIp.trim();
  if (!cleaned) return null;

  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    cleaned = cleaned.slice(1, -1);
  }

  const v4 = parseIpv4ToUint32(cleaned);
  if (v4 !== null) {
    return { version: 4, value: v4 };
  }

  const v6 = parseIpv6ToBigInt(cleaned);
  if (v6 !== null) {
    if (isIpv4MappedIpv6(v6)) {
      return { version: 4, value: Number(v6 & 0xffffffffn) >>> 0 };
    }
    return { version: 6, value: v6 };
  }

  return null;
}

function createIpv4Mask(prefix: number): number {
  if (prefix === 0) return 0;
  return (0xffffffff << (32 - prefix)) >>> 0;
}

function createIpv6Mask(prefix: number): bigint {
  if (prefix === 0) return 0n;
  const allOnes = (1n << 128n) - 1n;
  return (allOnes << BigInt(128 - prefix)) & allOnes;
}

function parseCidrRule(entry: string): ParsedCidr | null {
  const trimmed = entry.trim();
  if (!trimmed) return null;

  const slashIdx = trimmed.indexOf('/');
  const ipPart = slashIdx >= 0 ? trimmed.slice(0, slashIdx).trim() : trimmed;
  const prefixPart = slashIdx >= 0 ? trimmed.slice(slashIdx + 1).trim() : null;

  if (prefixPart !== null && !/^\d{1,3}$/.test(prefixPart)) {
    return null;
  }

  const v4 = parseIpv4ToUint32(ipPart);
  if (v4 !== null) {
    const prefix = prefixPart === null ? 32 : Number(prefixPart);
    if (prefix < 0 || prefix > 32) return null;
    const mask = createIpv4Mask(prefix);
    return { version: 4, network: (v4 & mask) >>> 0, mask };
  }

  const v6 = parseIpv6ToBigInt(ipPart);
  if (v6 !== null) {
    const prefix = prefixPart === null ? 128 : Number(prefixPart);
    if (prefix < 0 || prefix > 128) return null;
    if (isIpv4MappedIpv6(v6) && prefix >= 96) {
      const mappedPrefix = prefix - 96;
      const mappedIp = Number(v6 & 0xffffffffn) >>> 0;
      const mask = createIpv4Mask(mappedPrefix);
      return { version: 4, network: (mappedIp & mask) >>> 0, mask };
    }
    const mask = createIpv6Mask(prefix);
    return { version: 6, network: v6 & mask, mask };
  }

  return null;
}

export function isAdminVpnLockdownEnabled(
  rawValue = process.env.ADMIN_VPN_LOCKDOWN_ENABLED
): boolean {
  const normalized = (rawValue || '').trim().toLowerCase();
  if (
    normalized === 'false' ||
    normalized === '0' ||
    normalized === 'no' ||
    normalized === 'off'
  ) {
    return false;
  }
  return true;
}

export function parseTrustProxySetting(
  rawValue = process.env.TRUST_PROXY
): boolean | number | string {
  const trimmed = (rawValue || '').trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'off') {
    return false;
  }
  if (lower === 'true' || lower === 'yes' || lower === 'on') {
    return true;
  }
  if (/^\d+$/.test(trimmed)) {
    const hops = Number(trimmed);
    return hops > 0 ? hops : false;
  }
  return trimmed;
}

export function isTrustProxyEnabled(
  rawValue = process.env.TRUST_PROXY
): boolean {
  return parseTrustProxySetting(rawValue) !== false;
}

export function getAdminAllowedCidrs(
  rawValue = process.env.ADMIN_ALLOWED_CIDRS
): string[] {
  const trimmed = (rawValue || '').trim();
  if (!trimmed) {
    return [...DEFAULT_ADMIN_VPN_CIDRS];
  }
  return trimmed
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function isIpInAllowedCidrs(
  rawIp: string | undefined | null,
  cidrs: readonly string[]
): boolean {
  if (!rawIp || cidrs.length === 0) return false;

  const parsedIp = parseRawIp(rawIp);
  if (!parsedIp) return false;

  for (const cidr of cidrs) {
    const rule = parseCidrRule(cidr);
    if (!rule) {
      if (!warnedInvalidCidrs.has(cidr)) {
        warnedInvalidCidrs.add(cidr);
        console.warn(`Ignoring invalid ADMIN_ALLOWED_CIDRS entry: "${cidr}"`);
      }
      continue;
    }
    if (rule.version !== parsedIp.version) continue;
    if (rule.version === 4 && parsedIp.version === 4) {
      if (((parsedIp.value & rule.mask) >>> 0) === rule.network) {
        return true;
      }
    } else if (rule.version === 6 && parsedIp.version === 6) {
      if ((parsedIp.value & rule.mask) === rule.network) {
        return true;
      }
    }
  }

  return false;
}

export function resolveClientIp(req: Request): string {
  if (isTrustProxyEnabled()) {
    return req.ip || req.socket?.remoteAddress || '';
  }
  return req.socket?.remoteAddress || '';
}

export function isRequestFromAdminVpn(req: Request): boolean {
  if (!isAdminVpnLockdownEnabled()) {
    return true;
  }
  const clientIp = resolveClientIp(req);
  const allowedCidrs = getAdminAllowedCidrs();
  return isIpInAllowedCidrs(clientIp, allowedCidrs);
}

export function requireAdminVpn(
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (!isRequestFromAdminVpn(req)) {
    return res.status(403).json({
      error: ADMIN_VPN_ERROR_MESSAGE,
      code: ADMIN_VPN_ERROR_CODE,
    });
  }
  next();
}
