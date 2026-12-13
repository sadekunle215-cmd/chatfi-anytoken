# ChatFi: Pay with any Solana token

**Buyers pay with whatever token they hold. The merchant still receives exact USDC.** One transaction, fully non-custodial.

Built for the **Coingecko x Superteam Earn "Long Tail: Consumer Apps with Coingecko Data"** hackathon. This is a new feature of [ChatFi](https://chatfi.shop), a social commerce and crypto payments platform for merchants. All code in this repository was written from 1 December 2026.

> Everything the buyer sees in the token picker is powered by the [CoinGecko API](https://www.coingecko.com/en/api): token prices, pool liquidity, token names and logos, and the USD value behind every amount shown.

## About ChatFi

ChatFi is a non-custodial wallet: a way to hold and move assets where ChatFi never holds your funds. The wallet app is at [chatfi.pro](https://chatfi.pro).

It is built on two products:

- **ChatFi Store** (chatfi.shop): merchants open a store, pick a theme and sell, with no technical skills needed. Customers pay with the local payment methods the merchant has connected, or with crypto. More than 500 merchants use it.
- **ChatFi Pay** (pay.chatfi.pro): the payments layer. Payment links, a payment API for the merchant's own site, and the checkout the stores use.

**How pay with any token fits in.** It is built into both. In a ChatFi Store, the merchant switches it on in their payment settings. In ChatFi Pay, it is on by default for payment links and the API. The wallet app can also pay a Solana Pay request in USDC the same way. In every case the customer pays with whatever token they hold and the merchant receives exact USDC.

## Demo video

A 1:41 walkthrough of a real payment: a wallet holding JUP and PEPE pays a 3.29 USDC order at a ChatFi store in one approval.

https://github.com/user-attachments/assets/13c4c92a-659f-4a45-9e7e-e631bc3a4b3c

[Download docs/demo.mp4](docs/demo.mp4)

## Try it live

Order at **[samstore.chatfi.shop](https://samstore.chatfi.shop)** (powered by ChatFi software), a real store (Sam's fashion) with pay-with-any-token switched on.

1. Add a product to the cart and go to checkout ([screenshot 1](#1-store-checkout)).
2. Choose **Pay with USDC** and connect a Solana wallet. On a phone, open the page in your wallet app's built-in browser.
3. Tap **Pay with another token**, pick a token and approve once.

It runs on Solana mainnet with real tokens, so use a small order.

A real payment made this way: [6.215845 JUP swapped to 1.3 USDC in one transaction](https://solscan.io/tx/24p65tjzokA8DcaMHgMAmr398FRF2sZpE8q7jEWqTNzHf6dVcBhDg9MApoXzFaeBAMeM7gQe2A1wyxfk6BGt3Da4) (Solscan).

## Also in the ChatFi mobile app

The ChatFi Android app can pay a Solana Pay request with whatever token the buyer holds. The demo uses a ChatFi payment link as the example. We also tested it with a Solana Pay link that ChatFi did not create, and it worked the same way.

1. Open **Scan QR** in the ChatFi wallet and scan the payment QR, or pick a QR image from the gallery.
2. The app reads the amount and the recipient. If the wallet doesn't hold enough USDC, it shows **Pay with** and lists the tokens the buyer holds that have enough balance and enough liquidity. The buyer can still pay with USDC instead.
3. Each option shows how much of the token the buyer pays and what that is worth in naira, using ChatFi's own naira rate. The token prices are by CoinGecko.
4. One tap swaps the chosen token into the exact USDC through Jupiter and sends it to the recipient in one transaction. The merchant is settled in USDC, and ChatFi never holds the money.

<p align="center">
  <img src="docs/mobile-payment-link.jpg" width="300" alt="Payment link and QR in the ChatFi app">
  <img src="docs/mobile-pay-with.jpg" width="300" alt="Pay with sheet in the ChatFi app">
</p>

<p align="center">
  <a href="https://youtube.com/shorts/wmgFdLvuqO4"><img src="https://img.youtube.com/vi/wmgFdLvuqO4/hqdefault.jpg" width="360" alt="Watch the ChatFi mobile demo on YouTube"></a>
  <br>
  <a href="https://youtube.com/shorts/wmgFdLvuqO4">&#9654; Watch the mobile demo on YouTube</a>
</p>

The ChatFi wallet app is at [chatfi.pro](https://chatfi.pro).

## The problem

Merchants price in USDC or their own currency, but buyers rarely hold exactly that. A buyer with SOL, JUP or BONK has to leave the checkout, swap somewhere else, come back and pay. Many give up. Most "accept any crypto" tools solve this by holding the buyer's money first and settling later, which means trusting a third party with funds.

## What it does

1. The buyer opens a ChatFi checkout (store, payment link or API link) and connects a Solana wallet.
2. ChatFi reads the wallet's tokens and, using CoinGecko data, shows only the ones that can really cover the order, with the amount to pay in that token and its value in the [store's currency](#1-store-checkout).
3. The buyer picks a token and approves **one** transaction in their wallet.
4. That single transaction swaps the token into **exactly** the order's USDC amount (Jupiter ExactOut), then sends the USDC to the merchant and the ChatFi fee, tagged with a Solana Pay reference key so the order is matched.

If any step fails, nothing moves. ChatFi never holds the money and never signs anything.

```
 buyer wallet ──signs once──►  [ Jupiter swap: BONK → exact USDC ]
                               [ transfer USDC → merchant wallet  ]  atomic,
                               [ transfer USDC → ChatFi fee wallet ]  one transaction
                               [ reference key on the merchant transfer ]
```

## Screenshots

### 1. Store checkout

The buyer picks how to pay at a ChatFi store. Prices show in the store's own currency (Naira here). Pay with USDC opens the Solana Pay checkout, where the any-token picker below appears.

![Store checkout](docs/checkout.jpg)

### 2. The token picker with a safety flag

The buyer sees only the tokens that can cover the order. Here PEPE is offered, but with a warning because more of it can still be minted. CoinGecko supplies the prices, liquidity, logos and safety data.

![Token picker with a warning](docs/picker-warning.jpg)

### 3. A clean payment

Paying with JUP: the exact amount of each token, its value in naira, and one tap to swap and pay. The merchant receives exactly 3.3 USDC.

![Token picker](docs/picker.jpg)

## How the CoinGecko API is used

CoinGecko is the data layer that decides which tokens are worth offering. All calls are server-side with the API key in an environment variable (`coingecko.ts`).

- **`GET /onchain/networks/solana/tokens/multi/{addresses}`** for every token in the buyer's wallet (batched, up to 30 mints per call). From each response we use:
  - `price_usd`: to work out which tokens hold enough value to cover the order (with a 3% cushion for slippage) and to show the buyer what they are really paying, in the store's currency;
  - `total_reserve_in_usd`: pool liquidity. Tokens below a minimum liquidity (default $20,000) are hidden, so buyers are not offered tokens that cannot be swapped without a big loss;
  - `symbol`, `name`, `image_url`: the token list and the logos in the picker header and buttons.
- **`GET /onchain/networks/solana/tokens/{mint}/info` and `.../pools`** (`getTokenSignals` in `coingecko.ts`), only for the few tokens that can cover the order: pool age, the share held by the top 10 holders, and buys against sells in the last hour. A token CoinGecko flags as a honeypot, or whose pool is under a day old, is hidden (`ANYTOKEN_MIN_POOL_AGE_DAYS`). A CoinGecko GT score under 50 shows a warning. A pool under a week old, a top-10 share above 70%, or heavy selling (at least 10 trades and sells over 3 times buys) shows a warning in the picker. If CoinGecko does not answer, the token is still offered without these flags, so a data problem never blocks a payment. These checks run in this module and in the hosted checkout at pay.chatfi.pro.
- **`GET /simple/price?ids=usd-coin&vs_currencies=ngn`** (`getFiatPerUsdc` in `coingecko.ts`): the live naira value of 1 USDC, so `npm run quote` shows a live CoinGecko rate and not a fixed number, and prints the rate it used. The hosted ChatFi checkout applies its own naira rate (from a local exchange) to CoinGecko's USD token prices.
- **Safety decisions** combine CoinGecko liquidity, pool age, holder concentration and recent trades with on-chain mint checks and Jupiter's price impact, so risky tokens are hidden or flagged with a warning instead of being silently offered.
- **Currency display:** `getFiatPerUsdc(currency)` takes a currency code and returns CoinGecko's live value of 1 USDC in it. The example uses NGN, and the store checkout screenshot shows prices in Naira, converted with the hosted checkout's own naira rate.
- Featured token logos (SOL, JUP, BONK and more) are cached on the server for 10 minutes to keep API usage low.
- The picker shows the CoinGecko logo and a link next to "Data provided by CoinGecko" (linked to coingecko.com/en/api), with a line saying what it covers: prices, liquidity and logos.

## How Solana is used

- **Wallet reading:** `getBalance` and `getTokenAccountsByOwner` over RPC find the buyer's SOL and SPL tokens (`solana.ts`). SOL is wrapped automatically and 0.01 SOL is always kept back for fees.
- **Jupiter ExactOut swaps:** the merchant's USDC amount is fixed, so the swap asks Jupiter how much of the buyer's token is needed to produce exactly that. Slippage is capped at 1% and routes with more than 10% price impact are refused (`jupiter.ts`, `swap.ts`).
- **One atomic versioned transaction:** the swap instructions from Jupiter are combined with our own SPL `transferChecked` instructions for the merchant and the fee, using address lookup tables to fit the size limit. If it is still too big, the route is retried with fewer accounts.
- **Solana Pay reference key:** the merchant transfer carries a reference public key, so the checkout finds and confirms the payment on-chain, the same way as a normal USDC payment.
- **Associated token accounts:** missing USDC accounts for the merchant or fee wallet are created in the same transaction, idempotently.
- **Mint safety:** each token's mint account is read to hide tokens whose issuer can freeze balances, and to warn when more can still be minted.
- **Non-custodial by design:** the server only builds an unsigned transaction. The buyer's wallet signs and sends it, and funds go from the buyer's wallet straight to the merchant.

## Who gets it

- **Store checkouts:** the merchant switches it on in Payments, Crypto settings. It is off by default and needs a payout wallet saved.
- **Payment links and API:** on for every USDC link; integrators can pass an optional `currency` (for example `"GHS"`) so buyers see amounts in their own currency. See [For integrators](#for-integrators) and the [API docs](https://pay.chatfi.pro/docs).

## For integrators

The same flow is open to anyone who wants to accept payments this way, with no store needed. ChatFi Pay is a hosted API: you create a payment, your customer opens the link and can pay with any Solana token, and you receive USDC or USDT.

### Create a payment link with no code

Open **[pay.chatfi.pro](https://pay.chatfi.pro)**, enter your Solana wallet address and get a link to share. No signup is needed and funds go straight to your wallet. A customer who opens the link can pay with any Solana token, the same way as in the store checkout above. The API below does the same from your server.

![ChatFi Pay: create a payment link from a wallet address](docs/payment-link.jpg)

**Full API documentation: https://pay.chatfi.pro/docs**

**1. Create a payment** from your server, with your API key (it starts with `cfp_`) in the `x-api-key` header:

```
POST https://pay.chatfi.pro/api/payment
```

| Field | Required | What it is |
| --- | --- | --- |
| `amount` | yes | The exact amount the customer pays. No surcharge is added on top |
| `token` | no | `"USDC"` or `"USDT"`, the token you receive. Defaults to USDC |
| `label` | no | A short title, for example `"Invoice #001"` |
| `memo` | no | Your own note, for example `"Payment for design work"` |
| `expiresInMinutes` | no | How long the link stays valid. Defaults to 1440 (24 hours) |
| `redirectUrl` | no | Where the buyer goes after paying, with `?payment_id=` and `&status=paid` added |
| `currency` | no | Three-letter code, for example `"GHS"`. Buyers then see prices in their own currency. The payment itself stays in USDC or USDT |

Send an optional `Idempotency-Key` header and a retry returns the original payment instead of creating a duplicate.

The response includes `id`, `checkToken`, `link`, `amount`, `status` and `expiresAt`.

**2. Send your customer to `link`.** The checkout opens, their wallet connects, and the picker lists every token they hold that can cover the order, priced by CoinGecko. One transaction swaps through Jupiter and pays you.

**3. Check the status:**

```
GET https://pay.chatfi.pro/api/payment?id=PAYMENT_ID
```

From your backend, send the `x-api-key` header. From a browser, pass `&checkToken=...` instead. That token can only read this one payment. The status is `pending`, `completed` or `expired`, and a completed payment includes `paidAt` and `txSignature`.

What integrators get:

- **Any-token checkout is on by default** for API payments. There is no switch and nothing extra to send.
- **You receive the same net as a plain USDC payment.** The buyer covers the swap cost and slippage.
- **Same fee for everyone:** 1%, split on-chain in the same transaction (99% to you, 1% to ChatFi).
- **Non-custodial.** Funds go from the buyer's wallet to yours, never through ChatFi.
- **Hosted checkout,** so you build no wallet or swap interface.

## What is in this repository

```
coingecko.ts   CoinGecko prices, liquidity, logos, pool age, holders, trades
jupiter.ts     Jupiter ExactOut quotes
solana.ts      wallet holdings and mint safety checks (JSON-RPC, no extra libraries)
quote.ts       builds the list of tokens that can pay an order
swap.ts        builds the single swap + pay transaction
featured.ts    featured token and stablecoin logos (cached)
ui/AnyTokenPay.tsx   the token picker (React, no wallet library needed)
direct.ts      pay any Solana Pay transfer link with any token (no ChatFi fee)
tokencheck.ts  the full token check behind ChatFi's /api/token-check
example.ts     read-only demo script used by the Quick start
```

The rest of ChatFi (stores, order handling, the verify route, dashboards) is a private product and is not included. This folder is the self-contained feature those parts call.

## Quick start

Run it yourself in about two minutes. You need Node 20.12 or newer, a [CoinGecko API key](https://www.coingecko.com/en/api) (a free Demo key works) and a Solana RPC URL.

```
git clone https://github.com/sadekunle215-cmd/chatfi-anytoken
cd chatfi-anytoken
npm install
cp .env.example .env        # then put COINGECKO_API_KEY and SOLANA_RPC_URL in it
npm run quote -- <wallet address> 5
```

No `.env` file? Pass the keys on the same line instead:

```
COINGECKO_API_KEY=... SOLANA_RPC_URL=... npm run quote -- <wallet address> 5
```

The last command asks which tokens in that wallet can pay a 5 USDC order and prints one line per token: how much of it to pay, what that is worth in Naira, the pool liquidity and the Jupiter price impact. It only reads. Nothing is signed or sent.

To also build the unsigned pay transaction for one of those tokens, add `MINT=<token mint> MERCHANT=<wallet> ADMIN=<fee wallet>` in front of the command. It prints the amounts and the size and does not send it. The code is in `example.ts`.

What the new CoinGecko signals look like on real tokens (read on 12 December 2026 with `getTokenSignals`):

```
JUP   pool age 1039 days   top 10 holders 64.7%   GT score 89.6   last hour: 1169 buys, 1408 sells
BONK  pool age 1438 days   top 10 holders 40.4%   GT score 59.3   last hour:  226 buys,  258 sells
```

Using the free Demo key? Also set `COINGECKO_API_BASE=https://api.coingecko.com/api/v3` and `COINGECKO_KEY_HEADER=x-cg-demo-api-key` in `.env` (the lines are in `.env.example`).

## Using it

Server, to list the tokens that can pay an order:

```ts
import { buildQuote } from "./quote";
import { getFiatPerUsdc } from "./coingecko";

const { tokens } = await buildQuote({
  rpcUrl: process.env.SOLANA_RPC_URL!,
  owner: buyerAddress,
  usdcOutBase: "5000000",      // 5 USDC, 6 decimals
  ngnPerUsdc: await getFiatPerUsdc("ngn"),   // from CoinGecko, fiat value shown next to each token
});
```

Server, to build the transaction the buyer's wallet will sign:

```ts
import { buildSwapTransaction } from "./swap";

const { transaction } = await buildSwapTransaction({
  rpcUrl: process.env.SOLANA_RPC_URL!,
  buyer: buyerAddress,
  inputMint,                   // the token the buyer chose
  usdcTotalBase: "5000000",
  feeBps: 100,
  merchantWallet,
  adminWallet,                 // fee wallet
  reference,                   // Solana Pay reference key
});
```

Client:

```tsx
<AnyTokenPay
  payLinkId={orderId}
  account={wallet.publicKey.toBase58()}
  quoteUrl="/api/anytoken/quote"
  swapUrl="/api/anytoken/swap"
  signAndSend={async (b64) => { /* wallet signs, connection sends, returns signature */ }}
  onSent={(signature) => { /* start waiting for the order to confirm */ }}
/>
```

## Environment variables

| Name | Purpose |
| --- | --- |
| `COINGECKO_API_KEY` | CoinGecko API key |
| `COINGECKO_API_BASE`, `COINGECKO_KEY_HEADER` | Optional: use a free Demo key instead of the Analyst key |
| `SOLANA_RPC_URL` | Solana RPC endpoint |
| `HELIUS_RPC_URL` | Optional: used only by `tokencheck.ts` to read mint authorities |
| `JUPITER_API_BASE`, `JUPITER_API_KEY` | Optional: Jupiter endpoint and API key |
| `ANYTOKEN_MIN_LIQUIDITY_USD` | Minimum pool liquidity, default 20000 |
| `ANYTOKEN_MIN_POOL_AGE_DAYS` | Hide tokens whose pools are younger than this, default 1 (0 turns it off) |
| `ANYTOKEN_FEATURED_EXTRA` | Extra token mints for the logo row |

## Credits

- Token prices, liquidity and logos: [CoinGecko API](https://www.coingecko.com/en/api)
- Swaps: [Jupiter](https://jup.ag)
- Payments standard: [Solana Pay](https://solanapay.com)

## License

MIT, see [LICENSE](LICENSE). The license covers the code in this repository only. The rest of ChatFi stays private.
