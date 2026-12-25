import { requestLocale } from "@/i18n/request-locale";
import { t } from "@/i18n/translate";
import { TwitterAccountMeta } from "@/components/twitter-account-meta";
import { APP_NAME } from "@/lib/brand";

export async function SiteSocialPreview() {
  const locale = await requestLocale();
  const description = t(locale, "meta.description");
  return (
    <>
      <meta property="og:title" content={APP_NAME} />
      <meta property="og:description" content={description} />
      <meta property="og:image" content="/og.jpg" />
      <meta property="og:image:type" content="image/jpeg" />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta name="twitter:card" content="summary_large_image" />
      <TwitterAccountMeta />
      <meta name="twitter:title" content={APP_NAME} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content="/og.jpg" />
    </>
  );
}
