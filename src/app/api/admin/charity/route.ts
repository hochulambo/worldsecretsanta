import { requireAdmin } from "@/lib/admin";
import { sql } from "@/lib/db";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { randomId } from "@/lib/ids";
import { cleanText, isSolanaAddress } from "@/lib/sanitize";
import { charityDonationReady, getWish, publicWish } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!(await requireAdmin(request))) return error("Admin secret required.", 401, request);
  const wishes = await sql<{ id: string }>(
    "select id from wishes where kind = 'charity' order by created_at desc",
  );
  const charities = [];
  for (const row of wishes) {
    const wish = await getWish(row.id);
    if (!wish) continue;
    charities.push({
      wish: publicWish(wish),
      donation: await charityDonationReady(wish.id),
    });
  }
  return json({ charities });
}

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  if (!(await requireAdmin(request))) return error("Admin secret required.", 401, request);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = typeof body?.action === "string" ? body.action : "configure";

  if (action === "create") {
    const name = cleanText(body?.charityName, 80);
    const website = cleanText(body?.charityWebsite, 200);
    const donationUrl = cleanText(body?.charityDonationUrl, 240);
    const description = cleanText(body?.text, 240);
    if (!name || !website.startsWith("https://") || !donationUrl.startsWith("https://") || !description) {
      return error("Charity name, https website, https donation page, and description are required.", 400, request);
    }
    const id = randomId("charity");
    await sql(
      `insert into wishes (id, kind, body, amount_lamports, status, charity_name, charity_website, charity_donation_url, charity_goal_lamports)
       values ($1, 'charity', $2, 0, 'open', $3, $4, $5, $6)`,
      [
        id,
        description,
        name,
        website,
        donationUrl,
        body?.goalSol ? Math.round(Number(body.goalSol) * 1_000_000_000) : null,
      ],
    );
    await sql(
      "insert into charity_addresses (wish_id, source) values ($1, 'none')",
      [id],
    );
    return json({ id }, 201);
  }

  const wishId = typeof body?.wishId === "string" ? body.wishId : "";
  const wish = await getWish(wishId);
  if (!wish || wish.kind !== "charity") return error("Charity wish not found.", 404, request);
  if (wishId === "charity-toys-for-tots") {
    return error(
      "Toys for Tots uses the address published by the charity. Pause on-site donations with the admin switch or CHARITY_TOYS_FOR_TOTS_ENABLED. Do not replace that address here.",
      409,
      request,
    );
  }

  const organizationId =
    body?.tgbOrganizationId === "" || body?.tgbOrganizationId == null
      ? null
      : Number(body.tgbOrganizationId);
  const depositAddress =
    typeof body?.depositAddress === "string" ? body.depositAddress.trim() : "";
  const sourceNote = cleanText(body?.sourceNote, 240);
  const reusableConfirmed = body?.reusableConfirmed === true;

  if (depositAddress && !isSolanaAddress(depositAddress)) {
    return error("Enter a valid Solana deposit address.", 400, request);
  }
  if (depositAddress && sourceNote.length < 8) {
    return error("Say where this deposit address came from.", 400, request);
  }

  await sql(
    `insert into charity_addresses (wish_id, source, deposit_address, source_note, reusable_confirmed, tgb_organization_id, updated_at)
     values ($1, $2, $3, $4, $5, $6, now())
     on conflict (wish_id) do update set
       source = excluded.source,
       deposit_address = excluded.deposit_address,
       source_note = excluded.source_note,
       reusable_confirmed = excluded.reusable_confirmed,
       tgb_organization_id = excluded.tgb_organization_id,
       updated_at = now()`,
    [
      wishId,
      depositAddress ? "admin_entered" : "none",
      depositAddress || null,
      sourceNote || null,
      reusableConfirmed,
      organizationId && Number.isFinite(organizationId) ? organizationId : null,
    ],
  );
  return json({ donation: await charityDonationReady(wishId) });
}
