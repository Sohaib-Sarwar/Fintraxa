<div align="center">

<img src="public/brand/mark-256.png" width="84" alt="Fintraxa logo" />

<h1>Fintraxa</h1>

<h3>The AI money copilot for Pakistan's retail investors</h3>

<p>PSX shares, mutual funds, dividends, tax and everyday spending in one place, with an assistant that answers in plain words from your own exact numbers.</p>

<p>
  <a href="#in-one-minute"><strong>Overview</strong></a> ·
  <a href="#demo-clips"><strong>Demo</strong></a> ·
  <a href="#where-the-llm-solves-real-problems"><strong>AI features</strong></a> ·
  <a href="#architecture"><strong>Architecture</strong></a> ·
  <a href="#ai-engineering-decisions"><strong>AI engineering</strong></a> ·
  <a href="#tech-stack"><strong>Tech stack</strong></a> ·
  <a href="#run-it-locally"><strong>Run locally</strong></a>
</p>

<p>
  <img src="https://img.shields.io/badge/React-19-20232a?logo=react" alt="React 19" />
  <img src="https://img.shields.io/badge/Supabase-Postgres%20%2B%20Edge%20Functions-1c1c1c?logo=supabase" alt="Supabase" />
  <img src="https://img.shields.io/badge/LLM-Google%20Gemini-1a73e8?logo=googlegemini&logoColor=white" alt="Google Gemini" />
  <img src="https://img.shields.io/badge/Mobile-Expo%20SDK%2058-000?logo=expo" alt="Expo" />
  <img src="https://img.shields.io/badge/Deploy-Vercel-000?logo=vercel" alt="Vercel" />
  <img src="https://img.shields.io/badge/tests-694%20passing-2ea44f" alt="Tests" />
</p>

<a href="docs/demo/fintraxa-demo.mp4"><img src="docs/demo/demo-poster.png" alt="Fintraxa demo video: click to play" width="900" /></a>

<sub>▶ Click for the narrated product walkthrough (MP4). The demo uses a demo account with made-up data.</sub>

<p><a href="https://fintraxa.vercel.app"><strong>Live app</strong></a> · <a href="docs/demo/fintraxa-demo.mp4"><strong>Demo video</strong></a> · <a href="https://github.com/Sohaib-Sarwar/PSX-MUFAP-MicroService"><strong>Market data service</strong></a> · <a href="CONTEXT.md"><strong>Engineering handbook</strong></a></p>

</div>

<table>
  <tr>
    <td align="center"><b>Exact to the paisa</b><br/><sub>profit and tax engines verified against real broker, fund and NCCPL statements</sub></td>
    <td align="center"><b>Grounded AI</b><br/><sub>the model explains, the code calculates; invented numbers are rejected</sub></td>
    <td align="center"><b>Live market data</b><br/><sub>760 PSX instruments, 18 indices and about 580 funds from its own data service</sub></td>
    <td align="center"><b>Web and phone</b><br/><sub>one set of calculation engines shared by React and React Native</sub></td>
  </tr>
</table>

---

## In one minute

