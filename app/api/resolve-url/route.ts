import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const MAX_HOPS = 5;
const REQUEST_TIMEOUT_MS = 8000;

function isAllowedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === "localhost" ||
    h === "stamprally-nvgr.vercel.app" ||
    h.endsWith(".vercel.app")
  );
}

// Range privati/riservati (anti-SSRF). BlockList copre anche gli IPv4 mappati in IPv6.
const privateRanges = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3],
] as const) {
  privateRanges.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 127], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
] as const) {
  privateRanges.addSubnet(net, prefix, "ipv6");
}

function isPrivateAddress(address: string): boolean {
  return privateRanges.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");
}

async function isBlockedHost(hostname: string): Promise<boolean> {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".lan")) {
    return true;
  }
  if (isIP(h)) return isPrivateAddress(h);

  // Un dominio pubblico può puntare a un IP interno: controlla anche il DNS
  try {
    const addresses = await lookup(h, { all: true });
    return addresses.some(({ address }) => isPrivateAddress(address));
  } catch {
    return true;
  }
}

export async function GET(request: NextRequest) {
  // Usata solo dallo scanner, che richiede il login
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) {
    return NextResponse.json({ url: null, error: "unauthorized" }, { status: 401 });
  }

  const raw = request.nextUrl.searchParams.get("url");
  if (!raw) {
    return NextResponse.json({ url: null, error: "missing url" }, { status: 400 });
  }

  let currentUrl: URL;
  try {
    currentUrl = new URL(raw);
  } catch {
    return NextResponse.json({ url: null, error: "invalid url" }, { status: 400 });
  }

  if (!/^https?:\/\//i.test(currentUrl.toString())) {
    return NextResponse.json({ url: null, error: "unsupported protocol" }, { status: 400 });
  }

  if (await isBlockedHost(currentUrl.hostname)) {
    return NextResponse.json({ url: null, error: "blocked host" }, { status: 400 });
  }

  let current = currentUrl.toString();

  for (let i = 0; i < MAX_HOPS; i++) {
    let res: Response;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      res = await fetch(current, {
        redirect: "manual",
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timeout);
    } catch {
      return NextResponse.json({ url: null });
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) break;
      const next = new URL(location, current);
      if (!/^https?:$/.test(next.protocol) || (await isBlockedHost(next.hostname))) {
        return NextResponse.json({ url: null });
      }
      current = next.toString();
      continue;
    }
    break;
  }

  try {
    const final = new URL(current);
    return NextResponse.json({ url: isAllowedHost(final.hostname) ? current : null });
  } catch {
    return NextResponse.json({ url: null });
  }
}