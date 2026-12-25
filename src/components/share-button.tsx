"use client";

import { X_ACCOUNT } from "@/lib/brand";
import { useLocale } from "./locale-provider";

export function ShareButton({ text, url }: { text: string; url: string }) {
  const { t } = useLocale();
  return (
    <button
      className="btn-red mt-8"
      onClick={() => {
        const intent = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}&via=${encodeURIComponent(X_ACCOUNT.via)}`;
        window.open(intent, "_blank", "noopener,noreferrer");
      }}
    >
      {t("granted.shareX")}
    </button>
  );
}
