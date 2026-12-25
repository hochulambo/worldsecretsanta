import { clearSessionCookie, destroySession, SESSION_COOKIE } from "@/lib/auth";
import { assertSameOriginWrite, json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  await destroySession(match?.[1] ? decodeURIComponent(match[1]) : undefined);
  const response = json({ ok: true });
  response.headers.set("set-cookie", clearSessionCookie());
  return response;
}
