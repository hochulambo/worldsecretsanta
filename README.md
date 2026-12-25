<p align="center">
  <a href="https://worldsecretsanta.xyz">
    <img src="docs/readme/banner.png" alt="World Secret Santa: cartoon Santa, an elf and a reindeer around the logo, with the line 'Grant a letter. Then write yours.' and worldsecretsanta.xyz" width="100%">
  </a>
</p>

<h3 align="center">🎄 A world map of Christmas letters: grant someone else's wish, then post your own. 🎁</h3>

<p align="center">
  <a href="https://worldsecretsanta.xyz"><b>🎅 Open worldsecretsanta.xyz</b></a>
  &nbsp;·&nbsp;
  <a href="https://x.com/wsecretsanta"><b>Follow @wsecretsanta on X</b></a>
</p>

<p align="center">
  <img alt="Next.js 15.5.9" src="https://img.shields.io/badge/Next.js-15.5.9-1e272e?style=for-the-badge&logo=nextdotjs&logoColor=white">
  <img alt="TypeScript 5" src="https://img.shields.io/badge/TypeScript-5-3178c6?style=for-the-badge&logo=typescript&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-22b8d4?style=for-the-badge&logo=react&logoColor=1e272e">
  <img alt="Solana" src="https://img.shields.io/badge/Solana-mainnet--beta-9945ff?style=for-the-badge&logo=solana&logoColor=white">
  <img alt="Postgres" src="https://img.shields.io/badge/Postgres-database-4169e1?style=for-the-badge&logo=postgresql&logoColor=white">
</p>

---

## ✨ See it in action

<p align="center">
  <img src="docs/readme/desktop.gif" alt="World Secret Santa on desktop: the project fee counter, open wishes on the left, the world map with zoom buttons in the middle, fulfilled wishes on the right, and Santa, an elf, a reindeer and a sleepy elf below" width="74%">
  <img src="docs/readme/phone.gif" alt="World Secret Santa on a phone: the project fee counter, the world map with zoom buttons, and the free-wish counter" width="23%">
</p>

<p align="center"><i>The home page on desktop and on a phone.</i></p>

## 📬 How it works

<p align="center">
  <img src="docs/readme/steps.png" alt="Three cartoon steps: an elf wrapping a present, Santa reading a letter, and a reindeer writing a letter" width="100%">
</p>

| | Step | What happens |
| :-: | --- | --- |
| 🎁 | **1. Grant a wish** | Pick an open letter on the map or in the list and send a gift in SOL. The gift goes straight from your wallet to the wallet of the person who wrote the wish. |
| ✉️ | **2. Post your own wish** | A verified gift of at least 0.01 SOL unlocks your own letter to Santa. Connect your Solana wallet, write what you wish for (anything you like), choose an amount and, if you want, a nickname and a country. |
| 🔓 | **3. The first 100 wishes are free** | The first 100 wishes can be posted without gifting first, one free wish per wallet. After that, granting a wish is how you earn the right to post one. |

**The site never holds the money.** Every gift is a normal Solana transfer signed in the giver's own wallet, sent directly to the recipient. World Secret Santa has no custody of funds and cannot move them.

A few rules keep it fair:

- A wallet can have one open personal wish at a time, and cannot gift its own wish.
- Personal wishes start at 0.01 SOL and have no upper limit. Several people can chip in, because partial gifts are allowed.
- Wishes are not verified. Gifts are voluntary, and Solana transfers cannot be reversed.
- Several people can collect a wish together: each open wish shows a bar with how much of its amount is collected, and anyone can give part of it from 0.01 SOL until it is fully funded.

## 🗺️ Features

