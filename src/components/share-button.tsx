"use client";

import { useLocale } from "./locale-provider";

export function ShareButton({ text, url }: { text: string; url: string }) {
  const { t } = useLocale();
  return (
    <button
      className="btn-red mt-8"
      onClick={() => {
        const intent = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
        window.open(intent, "_blank", "noopener,noreferrer");
      }}
    >
      {t("granted.shareX")}
    </button>
  );
}
