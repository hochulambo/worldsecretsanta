import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { APP_NAME } from "@/lib/brand";
import { formatSol } from "@/lib/format";
import { getWish, latestGiftForWish } from "@/lib/wishes";
import { isLocale, type Locale } from "@/i18n/locales";
import { localeFromRequest } from "@/i18n/request-locale";
import { translateServerError } from "@/i18n/server-errors";
import { countryName, t } from "@/i18n/translate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const size = { width: 1200, height: 630 };

/** Runtime files live under the app root in dev, and under the standalone root in production. */
async function readRuntimeFile(relativePath: string): Promise<Buffer> {
  const roots = [process.cwd(), join(process.cwd(), ".next/standalone")];
  let lastError: unknown;
  for (const root of roots) {
    try {
      return await readFile(join(root, relativePath));
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

async function shareFonts(sample: string) {
  const fonts: { name: string; data: Buffer; weight: 400 | 700; style: "normal" }[] = [
    {
      name: "Noto Sans",
      data: await readRuntimeFile("src/fonts/NotoSans-Bold.ttf"),
      weight: 700,
      style: "normal",
    },
  ];
  if (/[\u0900-\u097F]/.test(sample)) {
    fonts.push({
      name: "Noto Sans Devanagari",
      data: await readRuntimeFile("src/fonts/NotoSansDevanagari-Bold.ttf"),
      weight: 700,
      style: "normal",
    });
  }
  if (/[\u3400-\u9FFF]/.test(sample)) {
    fonts.push({
      name: "Noto Sans SC",
      data: await readRuntimeFile("src/fonts/NotoSansSC-Regular.otf"),
      weight: 400,
      style: "normal",
    });
  }
  return fonts;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const url = new URL(request.url);
  const requested = url.searchParams.get("lang");
  const locale: Locale = isLocale(requested) ? requested : localeFromRequest(request);
  const { id } = await params;
  const wish = await getWish(id);
  if (!wish || wish.kind !== "personal" || wish.status !== "granted") {
    return new Response(translateServerError(locale, "Not found."), { status: 404 });
  }
  const gift = await latestGiftForWish(wish.id);
  const giverCountry = countryName(locale, gift?.giver_country, null) || null;
  const wishCountry = countryName(locale, wish.country_code, null) || null;
  const headline = giverCountry
    ? t(locale, "granted.headlineFrom", { country: giverCountry })
    : t(locale, "granted.headline");
  const present = await readRuntimeFile("public/art/opened-present.jpg");
  const presentSrc = `data:image/jpeg;base64,${present.toString("base64")}`;
  const logo = await readRuntimeFile("public/logo/logo-horizontal.png");
  const logoSrc = `data:image/png;base64,${logo.toString("base64")}`;
  const funded = formatSol(wish.funded_lamports, locale);
  const wishText = wish.body ?? t(locale, "granted.fallbackWish");
  const fonts = await shareFonts(`${headline} ${wishText} ${wishCountry ?? ""} ${giverCountry ?? ""}`);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: "linear-gradient(180deg, #7af0ff 0%, #5ce1e6 55%, #9dff7a 100%)",
          padding: 22,
          fontFamily: "Noto Sans, Noto Sans Devanagari, Noto Sans SC",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            background: "#ffe14a",
            color: "#1e272e",
            borderRadius: 28,
            border: "8px solid #1e272e",
            overflow: "hidden",
          }}
        >
          <img
            src={presentSrc}
            alt=""
            width={430}
            height={586}
            style={{ width: 430, height: 586, objectFit: "cover", objectPosition: "center" }}
          />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              flex: 1,
              padding: "28px 34px 26px",
              background: "#fffdf6",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div
                style={{
                  display: "flex",
                  alignSelf: "flex-start",
                  background: "#ff2a3b",
                  color: "#ffffff",
                  border: "4px solid #1e272e",
                  borderRadius: 999,
                  padding: "6px 14px",
                  fontSize: 20,
                  fontWeight: 700,
                }}
              >
                {t(locale, "granted.badge")}
              </div>
              <img
                src={logoSrc}
                width={360}
                height={110}
                alt={APP_NAME}
                style={{ width: 360, height: 110, objectFit: "contain", marginTop: 10 }}
              />
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ fontSize: 38, lineHeight: 1.12, fontWeight: 700 }}>{headline}</div>
              <div style={{ fontSize: 26, color: "#1e272e", marginTop: 14 }}>{wishText}</div>
              <div style={{ fontSize: 22, fontWeight: 700, marginTop: 12 }}>
                {t(locale, "granted.gifted", { amount: funded })}
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
              <div
                style={{
                  background: "#2ed573",
                  border: "4px solid #1e272e",
                  borderRadius: 999,
                  padding: "10px 16px",
                  fontSize: 20,
                  fontWeight: 700,
                }}
              >
                {t(locale, "granted.verifiedBadge")}
              </div>
              <div
                style={{
                  border: "4px solid #1e272e",
                  borderRadius: 999,
                  color: "#1e272e",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 18,
                  fontWeight: 700,
                  padding: "10px 16px",
                  background: "#5ce1e6",
                }}
              >
                {wishCountry ?? t(locale, "card.listOnly")}
              </div>
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}