**The problem.** Pakistan's investor base is growing fast: PSX investor accounts rose 48% in one year to 583,052
([SECP, June 2026](https://www.app.com.pk/business/stock-market-investor-accounts-record-historic-48-growth/)), with
26,843 more opened in October 2026 alone ([Arab News](https://www.arabnews.pk/pakistan/psx-investor-base-grows-473-percent-in-10-months-of-2026-regulator-says-3006082)),
and mutual funds hold about Rs 4.49 trillion ([Express Tribune](https://tribune.com.pk/story/2639811/mutual-fund-assets-reach-rs449tr)).
But a typical investor's picture is scattered: broker trade confirmations, PDF statements from several fund
companies, CDC dividend reports, NCCPL tax certificates, and spending in a notes app. Capital gains tax follows
rules few people can work out by hand (FIFO lots, 15% for filers, NCCPL's deemed costs). New investors have nobody
to ask "am I too concentrated?" or "what dividend is coming and do I need to hold until then?".

**What Fintraxa does.** It reads those documents, keeps one ledger, calculates profit and tax to the paisa, and puts
an AI copilot on top:

| You ask or open | Fintraxa answers |
|---|---|
| "Is my portfolio diversified enough?" | A diversification score, the sectors you are heavy or missing in, and what to look into, written by the AI from figures Fintraxa calculated |
| Dividends | Every announced dividend for your shares: amount after tax, the last day you must hold, when it should arrive |
| Ideas | Shares and funds worth researching that fill the gaps in your portfolio, screened from live PSX and MUFAP data |
| News | Recent and upcoming news for the companies you hold, found with Google Search, with sources |
| A photo of a receipt or bill | A ready-to-save transaction: amount, date, shop and category |
| "Where did my money go this month?" | A plain answer with a small table, from your own records |

**Why the AI can be trusted with money.** The language model never does the maths. Fintraxa's own engines compute
every figure exactly (decimal arithmetic, verified against real broker, fund and NCCPL statements). The model reads
those figures and explains them, and the server rejects any AI sentence that quotes a number it was not given.

---

## Demo clips

| Landing page (public, signed out) | Ask Xyro about your money |
|---|---|
| ![Fintraxa landing page with scroll animations](docs/demo/landing.gif) | ![Xyro chat: a grounded Gemini answer and a follow-up](docs/demo/xyro-chat.gif) |
| **AI review of your holdings** | **AI Copilot: one-screen portfolio overview** |
| ![AI review panel on the PSX portfolio](docs/demo/holdings-review.gif) | ![AI Copilot tiles](docs/demo/ai-copilot.gif) |
| **Ideas to research, screened from live data** | **Dividend outlook** |
| ![Ideas panel with P/E, yield and 1-year figures](docs/demo/ai-ideas.gif) | ![Dividend outlook panel](docs/demo/dividend-outlook.gif) |
| **Scan a receipt into a transaction** | **No API key in the browser: daily allowance** |
| ![Receipt scanning with Gemini vision](docs/demo/receipt-scan.gif) | ![Settings: Xyro runs on the server key](docs/demo/no-api-key.gif) |
| **PSX & MUFAP market data service** | **Phone app (Expo / React Native)** |
| ![Market data microservice dashboard](docs/demo/market-microservice.gif) | Installs on iPhone and Android from [fintraxa.vercel.app/m](https://fintraxa.vercel.app/m); shown on the landing page. |

<sub>The full narrated walkthrough (1920×1200, about 4 minutes, voice-over and captions) is <a href="docs/demo/fintraxa-demo.mp4">docs/demo/fintraxa-demo.mp4</a>.</sub>

---|---|
| ![Xyro chat answering a diversification question](docs/demo/xyro-chat.gif) | ![AI review panel on the PSX portfolio](docs/demo/holdings-review.gif) |
| **AI Copilot: review, dividends, ideas, news** | **Scan a receipt into a transaction** |
| ![AI Copilot page](docs/demo/ai-copilot.gif) | ![Receipt scanning](docs/demo/receipt-scan.gif) |
| **Dividend outlook** | **PSX & MUFAP market data service** |
| ![Dividend outlook](docs/demo/dividend-outlook.gif) | ![Market data microservice dashboard](docs/demo/market-microservice.gif) |

---

## Where the LLM solves real problems

| Problem | LLM technique | Guardrail |
|---|---|---|
| People ask money questions in their own words ("what did I spend on food since Eid?") | **Grounded chat (RAG over computed facts):** the app builds a compact data snapshot (monthly tables, holdings, diversification, dividends), retrieves only the records that match the question (period, category, stock, payee), and streams Gemini's answer | Server-side policy prompt keeps it to personal finance; common questions are answered instantly on the device with no model call |
| "Is my portfolio healthy?" needs judgement, not just a chart | **Structured output:** Gemini returns JSON that matches a schema (headline, items, tone, symbols, follow-up question) | **Grounding check:** every number in the AI's text must match a figure in the facts it was given; items that invent a number are dropped |
| Finding something new to invest in is overwhelming | **Hybrid screen + reasoning:** a deterministic screen (KSE-100, P/E, dividend yield, liquidity, sectors you don't own) produces candidates; the model only explains why each could fit | The model can only pick from the screened list; output is labelled "ideas to research, not advice" |
| News about your holdings is scattered across sites | **Tool use: Google Search grounding**, with source links and the search queries shown | Only the user's own symbols, only dated items in a 45-day window |
| Typing in every receipt and bill is tedious | **Multimodal extraction (vision):** a photo or PDF becomes a transaction draft matched to the user's own categories | Human in the loop: nothing is saved until the user checks it; amounts and dates are validated server-side |
| Company announcements and some fund prices exist only as PDFs or pages behind bot checks | **URL-context reading with self-consistency:** two independent reads must agree before a dividend or price is accepted | Cross-checks (Rs/share vs % of face value, date windows); PSX's own table always wins over an AI read |

Mutual fund statements are deliberately **not** read by an LLM: each fund company has a deterministic parser with
fixtures, because a ledger must reproduce the statement exactly. Choosing where *not* to use a model is part of the
design.

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Clients"]
    WEB["Web app<br/>React 19 · Vite · MUI<br/>TanStack Query (IndexedDB cache)"]
    MOB["Phone app<br/>Expo SDK 58 · React Native<br/>shares the web's engines"]
  end

  subgraph Engines["Deterministic engines (pure JS, decimal.js)"]
    ENG["FIFO profit & CGT · NCCPL tax<br/>PSX average cost · snapshots<br/>AI facts: diversification, screens"]
  end

  subgraph Supabase["Supabase (Postgres + Edge Functions)"]
    DB[("Postgres<br/>RLS on every table<br/>append-only fund ledger")]
    XY["xyro<br/>AI gateway: chat · insights<br/>news · scan · quota"]
    MFI["mf-import<br/>per-AMC statement parsers"]
    DOC["doc-intake<br/>broker & CDC PDFs"]
    DIV["dividends-scan<br/>PSX announcements + AI letter reader"]
    RP["refresh-prices<br/>live prices, AI page reader"]
    SNAP["portfolio-snapshot<br/>daily history"]
    CRON["pg_cron<br/>one nightly pipeline"]
  end

  subgraph Market["PSX & MUFAP microservice"]
    GHA["GitHub Actions scrapers<br/>validate → publish"]
    PAGES["Static JSON API<br/>GitHub Pages CDN"]
    WRK["Cloudflare Worker<br/>/v1/quotes live prices"]
  end

  GEM["Google Gemini<br/>Flash / Flash-Lite<br/>+ Google Search tool"]

  WEB --> ENG
  MOB --> ENG
  WEB -- "user JWT" --> DB
  WEB -- "user JWT" --> XY
  WEB --> MFI & DOC
  WEB -- "market JSON" --> PAGES
  XY -- "server-side key" --> GEM
  DIV --> GEM
  RP --> GEM
  RP --> WRK
  CRON --> DIV & RP & SNAP
  SNAP --> DB
  MFI --> DB
  DOC --> DB
  GHA --> PAGES
```

### How one question is answered

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant A as Web app
  participant E as Engines (in the browser)
  participant F as Edge Function xyro
  participant Q as Postgres (ai_usage)
  participant G as Gemini

  U->>A: "Is my portfolio diversified enough?"
  A->>E: holdings, trades, funds, dividends, market board
  E-->>A: exact facts (weights, sectors, score 0-100, yields)
  A->>A: detect intent → attach matching records
  alt simple lookup ("net worth now?")
    A-->>U: instant answer from local figures, no model call
  else needs reasoning
    A->>F: question + facts (user's JWT, no API key in the browser)
    F->>Q: ai_usage_take(user, 'chat', limit)
    Q-->>F: allowed (n / 150 today)
    F->>G: system prompt + server policy + facts (key from Edge secret)
    G-->>F: streamed tokens (SSE)
    F-->>A: stream passthrough
    A-->>U: answer appears word by word
  end
```

### AI Copilot insight pipeline

```mermaid
flowchart LR
  H["Holdings, trades,<br/>funds, dividends"] --> FACTS["facts.js<br/>exact figures, score,<br/>screens"]
  M["PSX board +<br/>MUFAP funds"] --> FACTS
  FACTS --> P["xyro: insights<br/>JSON schema prompt"]
  P --> G["Gemini"]
  G --> C{"Grounding check<br/>numbers ⊂ facts?<br/>symbols known?"}
  C -- pass --> UI["Card in the app<br/>(cached per day)"]
  C -- fail --> X["item dropped"]
```

---

## AI engineering decisions

- **The model explains, the code calculates.** LLMs are unreliable at adding up hundreds of rows. Every figure the
  AI may quote is precomputed with `decimal.js` (`src/lib/ai/facts.js`, `src/lib/xyro/context.js`), and
  `checkInsights` / `ungrounded` (`supabase/functions/xyro/handler.js`) drop any sentence whose numbers are not in
  the facts. Rounding is allowed; invention is not.
- **Retrieval sized to the question.** Instead of sending thousands of transactions, `lib/xyro/intent.js` detects
  the period, categories, stocks and payees in the question and attaches only those records. Smaller prompts mean a
  faster first word and fewer mistakes.
- **No key in the browser.** All model calls go through the `xyro` Edge Function with the user's session; the
  Gemini key is an Edge Function secret. Each user has a daily allowance per action (`public.ai_usage`), the
  function appends its own policy to every prompt, and the web app's Content-Security-Policy no longer allows the
  browser to reach Google at all.
- **Latency.** Simple questions are answered on the device instantly; otherwise the fastest model available is
  picked automatically, thinking is set to minimal, the connection is pre-opened while the user types, and the
  answer streams. A model that is busy, retired or silent for 12 seconds hands over to the next one before any text
  is shown, so answers are never duplicated.
- **Cost.** Flash-Lite first, insights cached per user per day (persisted in IndexedDB), Search grounding only on
  request, daily caps per action.
- **Privacy.** The data snapshot contains no ids, emails or account numbers; chats are stored only on the user's
  device; the server does not log questions or answers.
- **Tested like the rest of the app.** The grounding check, request cleaning, news and scan validation, the quota
  and the fallback chain have unit tests with injected fetch (`scripts/psx/xyro-function.test.mjs`,
  `ai-facts.test.mjs`, `ai-usage-db.test.mjs`, `xyro*.test.mjs`).

---

## What else is inside

- **Mutual funds:** statement import for Atlas, MCB, Meezan, NBP and UBL (deterministic parsers, reconciliation
  against printed balances, duplicate detection), FIFO realized and unrealized profit, CGT as deducted, MUFAP's
  return method, fund performance today / MTD / YTD.
- **PSX shares:** broker confirmations (AKD, KTrade), average cost with fees, realized profit by settlement date,
  an NCCPL-style capital gains tax statement verified to the paisa against a real certificate, portfolio vs KSE-100.
- **Dividends:** CDC report import, upcoming dividends from PSX announcements with entitlement dates (T+1, last cum
  day), tax as a filer or non-filer.
- **Personal finance:** income, spending, savings rate, passive income (fund profit + dividends + bank profit),
  savings accounts with withholding tax, receipts.
- **Daily history:** server-side snapshots of every holding every day, so charts show what the portfolio was worth
  on any past date.
- **Landing page:** a public, animated landing page at `/` for signed-out visitors (product shots, the demo video, the phone app in iPhone frames), with separate `/login` and `/signup` routes.
- **Phone app:** Expo / React Native (dark, Android first; installs on iPhone and Android from `/m`) that runs the same calculation engines as the web;
  encrypted on-device cache, biometric lock, a home-screen widget, over-the-air updates.

## Market data microservice

Fintraxa reads prices from its own data service,
[PSX-MUFAP-MicroService](https://github.com/Sohaib-Sarwar/PSX-MUFAP-MicroService): Python scrapers on GitHub
Actions collect 760 PSX instruments, 18 indices and about 580 mutual funds from PSX and MUFAP, validate every row,
and publish versioned static JSON on GitHub Pages. Every response says when it was fetched and when it goes stale.
A Cloudflare Worker serves live quotes for the holdings a user asks to refresh, with fund managers' own price pages
as a fallback when MUFAP blocks bots. [Dashboard](https://sohaib-sarwar.github.io/PSX-MUFAP-MicroService/).

---

## Tech stack

| Layer | Choices |
|---|---|
| Web | React 19, Vite 7, MUI 7, React Router, TanStack Query 5 (persisted), Zustand, Recharts 3, framer-motion, PWA |
| Mobile | Expo SDK 58, React Native (New Architecture), Expo Router, TypeScript strict |
| Backend | Supabase Postgres (RLS everywhere, SQL RPCs, pg_cron, pg_net), 8 Deno Edge Functions |
| AI | Google Gemini (Flash-Lite / Flash), structured output, Google Search grounding, URL context, vision |
| Money maths | decimal.js end to end; FIFO; NCCPL Rule 13N; verified against real statements |
| Market data | Python scrapers, GitHub Actions, GitHub Pages, Cloudflare Workers |
| Hosting | Vercel (strict CSP, HSTS), Supabase, EAS updates for the phone |

## Repository layout

```
src/
  features/ai/           AI Copilot page, insight cards, AI review drawer, receipt scanner
  features/xyro/         Xyro chat (launcher, chat, settings)
  lib/ai/                facts.js (exact facts + screens), useAi.js (cached AI queries)
  lib/xyro/              context (data snapshot), intent (retrieval), instant answers, streaming client
  lib/mf, lib/psx, ...   profit, tax and portfolio engines (pure JS, shared with the phone app)
supabase/
  functions/xyro/        AI gateway: chat, insights, news, scan, quota
  functions/*/           statement import, snapshots, prices, dividends, sign-in
  migrations/            schema, RLS, RPCs, cron
  seed/demo_account.sql  made-up data for the demo account
mobile/                  Expo phone app
scripts/                 node --test suites (unit + Postgres-in-WASM database tests)
docs/                    calculation rules, mobile plan, demo media
```

## Run it locally

```bash
npm ci
cp .env.example .env.local       # set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev                      # http://localhost:5173
npm test                         # unit + database tests (Postgres in WASM, no server needed)
```

The AI features need the `xyro` Edge Function deployed with a `GEMINI_API_KEY` secret:

```bash
supabase secrets set GEMINI_API_KEY=YOUR_API_KEY
supabase functions deploy xyro
```

Deployment details: [DEPLOY.md](DEPLOY.md). Architecture, tables, functions and cron jobs: [CONTEXT.md](CONTEXT.md).
How every profit and tax figure is calculated: [docs/mutual-funds/PROFIT_CALCULATION.md](docs/mutual-funds/PROFIT_CALCULATION.md).

## Security

- Row Level Security on every table; writes to the fund ledger only through audited `SECURITY DEFINER` RPCs.
- No secrets in the client bundle; the publishable key is public by design.
- Strict Content-Security-Policy and HSTS on Vercel; the browser can reach only Supabase and the market data CDN.
- AI: server-side key, per-user quotas, prompt policy, output validation, no server-side storage of chats.

## License

Private, all rights reserved.

<sub>Fintraxa is a personal project. Nothing in the app or this README is investment advice.</sub>
