import { X_ACCOUNT } from "@/lib/brand";

export function TwitterAccountMeta() {
  return (
    <>
      <meta name="twitter:site" content={X_ACCOUNT.handle} />
      <meta name="twitter:creator" content={X_ACCOUNT.handle} />
    </>
  );
}
