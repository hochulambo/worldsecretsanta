import Link from "next/link";
import { SiteShell } from "@/components/site-shell";
import { SiteSocialPreview } from "@/components/site-social-preview";
import { localeHref } from "@/i18n/locales";
import { requestLocale } from "@/i18n/request-locale";
import { t } from "@/i18n/translate";

export default async function NotFound() {
  const locale = await requestLocale();
  return (
    <SiteShell>
      <SiteSocialPreview />
      <div className="letter p-8 text-center">
        <img src="/logo/logo-icon.png" alt="" className="mx-auto h-28 w-28 object-contain" />
        <h1 className="display mt-3 text-4xl">{t(locale, "missing.title")}</h1>
        <p className="mt-3 text-[var(--muted)]">{t(locale, "missing.body")}</p>
        <Link href={localeHref(locale, "/")} className="btn-red mt-6">
          {t(locale, "missing.back")}
        </Link>
      </div>
    </SiteShell>
  );
}
