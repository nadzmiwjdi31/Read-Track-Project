import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

/** True for loopback, private, link-local, carrier-grade NAT, multicast and other non-public ranges. */
export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return blocked.check(ip, "ipv4");
  // IPv4 addresses can be written inside IPv6 ones (::ffff:127.0.0.1). No public site needs that form.
  if (/^(0{0,4}:){1,5}(0{0,4}:)?ffff:/i.test(ip)) return true;
  if (net.isIPv6(ip)) return blocked.check(ip, "ipv6");
  return true;
}
const blocked = new net.BlockList();
for (const [a, p] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(a, p, "ipv4");
for (const [a, p] of [["::", 128], ["::1", 128], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const)
  blocked.addSubnet(a, p, "ipv6");

type Lookup = typeof dns.lookup;

/** Resolves a name and refuses it if any answer is non-public. Used at connect time, so a DNS answer cannot change after the check. */
const publicLookup = ((host: string, options: dns.LookupAllOptions, cb: (e: Error | null, a?: unknown, f?: number) => void) => {
  dns.lookup(host, { ...options, all: true }, (err, list) => {
    if (err) return cb(err);
    if (list.length === 0 || list.some((a) => isPrivateAddress(a.address))) return cb(new Error("That address is not on the public internet."));
    if (options.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}) as unknown as Lookup;

export type Fetched = { url: string; contentType: string; body: Buffer };

/**
 * Downloads a user-supplied URL. Only public http(s) hosts are reachable: this runs on the server,
 * and without the check a pasted link could read services on the server's private network.
 */
export async function fetchPublic(
  input: string,
  { maxBytes = 45_000_000, timeoutMs = 25_000, lookup = publicLookup, allowIp = (ip: string) => !isPrivateAddress(ip) } = {},
): Promise<Fetched> {
  let url = new URL(input);
  for (let hop = 0; hop < 6; hop++) {
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http and https links can be imported.");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host) && !allowIp(host)) throw new Error("That address is not on the public internet.");
    const res = await request(url, { maxBytes, timeoutMs, lookup });
    if (res.redirect) {
      url = new URL(res.redirect, url);
      continue;
    }
    return { url: url.href, contentType: res.contentType, body: res.body };
  }
  throw new Error("The link redirects too many times.");
}

function request(url: URL, o: { maxBytes: number; timeoutMs: number; lookup: Lookup }) {
  return new Promise<{ redirect?: string; contentType: string; body: Buffer }>((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.get(url, {
      lookup: o.lookup,
      headers: { "user-agent": "Mozilla/5.0 (compatible; MindspaceReader/1.0)", accept: "text/html,application/pdf;q=0.9,*/*;q=0.8", "accept-encoding": "identity" },
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        return resolve({ redirect: res.headers.location, contentType: "", body: Buffer.alloc(0) });
      }
      if (status >= 400) {
        res.resume();
        return reject(new Error(`The site answered with an error (${status}). It may require a login or block automated reading.`));
      }
      const parts: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > o.maxBytes) {
          // Reject first: the response may already be complete, in which case destroying the request reports nothing.
          reject(new Error("The file behind this link is too large to import."));
          res.removeAllListeners("data");
          req.on("error", () => {});
          req.destroy();
          return;
        }
        parts.push(c);
      });
      res.on("aborted", () => reject(new Error("The connection closed before the page finished loading.")));
      res.on("end", () => resolve({ contentType: res.headers["content-type"] ?? "", body: Buffer.concat(parts) }));
      res.on("error", reject);
    });
    const timer = setTimeout(() => req.destroy(new Error("The site took too long to answer.")), o.timeoutMs);
    req.on("close", () => clearTimeout(timer));
    req.on("error", reject);
  });
}