- **World map with zoom and wish pop-ups.** Letters appear on the map in the country they came from. As a country fills up, its icons get smaller, and crowded spots show a "+N" bubble. Zoom with the **+** / **−** buttons, a trackpad pinch or Ctrl + scroll, and move around by dragging; a plain scroll still scrolls the page. Tap an icon to open a small card with what the wish is about, how much is funded and a **Gift this wish** button.
- **Open and fulfilled wishes.** Open wishes sit in a column on the left of the map, fulfilled wishes on the right.
- **Santa's Nice List.** A leaderboard of verified gifts: most generous gift, top Santas by total SOL given, most wishes granted, and a separate board for charity donations. It can show all time or the current week, and a giver can hide their wallet after signing in.
- **Charities.** A list of independent charity fundraisers next to the open wishes (see below).
- **Languages.** English, Simplified Chinese (中文) and Hindi (हिन्दी), with a switcher in the header.
- **Wallet sign-in without spending.** Signing in is a free message signature that proves you own the wallet. It does not send SOL or approve any transfer.
- **Reports.** Anyone can report a wish or listing.

<p align="center">
  <img src="docs/readme/map-popup.png" alt="The world map with a small card open on a wish: its text, the country, a bar showing how much of the amount is collected, and a Gift this wish button" width="80%">
</p>

## ❤️ Charity

Charity fundraisers are listed beside the open wishes.

