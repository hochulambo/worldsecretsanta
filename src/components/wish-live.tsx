"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { GiftPanel } from "@/components/gift-panel";
import { FundingBar } from "@/components/funding-bar";
import { useLocale } from "@/components/locale-provider";

type LiveWish = {
  id: string;
  status: string;
  fundedLamports: number | string;
  amountLamports: number | string;
  remainingLamports: number | string;
};

export function WishLive({
  wishId,
  fundedLamports,
  amountLamports,
  remainingLamports,
  minGiftSol,
  recipientWallet,
}: {
  wishId: string;
  fundedLamports: number | string;
  amountLamports: number | string;
  remainingLamports: number | string;
  minGiftSol: number;
  recipientWallet: string | null;
}) {
  const { t, href } = useLocale();
  const [wish, setWish] = useState<LiveWish>({
    id: wishId,
    status: "open",
    fundedLamports,
    amountLamports,
    remainingLamports,
  });

  const refresh = useCallback(async () => {
    const response = await fetch(`/api/wishes/${wishId}`).catch(() => null);
    if (!response?.ok) return;
    const data = (await response.json()) as { wish?: LiveWish };
    if (!data.wish) return;
    setWish(data.wish);
  }, [wishId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [refresh]);

  if (wish.status === "granted") {
    return (
      <div className="letter opened-card p-6">
        <p className="sticker-kicker sticker-kicker-red">{t("granted.kicker")}</p>
        <h2 className="display mt-3 text-3xl">{t("wish.already")}</h2>
        <Link className="btn-red mt-5" href={href(`/granted/${wish.id}`)}>
          {t("wish.openGranted")}
        </Link>
      </div>
    );
  }

  return (
    <>
      <FundingBar
        fundedLamports={wish.fundedLamports}
        amountLamports={wish.amountLamports}
        minGiftSol={minGiftSol}
      />
      <GiftPanel
        wishId={wishId}
        remainingLamports={wish.remainingLamports}
        minGiftSol={minGiftSol}
        recipientWallet={recipientWallet}
        onRecorded={() => void refresh()}
      />
    </>
  );
}
