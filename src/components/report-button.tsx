"use client";

import { useState } from "react";
import { localeRequestHeaders } from "@/i18n/locales";
import { useLocale } from "./locale-provider";

export function ReportButton({
  wishId,
  listing,
}: {
  wishId: string;
  listing?: boolean;
}) {
  const { t, locale } = useLocale();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="mt-4">
      <button className="tap text-sm font-bold text-[var(--red)] underline" onClick={() => setOpen((value) => !value)}>
        {listing ? t("charity.report") : t("wish.report")}
      </button>
      {open && (
        <form
          className="mt-2 space-y-2"
          onSubmit={async (event) => {
            event.preventDefault();
            const response = await fetch("/api/reports", {
              method: "POST",
              credentials: "include",
              headers: { "content-type": "application/json", ...localeRequestHeaders(locale) },
              body: JSON.stringify({ wishId, reason }),
            });
            const data = (await response.json()) as { error?: string };
            setMessage(response.ok ? t("wish.reportOk") : (data.error ?? t("wish.reportFail")));
          }}
        >
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            className="field"
            rows={3}
            placeholder={t("wish.reportWhy")}
          />
          <button className="btn-pine">{t("wish.reportSend")}</button>
          {message && <p className="text-sm font-bold text-[var(--pine)]">{message}</p>}
        </form>
      )}
    </div>
  );
}
