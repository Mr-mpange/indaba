import { isIP } from 'net';
import { lookup } from 'node:dns/promises';

type ResolvedAddress = { address: string; family: number };
type AddressResolver = (hostname: string, options: { all: true; verbatim: true }) => Promise<ResolvedAddress[]>;

function isLoopback(address: string) { const normalized = address.toLowerCase().replace(/^\[|\]$/g, ''); return normalized === '127.0.0.1' || normalized === '::1' || normalized.startsWith('127.'); }
function assertSafeResolvedAddress(address: string, allowLoopback: boolean) {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, '');
  if (allowLoopback && isLoopback(normalized)) return;
  const version = isIP(normalized);
  if (version === 4) {
    const [a, b] = normalized.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224) throw new Error('Resolved integration endpoint is private or non-routable');
  }
  if (version === 6 && (normalized === '::' || normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80') || normalized.startsWith('::ffff:'))) throw new Error('Resolved integration endpoint is private or non-routable');
  if (version === 0) throw new Error('Resolved integration endpoint is not an IP address');
}

async function assertResolved(raw: string, allowLoopback: boolean, resolver: AddressResolver = lookup) {
  const url = new URL(raw);
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const localLiteral = isLoopback(hostname);
  const addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await resolver(hostname, { all: true, verbatim: true });
  if (!addresses.length) throw new Error('Integration endpoint did not resolve to an address');
  for (const resolved of addresses) assertSafeResolvedAddress(resolved.address, allowLoopback && localLiteral);
  return url;
}

export function assertSafeExternalEndpoint(raw: string) {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('Integration endpoint is invalid'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Integration endpoint is not allowed');
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal') || hostname === 'metadata.google.internal' || hostname === 'metadata') throw new Error('Private integration endpoints are not allowed');
  const version = isIP(hostname);
  if (version === 4) {
    const octets = hostname.split('.').map(Number); const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224) throw new Error('Private integration endpoints are not allowed');
  }
  if (version === 6 && (hostname === '::1' || hostname.startsWith('fc') || hostname.startsWith('fd') || hostname.startsWith('fe80') || hostname.startsWith('::ffff:'))) throw new Error('Private integration endpoints are not allowed');
  return url;
}

export async function assertSafeResolvedExternalEndpoint(raw: string, resolver?: AddressResolver) {
  assertSafeExternalEndpoint(raw);
  return assertResolved(raw, false, resolver);
}

export async function assertSafeResolvedProviderEndpoint(raw: string, resolver?: AddressResolver) {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('Provider URL is invalid'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Provider URL is not allowed');
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!isLoopback(hostname) && (hostname === 'metadata' || hostname === 'metadata.google.internal' || hostname.endsWith('.internal') || hostname.endsWith('.local'))) throw new Error('Provider URL is not allowed');
  return assertResolved(raw, true, resolver);
}
