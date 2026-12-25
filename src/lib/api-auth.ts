import { walletFromRequest } from "./auth";
import { error } from "./http";

export async function requireWallet(
  request: Request,
): Promise<{ wallet: string } | Response> {
  const wallet = await walletFromRequest(request);
  if (!wallet) return error("Connect and sign in with your wallet first.", 401, request);
  return { wallet };
}
