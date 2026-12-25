import { serverRpcUrl } from "@/lib/config";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ALLOWED = new Set([
  "getLatestBlockhash",
  "getRecentBlockhash",
  "sendTransaction",
  "getSignatureStatuses",
  "getFeeForMessage",
  "getAccountInfo",
  "getBalance",
]);

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  if (!(await rateLimit(`rpc:${clientIp(request)}`, 80, 60_000))) {
    return error("Too many network requests.", 429, request);
  }
  const body = (await request.json().catch(() => null)) as {
    method?: string;
    params?: unknown;
    id?: unknown;
    jsonrpc?: string;
  } | null;
  if (!body?.method || !ALLOWED.has(body.method)) {
    return error("This RPC method is not allowed.", 400, request);
  }
  const upstream = await fetch(serverRpcUrl(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: body.id ?? 1,
      method: body.method,
      params: body.params ?? [],
    }),
  });
  const text = await upstream.text();
  return new Response(text, {
    status: upstream.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export async function GET() {
  return json({ ok: true });
}
