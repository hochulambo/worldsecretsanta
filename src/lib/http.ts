import { localeFromRequest } from "@/i18n/request-locale";
import { translateServerError } from "@/i18n/server-errors";

export function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export function error(message: string, status = 400, request?: Request): Response {
  const text = request ? translateServerError(localeFromRequest(request), message) : message;
  return json({ error: text }, status);
}

export function assertSameOriginWrite(request: Request): Response | null {
  if (request.method === "GET" || request.method === "HEAD") return null;
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return null;
  if (site && site !== "same-origin" && site !== "none") {
    return error("Cross-site request blocked.", 403, request);
  }
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") {
    return error("Missing origin.", 403, request);
  }
  return null;
}

export function requestOrigin(request: Request): string {
  const origin = request.headers.get("origin");
  if (origin && origin !== "null") return origin;
  const url = new URL(request.url);
  return url.origin;
}
