/** Announcement bar. On unless TOKEN_BANNER is the word off. Read at request time. */
export function tokenBannerEnabled(value: string | undefined = process.env.TOKEN_BANNER): boolean {
  return (value ?? "").trim().toLowerCase() !== "off";
}
