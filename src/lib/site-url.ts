import { isPublishedApp } from "./config";

/** Public home of the site. Override with PUBLIC_SITE_URL. */
export const DEFAULT_PUBLIC_SITE_URL = "https://worldsecretsanta.xyz";

function normalizeOrigin(value: string | null | undefined): string | null {
  const raw = value?.trim() ?? "";
  if (raw === "") return null;
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function withWwwPair(origin: string): string[] {
  const url = new URL(origin);
  const host = url.hostname;
  const port = url.port ? `:${url.port}` : "";
  const origins = [url.origin];
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return origins;
  if (host.startsWith("www.")) {
    origins.push(`${url.protocol}//${host.slice(4)}${port}`);
  } else if (host.includes(".")) {
    origins.push(`${url.protocol}//www.${host}${port}`);
  }
  return origins;
}

function configuredPublicUrl(): string | null {
  return (
    normalizeOrigin(process.env.PUBLIC_SITE_URL) ??
    normalizeOrigin(process.env.CANONICAL_URL) ??
    normalizeOrigin(process.env.PUBLIC_URL)
  );
}

function platformOrigins(): string[] {
  const values = [
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_URL,
    process.env.PUBLIC_PREVIEW_URL,
  ];
  return values
    .map((value) => normalizeOrigin(value))
    .filter((value): value is string => value !== null);
}

function isLocalOrigin(origin: string): boolean {
  const host = new URL(origin).hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

export function publicSiteUrl(): string {
  const configured = configuredPublicUrl();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production" || isPublishedApp()) {
    return DEFAULT_PUBLIC_SITE_URL;
  }
  const port = process.env.PORT?.trim() || "3000";
  return `http://127.0.0.1:${port}`;
}

export function absoluteUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${publicSiteUrl()}${normalized}`;
}

export function localPreviewEnabled(): boolean {
  if (isPublishedApp()) return false;
  if (process.env.NODE_ENV === "production") return false;
  const vercelEnv = process.env.VERCEL_ENV?.trim() ?? "";
  if (vercelEnv === "production" || vercelEnv === "preview") return false;
  if ((process.env.VERCEL?.trim() ?? "") !== "") return false;
  return process.env.WISHGLOW_LOCAL_PREVIEW === "1";
}

export function allowedSignInOrigins(): Set<string> {
  const allowed = new Set<string>();
  for (const origin of withWwwPair(publicSiteUrl())) allowed.add(origin);
  for (const origin of platformOrigins()) {
    for (const item of withWwwPair(origin)) allowed.add(item);
  }
  const extra = process.env.PUBLIC_SITE_ORIGINS?.split(",") ?? [];
  for (const item of extra) {
    const origin = normalizeOrigin(item);
    if (!origin) continue;
    for (const alias of withWwwPair(origin)) allowed.add(alias);
  }
  allowed.add("http://127.0.0.1:3000");
  allowed.add("http://localhost:3000");
  allowed.add("http://127.0.0.1:3001");
  allowed.add("http://localhost:3001");
  return allowed;
}

export function resolveSignInOrigin(request: Request): string | null {
  const headerOrigin = normalizeOrigin(request.headers.get("origin"));
  if (!headerOrigin) return null;
  if (headerOrigin.startsWith("http://") && !isLocalOrigin(headerOrigin)) return null;
  if (allowedSignInOrigins().has(headerOrigin)) return headerOrigin;

  // Published and preview hosts are assigned by the platform and are not known
  // ahead of time. A same-origin browser request can only name the page the
  // visitor is actually on, including the custom domain or the published host.
  const site = request.headers.get("sec-fetch-site");
  if (
    (site === "same-origin" || site === "none") &&
    (headerOrigin.startsWith("https://") || isLocalOrigin(headerOrigin))
  ) {
    return headerOrigin;
  }
  return null;
}