- **Marine Toys for Tots Foundation** accepts donations on the site. They go directly to `54R3S11NhNadwK4iaLJc1zYSGC6EXTjyk6VS8GhK4e4H`, the Solana address published by [@ToysForTots_USA on 10 December 2025](https://x.com/ToysForTots_USA/status/1998830350072455339). On-site donations are 0.01 to 10 SOL.
- **Save the Children**, **Make-A-Wish International**, **World Food Program USA** and **International Medical Corps** are links to each charity's official crypto donation page. The site does not hold or show a deposit address for them, and a donation made only on those pages is not recorded here.

**These charities are independent. Listing them here is not a partnership or endorsement**, and none of them has endorsed this project.

<!-- FEE:START -->
## 🪙 Project fee

> ✅ **Live.** Personal gifts on [worldsecretsanta.xyz](https://worldsecretsanta.xyz) include a 5% project fee.

- **5% on top, paid by the giver.** On a personal wish, the giver pays the gift plus a 5% fee. For example, a 0.01 SOL gift costs the giver 0.0105 SOL.
- **The recipient gets the whole gift.** The fee is added on top and is never taken out of the gift.
- **Personal wishes only.** Donations to charities carry no fee.
- **Where it goes.** Fees go to the project wallet [`3SM6MHSWkE6i5kC7pUDioATmpeiRrzeYkHdfF2QbLRPp`](https://solscan.io/account/3SM6MHSWkE6i5kC7pUDioATmpeiRrzeYkHdfF2QbLRPp) on Solana. They support the project and, once a project token exists, buying back that token. The owner does that buyback by hand.
- **Live total.** The home page shows the total of project fees collected, just above the map, with a link to the project wallet on Solscan. It refreshes every few seconds and counts only fees the server has verified on chain.

**No token exists yet.** The official contract address will be posted only on [worldsecretsanta.xyz](https://worldsecretsanta.xyz). Do not trust a contract address from anywhere else. Nothing here is a promise about a token price or a profit.
<!-- FEE:END -->

## 🌍 Languages

| Language | Address |
| --- | --- |
| English | [worldsecretsanta.xyz](https://worldsecretsanta.xyz) |
| 中文 (Simplified Chinese) | [worldsecretsanta.xyz/zh-CN](https://worldsecretsanta.xyz/zh-CN) |
| हिन्दी (Hindi) | [worldsecretsanta.xyz/hi](https://worldsecretsanta.xyz/hi) |

English uses the unprefixed addresses. On a first visit the site follows the browser language, and the header switcher remembers the choice. The wallet sign-in message stays in English so it matches what the server verifies.

## 🛠️ Tech

| Layer | What is used |
| --- | --- |
| App | [Next.js](https://nextjs.org/) 15 (App Router) and React 19, written in TypeScript |
| Styling | Tailwind CSS 4, with the site's own cartoon styles |
| Wallets | Solana Wallet Adapter, `@solana/web3.js` |
| Chain checks | Solana JSON-RPC, Ed25519 signature checks with `tweetnacl` |
| Map | `d3-geo`, `topojson-client` and `world-atlas` country shapes |
| Database | Postgres (`pg`); embedded PGlite for local development and tests |
| Tests | Vitest |

### Architecture

```mermaid
flowchart TD
    B["Browser<br/>pages + Solana wallet"]
    A["Next.js server<br/>pages, API routes, /api/rpc proxy"]
    D[("Postgres<br/>wishes, gifts, wallets")]
    S["Solana RPC"]

    B -- "pages and API calls" --> A
    B -- "signed gift transaction" --> A
    A -- "read / write" --> D
    A -- "allowed RPC methods only" --> S
    A -- "look up the gift transaction" --> S
```

The browser never sees the RPC address. It sends its Solana requests to `/api/rpc`, which forwards only a short list of methods to the configured RPC.

### How on-chain verification works

1. The giver signs in by signing a one-time message with their wallet. The server checks the Ed25519 signature and sets an HttpOnly session cookie.
2. The site asks the server for a gift intent. The server checks the wish and the amount, then returns the recipient, the exact amount and a memo (`worldsecretsanta:v1:<wish>:<intent>`).
3. The browser builds a transaction with a SOL transfer from the giver to the recipient plus the memo, and the giver signs it in their wallet.
4. After the transaction is confirmed, the browser sends its signature to the server.
5. The server loads the transaction from Solana and records the gift only if all of these are true:
   - the transaction exists, is confirmed and succeeded;
   - the signed-in wallet is a signer;
   - it contains a SOL transfer from that wallet to the expected recipient for the exact expected amount;
   - it carries the memo for this wish and intent;
   - the signature has not been recorded before.
6. The wish's funded amount goes up, and the wish moves to fulfilled once it is fully funded. A verified gift of at least 0.01 SOL gives the giver one wish credit.

Amounts shown on the site and on the leaderboard come only from gifts the server verified this way. Amounts sent by the browser are not trusted.

### Project structure

```text
migrations/          SQL migrations, applied in file-name order
public/              logo, character art, map data, social preview
scripts/migrate.mjs  applies pending migrations to DATABASE_URL
src/app/             pages and API routes (App Router)
src/components/      map, wish columns, gift panel, wallet UI, leaderboard
src/i18n/            translations and language detection
src/lib/             wishes, gifts, on-chain checks, leaderboard, charities, database
tests/               Vitest tests
```

### Local setup

You need Node.js 20 or newer (required by Next.js 15) and npm.

```bash
git clone https://github.com/hochulambo/worldsecretsanta.git
cd worldsecretsanta
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Without `DATABASE_URL`, the app uses an embedded PGlite database in `.pglite/` and applies the migrations itself. Without `SOLANA_NETWORK`, local runs use Solana devnet.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build, then `node scripts/migrate.mjs` |
| `npm start` | Serve the production build |
| `npm test` | Run the Vitest tests |
| `npm run lint` | Run ESLint |

### Environment variables

All are optional for local development. Never commit real values.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. If empty, the embedded PGlite database is used. |
| `DATABASE_URL_UNPOOLED` | Direct Postgres connection used by the migration script, if your host provides one. |
| `SOLANA_NETWORK` | `devnet`, `testnet` or `mainnet-beta`. Defaults to devnet locally and mainnet-beta in production. |
| `SOLANA_RPC_URL` | Server-side RPC address, for example one with an API key. Stays on the server; if empty, the public Solana RPC is used. |
| `PUBLIC_SITE_URL` | Public site address. `CANONICAL_URL` and `PUBLIC_URL` are accepted as aliases. |
| `PUBLIC_SITE_ORIGINS` | Extra comma-separated origins allowed for wallet sign-in. |
| `PROJECT_FEE_WALLET` | Solana address that receives the project fee on personal gifts. If empty or invalid, no fee is charged. |
| `PROJECT_FEE_PERCENT` | Fee percent added on top of a personal gift and paid by the giver. Default 5. Accepts 0 to 10; 0 or a value outside that range charges no fee. Charity donations never carry the fee. |
| `PROJECT_TIP_WALLET` | Solana address for optional tips. Tips are offered only while the project fee is off; while the fee is on, or if this is empty or invalid, the tip option is hidden. |
| `CHARITY_TOYS_FOR_TOTS_ENABLED` | Set to `off` to stop on-site Toys for Tots donations. On by default. |
| `TOKEN_BANNER` | Set to `off` to hide the announcement bar at the top of each page. |
| `WISHGLOW_ADMIN_SECRET` | Secret for admin access. |
| `WISHGLOW_LOCAL_PREVIEW` | Set to `1` to load local sample letters outside production. |
| `TGB_API_LOGIN`, `TGB_API_PASSWORD`, `TGB_ORGANIZATION_ID` | The Giving Block API credentials, only if that integration is used. |
| `TGB_API_ENV`, `TGB_API_BASE_URL` | Optional Giving Block environment (`sandbox`) or custom API address. |

### Migrations

`migrations/` holds numbered SQL files. Each one is applied once, in a transaction, and recorded in `schema_migrations`.

- **Local PGlite:** applied automatically when the app starts.
- **Postgres:** `npm run build` runs the migration script after the build. You can also run it yourself:

```bash
DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/DBNAME node scripts/migrate.mjs
```

The migrations only add tables and columns, so existing wishes, gifts and wallets stay in place.

There are six migrations, `001` to `006`. `005_project_fee.sql` adds the fee columns on gift intents and the `project_fees` table of verified fees. `006_payment_blockhash.sql` adds nullable blockhash columns on gift intents, used to check a payment that has not been confirmed yet.

### Tests

```bash
npm test
```

The tests run against an in-memory PGlite database and a fake chain client, so they need neither Postgres nor a Solana connection.

<details>
<summary><b>📒 Operations notes</b></summary>

**Defaults**

- The first 100 wishes can be posted without gifting first, one per wallet.
- The minimum gift that unlocks a wish is 0.01 SOL. A verified on-site charity donation of at least 0.01 SOL also unlocks a wish.
- Personal wishes are at least 0.01 SOL, with no upper limit, and partial gifts are allowed.
- A wallet can have one open personal wish at a time and cannot gift its own wish.

**Network**

- `SOLANA_NETWORK` can be `devnet`, `testnet` or `mainnet-beta`. The local default is devnet; the published default is mainnet-beta.
- The browser talks to `/api/rpc`, never to a keyed RPC address.

**Santa's Nice List**

- Only gifts the server has already verified on chain are ranked.
- **Most generous gift:** each wallet's largest single personal gift. The row links to that transaction.
- **Top Santas:** total SOL given in personal gifts.
- **Most wishes granted:** a wish counts for a wallet only when that wallet's own verified gifts cover the whole wish amount. If several wallets funded the wish, it counts for nobody.
- **Charity Santas:** charity donations only. They never mix with personal gifts.
- Periods are all time, or this week starting Monday 00:00 UTC. Ties go to the earlier gift.
- Self-gifts from the same wallet do not count. A signed-in giver can hide their wallet.
- A nickname is the latest personal-wish nickname that wallet posted. If there is none, the row shows a shortened wallet.
- Extra wallets cannot be fully prevented.

**Charity wishes**

- Until a verified deposit address is configured, a charity card links to the official donation page and does not claim that a donation there unlocks a wish.
- Save the Children, Make-A-Wish International, World Food Program USA and International Medical Corps are link-only. Their official pages issue the deposit address, so this site does not hardcode one. A donation made only on those pages does not unlock a wish and does not count on the leaderboard.
- The official Toys for Tots crypto page, [toysfortots.org/support-us/donatecrypto](https://www.toysfortots.org/support-us/donatecrypto/), does not itself print the Solana address above.

**Announcement bar**

- The bar at the top of each page is on by default. Set `TOKEN_BANNER=off` and restart the server to hide it; no rebuild is needed.
- It says that a token to support the project is coming soon, that no token exists yet, and that the official contract address will be posted only on this site.

</details>

---

<p align="center">
  <img src="docs/readme/banner.png" alt="" width="60%">
</p>

<h3 align="center">🎅 This year, nobody goes without a present. 🎄</h3>

<p align="center">
  Grant a letter, then write yours, at <a href="https://worldsecretsanta.xyz"><b>worldsecretsanta.xyz</b></a>.<br>
  Follow Santa on X: <a href="https://x.com/wsecretsanta"><b>@wsecretsanta</b></a>.<br>
  Happy New Year, and may your wishes come true! ❄️🎁✨
</p>
