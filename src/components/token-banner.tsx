import { requestLocale } from "@/i18n/request-locale";
import { t } from "@/i18n/translate";
import { tokenBannerEnabled } from "@/lib/token-banner";

export async function TokenBanner() {
  if (!tokenBannerEnabled()) return null;
  const locale = await requestLocale();
  return (
    <div className="token-banner" role="status">
      <p className="token-banner-lead">{t(locale, "token.lead")}</p>
      <p className="token-banner-note">{t(locale, "token.note")}</p>
    </div>
  );
}
