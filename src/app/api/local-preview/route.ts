import { sql } from "@/lib/db";
import { error, json } from "@/lib/http";
import { localPreviewEnabled } from "@/lib/site-url";

export const dynamic = "force-dynamic";

function previewEnabled(): boolean {
  return localPreviewEnabled();
}

export async function GET() {
  if (!previewEnabled()) return error("Not found.", 404);
  return json({ enabled: true });
}

export async function POST(request: Request) {
  if (!previewEnabled()) return error("Not found.", 404);
  const body = (await request.json().catch(() => null)) as {
    set?: string;
    count?: number;
    country?: string;
    europe?: boolean;
  } | null;
  const many = body?.set === "many";
  if (body?.set === "map") {
    const count = Math.max(0, Math.min(1000, Math.floor(body.count ?? 0)));
    await sql("delete from gifts where id like 'local-preview-%'");
    await sql("delete from wishes where id like 'local-preview-%'");
    await sql(
      "update wishes set status = 'hidden' where kind = 'personal' and status in ('open', 'granted') and id not like 'local-preview-%'",
    );
    const world = ["FR", "DE", "IT", "ES", "NL", "BE", "PL", "NZ", "CL", "IS", "JP", "BR", "IN", "US", "ZA"];
    const europe = ["FR", "DE", "IT", "ES", "NL", "BE", "PL", "AT", "CH", "CZ", "DK", "IE", "PT", "SE", "HU"];
    const countries = body.europe ? europe : world;
    const forced = typeof body.country === "string" && body.country.length === 2 ? body.country.toUpperCase() : null;
    for (let index = 0; index < count; index += 1) {
      const dense = count >= 30 && index < Math.min(count, Math.ceil(count * 0.45));
      const country = forced ?? (dense ? countries[index % Math.min(8, countries.length)]! : countries[index % countries.length]!);
      const granted = index % 7 === 3;
      await sql(
        `insert into wishes (id, kind, wallet, body, amount_lamports, funded_lamports, nickname, country_code, status, granted_at, created_at)
         values ($1, 'personal', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          `local-preview-map-${index}`,
          `PreviewMap${String(index).padStart(4, "0")}111111111111111111111`,
          index % 11 === 0 ? "A long wish about winter boots, a warm coat, and school books before the snow arrives" : "A warm coat for the trip",
          20_000_000,
          granted ? 20_000_000 : index % 3 === 0 ? 5_000_000 : 0,
          `Kid${index}`,
          country,
          granted ? "granted" : "open",
          granted ? new Date().toISOString() : null,
          new Date(Date.now() - (count - index) * 60_000).toISOString(),
        ],
      );
    }
    return json({ ok: true, count, note: "Local preview data only. Never used on the published app." });
  }
  await sql("delete from gifts where id like 'local-preview-%'");
  await sql("delete from wishes where id like 'local-preview-%'");
  if (body?.set === "empty") {
    await sql(
      "update wishes set status = 'hidden' where kind = 'personal' and status in ('open', 'granted') and id not like 'local-preview-%'",
    );
    return json({ ok: true, note: "Local preview data cleared. Never used on the published app." });
  }
  await sql(
    "update wishes set status = 'open' where kind = 'personal' and status = 'hidden' and granted_at is null and id not like 'local-preview-%'",
  );
  await sql(
    "update wishes set status = 'granted' where kind = 'personal' and status = 'hidden' and granted_at is not null and id not like 'local-preview-%'",
  );

  const samples = [
    {
      id: "local-preview-coat",
      body: "A warm winter coat for the night shift",
      nickname: "Mira",
      country: "UA",
      amount: 40_000_000,
      funded: 10_000_000,
      status: "open",
      wallet: "Preview111111111111111111111111111111111",
    },
    {
      id: "local-preview-violin",
      body: "Help repair my sister's violin before recital",
      nickname: "Kenji",
      country: "JP",
      amount: 80_000_000,
      funded: 0,
      status: "open",
      wallet: "Preview222222222222222222222222222222222",
    },
    {
      id: "local-preview-bus",
      body: "Bus fare home for the holidays",
      nickname: "Ayo",
      country: "NG",
      amount: 25_000_000,
      funded: 25_000_000,
      status: "granted",
      wallet: "Preview333333333333333333333333333333333",
    },
    {
      id: "local-preview-book",
      body: "Picture books for the village library",
      nickname: "Lucia",
      country: "BR",
      amount: 50_000_000,
      funded: 50_000_000,
      status: "granted",
      wallet: "Preview444444444444444444444444444444444",
    },
    {
      id: "local-preview-plain",
      body: "A notebook for evening classes",
      nickname: "Noor",
      country: null,
      amount: 18_000_000,
      funded: 0,
      status: "open",
      wallet: "Preview555555555555555555555555555555555",
    },
    {
      id: "local-preview-hidden",
      body: "This hidden letter must not appear on the map",
      nickname: "Hidden",
      country: "FR",
      amount: 18_000_000,
      funded: 0,
      status: "hidden",
      wallet: "Preview666666666666666666666666666666666",
    },
  ];

  if (many) {
    const extras = [
      ["local-preview-br-2", "BR", "Rice and beans for the week", "Bia"],
      ["local-preview-br-3", "BR", "School shoes before Monday", "Caio"],
      ["local-preview-sg", "SG", "A bus pass for clinic visits", "Mei"],
      ["local-preview-ke", "KE", "Flour for the holiday bread", "Amina"],
      ["local-preview-in", "IN", "A warm shawl for grandmother", "Anika"],
      ["local-preview-mx", "MX", "Medicine for my father's cough", "Luis"],
      ["local-preview-ph", "PH", "Roof sheets before the rain", "Jun"],
      ["local-preview-eg", "EG", "Blankets for the night shift", "Farah"],
      ["local-preview-ca", "CA", "Boots that fit for winter work", "Noah"],
      ["local-preview-de", "DE", "A violin bow for recital week", "Lena"],
      ["local-preview-ar", "AR", "Milk for the twins this month", "Sofia"],
      ["local-preview-za", "ZA", "A lamp for evening study", "Thabo"],
      [
        "local-preview-long",
        "CL",
        "A winter coat, warm boots, and a school bag before the mountain road freezes, plus notebooks for the evening class",
        "Camila",
      ],
    ] as const;
    extras.forEach(([id, country, bodyText, nickname], index) => {
      samples.push({
        id,
        body: bodyText,
        nickname,
        country,
        amount: 20_000_000,
        funded: index % 4 === 0 ? 5_000_000 : 0,
        status: "open",
        wallet: `PreviewMany${String(index).padStart(2, "0")}111111111111111111111111`,
      });
    });
  }

  for (const sample of samples) {
    await sql(
      `insert into wishes (id, kind, wallet, body, amount_lamports, funded_lamports, nickname, country_code, status, granted_at)
       values ($1, 'personal', $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (id) do nothing`,
      [
        sample.id,
        sample.wallet,
        sample.body,
        sample.amount,
        sample.funded,
        sample.nickname,
        sample.country,
        sample.status,
        sample.status === "granted" ? new Date(Date.now() - (sample.id === "local-preview-bus" ? 60_000 : 0)).toISOString() : null,
      ],
    );
  }

  if (many) {
    const grantedExtras = [
      ["local-preview-granted-pe", "PE", "A sewing machine for the family stall", "Rosa", 30_000_000],
      ["local-preview-granted-kr", "KR", "Sheet music for the winter concert", "Hana", 22_000_000],
      [
        "local-preview-granted-long",
        "IT",
        "Warm blankets, a kettle, and rice for the night shelter before the cold week arrives",
        "Giulia",
        45_000_000,
      ],
    ] as const;
    for (const [id, country, bodyText, nickname, amount] of grantedExtras) {
      await sql(
        `insert into wishes (id, kind, wallet, body, amount_lamports, funded_lamports, nickname, country_code, status, granted_at)
         values ($1, 'personal', $2, $3, $4, $4, $5, $6, 'granted', now())
         on conflict (id) do nothing`,
        [id, `Preview${id.slice(-8)}111111111111111111111111`, bodyText, amount, nickname, country],
      );
    }
  }

  await sql(
    `insert into gifts (id, wish_id, giver_wallet, recipient, amount_lamports, signature, giver_country)
     values
       ('local-preview-gift-1', 'local-preview-bus', 'PreviewGiver11111111111111111111111111', 'Preview333333333333333333333333333333333', 25000000, 'local-preview-sig-1', 'BR'),
       ('local-preview-gift-2', 'local-preview-book', 'PreviewGiver22222222222222222222222222', 'Preview444444444444444444444444444444444', 50000000, 'local-preview-sig-2', null)
     on conflict (id) do nothing`,
  );
  if (many) {
    await sql(
      `insert into gifts (id, wish_id, giver_wallet, recipient, amount_lamports, signature, giver_country)
       values
         ('local-preview-gift-3', 'local-preview-granted-pe', 'PreviewGiver33333333333333333333333333', 'Previewgranted-pe111111111111111111111111', 30000000, 'local-preview-sig-3', 'ES'),
         ('local-preview-gift-4', 'local-preview-granted-kr', 'PreviewGiver44444444444444444444444444', 'Previewgranted-kr111111111111111111111111', 22000000, 'local-preview-sig-4', null),
         ('local-preview-gift-5', 'local-preview-granted-long', 'PreviewGiver55555555555555555555555555', 'Previewranted-long11111111111111111111111', 45000000, 'local-preview-sig-5', 'PT')
       on conflict (id) do nothing`,
    );
  }

  return json({ ok: true, note: "Local preview data only. Never used on the published app." });
}
