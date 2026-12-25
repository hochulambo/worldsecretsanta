import { tgbApiBaseUrl, tgbCredentialsPresent } from "./config";

export type TgbDeposit = {
  depositAddress: string;
  pledgeId: string | null;
};

export type TgbClient = {
  createSolDeposit(input: {
    organizationId: number;
    pledgeAmountSol: string;
  }): Promise<TgbDeposit>;
};

let overrideClient: TgbClient | null = null;

export function setTgbClientForTests(client: TgbClient | null): void {
  overrideClient = client;
}

type LoginResponse = {
  data?: { accessToken?: string; refreshToken?: string };
  accessToken?: string;
};

type DepositResponse = {
  data?: {
    depositAddress?: string;
    address?: string;
    pledgeId?: string | number;
  };
  depositAddress?: string;
  address?: string;
  pledgeId?: string | number;
};

async function login(): Promise<string> {
  const loginName = process.env.TGB_API_LOGIN?.trim() ?? "";
  const password = process.env.TGB_API_PASSWORD?.trim() ?? "";
  if (loginName === "" || password === "") {
    throw new Error("Giving Block credentials are not configured.");
  }
  const response = await fetch(`${tgbApiBaseUrl()}/v1/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ login: loginName, password }),
  });
  if (!response.ok) {
    throw new Error("Giving Block login failed.");
  }
  const body = (await response.json()) as LoginResponse;
  const token = body.data?.accessToken ?? body.accessToken;
  if (!token) throw new Error("Giving Block login returned no access token.");
  return token;
}

function readDeposit(body: DepositResponse): TgbDeposit {
  const depositAddress =
    body.data?.depositAddress ??
    body.data?.address ??
    body.depositAddress ??
    body.address ??
    "";
  if (!depositAddress) {
    throw new Error("Giving Block did not return a deposit address.");
  }
  const pledgeRaw = body.data?.pledgeId ?? body.pledgeId ?? null;
  return {
    depositAddress,
    pledgeId: pledgeRaw == null ? null : String(pledgeRaw),
  };
}

export function liveTgbClient(): TgbClient {
  return {
    async createSolDeposit(input) {
      const token = await login();
      const response = await fetch(`${tgbApiBaseUrl()}/v1/deposit-address`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          organizationId: input.organizationId,
          pledgeAmount: input.pledgeAmountSol,
          pledgeCurrency: "SOL",
          isAnonymous: true,
        }),
      });
      if (!response.ok) {
        throw new Error("Giving Block could not create a deposit address.");
      }
      return readDeposit((await response.json()) as DepositResponse);
    },
  };
}

export function tgbClient(): TgbClient | null {
  if (overrideClient) return overrideClient;
  if (!tgbCredentialsPresent()) return null;
  return liveTgbClient();
}
