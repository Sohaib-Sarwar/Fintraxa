# Fintraxa phone app — feature backlog

Owner asked (2026-12-20) for a backlog of improvements with full product requirements, to work through in the
coming weeks. Nothing here is built yet. Each item says what value it adds, how the user flow works, what data it
needs, how to build it, and whether it ships **over the air** (OTA) or needs a **new APK**.

Read `CONTEXT.md` §15 (mobile) and `docs/mobile/MOBILE_APP_PLAN.md` before starting any item.

---

## 0. Rules that apply to every item

These are the owner's standing rules; an item is not done until all of them hold.

1. **Demo first.** Render the new screens with made-up figures (dev-ui `?…` sample route, phone-sized screenshots),
   show the owner, and build or push only what is approved. Never record or screenshot a real account.
2. **No scrolling on the main pages.** Home, Wallet, Passive and Invest fill exactly the space above the nav. New
   content goes on its own page or sheet, never under the chart.
3. **Status messages are Android system toasts** (`systemNotice()` in `mobile/src/ui/systemNotice.ts`), one short
   formal line. No in-page warning cards or pills.
4. **Dark only**, the "Ink, Paper, Gold" tokens, the nav's original look, no springy or layout animations.
5. **Money maths uses the shared engines** (`@core/*` = `src/lib/*`) and decimal.js; never JS floats for money.
6. **Supabase free plan**: no new frequent cron jobs; write only changed rows; RLS with `(select auth.uid())`;
   every read still passes `.eq('user_id', …)` (the owner is an admin and can see others' rows otherwise).
7. **Schema changes** are migrations, tested on PGlite (`scripts/db/harness.mjs`), shown to the owner before applying.
   **Data writes** on the owner's account: show the exact rows first, write only after OK.
8. Every change updates `CONTEXT.md` (section + dated Change log line) and is pushed with the usual flow
   (`mobile-redesign` → `mobile` → merge into `main`).

### How things reach the phone

| Kind of change | How it ships | Owner action |
|---|---|---|
| JS / TS / images only | Push to `mobile` → CI (`mobile-deploy.yml`) sees the same native fingerprint → **EAS Update**; phones download it quietly and apply it on the next background/cold start | None |
| New native module, config plugin, permission, widget or app-icon shortcut | Push to `mobile` → CI sees a new fingerprint → **new APK build** on EAS. Add a row to `app_releases` (version, APK link, notes) so the in-app update banner appears | Install the new APK once |
| Database | Migration applied via MCP after approval | Approve the migration |
| Edge Function | Deployed via MCP | None |

Because an APK needs a manual install, **bundle all APK items into one release** (see §4).

---

## 1. Priority overview

| # | Feature | Value in one line | Ships as | Size | Priority |
|---|---|---|---|---|---|
| 1 | Savings goal + projection | See how close you are to a target and when you'll reach it | OTA + small table | M | **P1** |
| 2 | Upcoming bills + reminders | Never miss mess / hostel / instalment payments; know the next 30 days' total | Table OTA; reminders need APK | L | **P1** |
| 3 | Lent & borrowed tracker | Know exactly who owes you what, with partial repayments | OTA + 2 tables | M | **P1** |
| 4 | Transaction search & filters | Find any expense in seconds | OTA, no backend | S | **P1** |
| 5 | Monthly report card | One-screen month summary, saveable as an image | OTA | S–M | **P1** |
| 6 | Category budgets | Spending limits per category with a clear bar and a toast at 80% / 100% | OTA + small table | M | P2 |
| 7 | Portfolio vs KSE-100 | Are your shares beating the market? | OTA | S | P2 |
| 8 | Holding history charts | Each stock's / fund's value over time with your buys and sells marked | OTA | M | P2 |
| 9 | Swipe actions on rows | Edit or delete a transaction with one swipe | OTA | S | P2 |
| 10 | Scan a receipt | Photo of a bill fills the expense form | OTA (verify camera permission) | M | P2 |
| 11 | Wealth statement helper (FBR) | Assets at 30 June + yearly reconciliation for the tax return | OTA | M | P2 |
| 12 | Zakat calculator | Zakat due on savings and investments, from figures already in the app | OTA | S–M | P3 |
| 13 | Xyro on the phone | Ask questions about your money in plain words | OTA | M | P3 |
| 14 | PSX watchlist + price alerts | Follow stocks you don't hold; alert at a target price | APK | M | P3 |
| 15 | Quick actions on the app icon | Long-press icon → Add expense / Add income / Upload | APK | S | P3 |
| 16 | Net worth / goal widget | A second home-screen widget | APK | M | P3 |
| 17 | Weekly / monthly digest notification | A short note with what you spent and saved | APK | S | P3 |
| 18 | Export (CSV / PDF) | Share transactions for a date range | OTA (verify share module) | S | P3 |
| 19 | Delete account | Remove the account and all data from the phone | OTA + Edge Function | M | P3 |
| 20 | Read UBL's price page on the phone | UBL fund prices straight from the manager, without Google | APK (Android network security config: the RapidSSL intermediate as a trust anchor for ublfunds.com.pk only) | S | P2 |

**Suggested order for the coming week (all OTA):** 4 Search → 1 Savings goal → 3 Lent & borrowed → 2 Upcoming bills
(list + mark paid; reminders join the APK) → 5 Report card. Then plan the single APK release (§4).

---

## 2. P1 — detailed requirements

### 1. Savings goal + projection

**Value.** Turns the numbers into a target the owner actually thinks in ("Rs 10 lakh by Aug 2027"). Answers two
questions every time the app opens: *how far along am I* and *when will I get there at my current pace*.

**User flow.**
1. Me › Goals › **New goal**: name, target amount, optional target date, what counts (Net worth = funds + shares,
   or Investments only). One step, keypad entry like Add.
2. Home: the net-worth card gets a thin progress ring/arc in its corner (no extra row, Home must not scroll).
   Tap → Goal page.
3. Goal page (own screen, no scrolling): big progress ring (current / target, %), **Projected: Aug 2027**,
   "Rs 58k a month on average", "Ahead of / behind your target date by 2 months", a small line chart of month-end
   values with a dashed projection to the target.
4. Reaching the goal: one system toast "Goal reached: Rs 10 lakh" (once), the ring turns gold.

**Projection maths (pure, in `src/lib/goals/projection.js` so web can reuse it).**
- Current value from the same figures as Home (`todayFigures`).
- Monthly saving rate = median of the last 6 complete months' change in value **excluding market moves**:
  use `summarize()` saved-per-month (income − spending) rather than snapshot deltas, so a market jump doesn't
  inflate the pace. Optional growth rate on invested money (default 0; owner can set e.g. 9%/yr).
- Months to target = first month where projected ≥ target; show "—" when the rate ≤ 0.
- Unit tests with hand-worked cases (Jest + node:test), like `profit.test.mjs`.

**Data.** New table `savings_goals` (id uuid pk, user_id, name text, target numeric(14,2) > 0, target_date date null,
basis text check in ('net_worth','investments'), growth_pct numeric(5,2) default 0, reached_at timestamptz null,
created_at, archived_at). RLS: own rows only, `(select auth.uid())`. Writes only on create/edit (free-plan friendly).

**Build.** `mobile/src/app/(app)/goals.tsx`, `goal/[id].tsx`, `features/goals/*`; query key `['goals', uid]`;
mutations via the existing optimistic pattern in `data/mutations.ts`. Ring = SVG in `ui/charts`.

**Ships as.** Migration + OTA. **Size** M (2 days incl. demo).

**Acceptance.** Goal created offline syncs later; projection matches the hand-worked test cases; Home still does not
scroll on a 384×832 screen; hidden-amounts mode masks the ring labels.

---

### 2. Upcoming bills + reminders

**Value.** The owner's real costs are recurring and lumpy (mess every month, hostel each semester, instalments). This
shows what is due in the next 30 days and the total, so nothing is missed and the money is set aside in time.

**User flow.**
1. Wallet › **Upcoming** (header button) → list grouped by date: name, category icon, amount, "in 3 days".
   Header: "Next 30 days · Rs 45,200".
2. **Add bill**: name, amount, category, first due date, repeats (monthly / every N months / yearly / once),
   optional end (after N payments), remind me (day before / on the day / off).
   Shortcut: from any existing expense's receipt → "Make this a recurring bill".
3. **Mark paid** on a bill → opens the normal Add expense pre-filled (amount, category, date today, note = bill name);
   saving it advances the bill to its next due date. Skipping a payment: "Skip this one".
4. Overdue bills show in red at the top; one system toast on app open: "Mess bill is due today".
5. Reminder notification (APK phase): "Mess bill Rs 12,692 is due tomorrow" at 09:00 local; quiet hours respected.

**Data.** `recurring_bills` (id, user_id, name, amount numeric(14,2), category_id fk, every_months int default 1
(0 = once), day_of_month int null, next_due date, payments_left int null, remind text check in
('day_before','same_day','off'), last_paid_txn uuid null, active bool, created_at). RLS own rows. No server cron:
the phone computes "due" from `next_due` and schedules reminders locally.

**Build.**
- OTA part: list, add/edit sheet, mark paid (reuses `add.tsx` with params), skip, overdue toast.
- APK part (§4): `expo-notifications`; on app open and after any bill change, cancel and reschedule the next 30 days
  of reminders (date triggers, channel "Bills"). Ask for notification permission the first time a reminder is turned
  on, never at launch.
- Pure schedule maths in `src/lib/bills/schedule.js` (next due after paying, month-end days e.g. 31st → 28/29 Feb),
  unit-tested.

**Ships as.** Migration + OTA now; reminders in the APK release. **Size** L.

**Acceptance.** Paying creates exactly one expense; the next due date is right across month ends and years;
reminders survive a phone restart (Android re-registers scheduled notifications) and never fire for inactive bills.

---

### 3. Lent & borrowed tracker

**Value.** Money lent to family and friends is a large share of the owner's money but lives nowhere in the app today.
This shows who owes what, what has been repaid, and the total receivable, without mixing it into spending.

**User flow.**
1. Me › **Lent & borrowed** → two totals at the top (You're owed · You owe), then one row per person: name, balance,
   due date, a small repaid-progress bar.
2. **Add**: person, direction (I lent / I borrowed), amount, date, optional due date, note.
3. Person page: timeline of events (lent, repaid, lent more, written off) with a running balance; **Record repayment**
   (full or partial). Optional "also add to Wallet": records the cash movement as a transaction in a
   transfer-kind category (e.g. "Loan repayment", created for the user if missing), so it never counts as income or
   spending.
4. Setting: **Count money owed to me in net worth** (off by default). When on, Home's card shows it as a separate
   holder ("Receivables").

**Data.** `loans` (id, user_id, person text, direction check in ('lent','borrowed'), started_on date, due_on date null,
note, closed_at) + `loan_events` (id, loan_id fk, user_id, kind check in ('principal','repayment','writeoff'),
amount numeric(14,2) > 0, on_date date, txn_id uuid null). Balance = Σ principal − Σ repayment − Σ writeoff
(computed, never stored). Preference `user_preferences.count_receivables bool default false`. RLS own rows.

**Build.** `features/loans/*`, pure `src/lib/loans/balance.js` (tested), screens `loans.tsx`, `loan/[id].tsx`.

**Ships as.** Migration + OTA. **Size** M.

**Acceptance.** Partial repayments add up; closing happens automatically at balance 0; nothing changes Wallet totals
unless "also add to Wallet" is chosen, and then only as a transfer.

---

### 4. Transaction search & filters

**Value.** Finding "how much did I pay for train tickets this year" takes seconds instead of scrolling.

**User flow.** Wallet › search icon → a search field focused at once; matches as you type on note, category,
amount ("12692" or "12,692"), and date words ("nov", "2026"). Filter chips under the field: type
(Spent / Income), category, date range (this month / this FY / custom). Result header shows count and total.
Tap a row → its receipt.

**Data.** None. Search runs on the already cached `ie-all-transactions` query (the whole list is on the phone).

**Build.** `app/(app)/search.tsx`; pure matcher `src/data/search.ts` (normalise digits/commas, case, Urdu-safe
lowercase) with unit tests; debounced 120 ms; list virtualised (`FlatList`).

**Ships as.** OTA. **Size** S (1 day).

**Acceptance.** 2,000 transactions search in < 50 ms on the S24; works offline; amounts match with or without commas.

---

### 5. Monthly report card

**Value.** A clear end-of-month moment: what you earned, spent, saved, your savings rate and where the money went,
in one image you can keep or share.

**User flow.** On the 1st of a month the first app open shows a system toast "Your November report is ready" (once);
Wallet header › **Report** opens it any time for any past month. One black card (receipt style, no scrolling): month,
Saved (big), savings rate, Earned / Spent, top 3 categories with bars, change vs last month, net worth change.
**Download** saves the branded image like receipts.

**Data.** None (from `monthFigures`, snapshots). **Build.** `app/(app)/report/[month].tsx`, reuse `ReceiptCard`
styling and `saveImage`. **Ships as.** OTA (the monthly notification joins the APK). **Size** S–M.

**Acceptance.** Figures equal the Wallet month view for the same month; hidden-amounts mode masks the card;
the saved image matches the screen.

---

## 3. P2 / P3 — requirements in brief

### 6. Category budgets
- **Value:** limits that keep spending visible before it's too late.
- **Flow:** Me › Budgets → set a monthly limit per expense category. Wallet's category list shows spent / limit bars.
  After saving an expense that crosses 80% or 100% → toast "Food: 82% of this month's budget".
- **Data:** `category_budgets` (user_id, category_id, monthly_limit numeric(14,2), from_month date; pk on
  user_id + category_id + from_month, so changing a limit keeps history). Spent comes from `summarize()`.
- **Ships as:** migration + OTA. **Size** M.

### 7. Portfolio vs KSE-100
- **Value:** tells you whether picking stocks is beating simply holding the index.
- **Flow:** Stocks page › a third chart switch ("vs KSE-100") → two lines, % since 1 Jan (or the chosen period).
- **Data/Build:** already on the web: `benchmarkSeries` / `sameWindowIndex` in `src/lib/snapshots/series.js` +
  `market_index_daily`. Phone adds a query and an SVG two-line chart. **Ships as** OTA. **Size** S.

### 8. Holding history charts
- **Value:** see how each holding grew and how your buy/sell timing worked.
- **Flow:** stock / fund page → value-over-time chart (period from the range button), dots for buys (white) and sells
  (green), tap a dot → that trade's receipt.
- **Data:** `holding_snapshots` (already written nightly) + trades. **Ships as** OTA. **Size** M.

### 9. Swipe actions on rows
- **Value:** faster editing; fewer taps.
- **Flow:** swipe left on a transaction row → Delete (with the existing 5 s Undo); swipe right → Edit.
- **Build:** Gesture Handler 3 `usePanGesture` + shared values (React Compiler rules in CONTEXT §15).
  No haptic bounce or springy motion. **Ships as** OTA. **Size** S.

### 10. Scan a receipt
- **Value:** add an expense from a photo of a bill in two taps.
- **Flow:** + menu › **Scan receipt** → camera or gallery → "Reading…" → the Add expense details step opens pre-filled
  (amount, date, merchant as note, suggested category) for review; nothing saves without the user's tap.
- **Build:** reuse the `xyro` Edge Function's `scan` action (already used by the web's `ScanDialog`); the daily AI
  allowance (`ai_usage_take`) applies. `expo-image-picker` is installed; **check whether the current APK declares
  the camera permission** — if not, gallery-only ships OTA and camera joins the APK release.
- **Ships as:** OTA (gallery) / APK (camera, if needed). **Size** M.

### 11. Wealth statement helper (FBR)
- **Value:** the yearly tax return needs a wealth statement that reconciles; the app already has every figure.
- **Flow:** Me › Tax › **Wealth statement (30 June)** → assets at the year end (funds, shares, bank balances,
  receivables from #3), last year's closing, income for the year, outgoings; the reconciliation line
  (opening + income − outgoings = closing) with the gap shown if it doesn't balance. Download as PDF.
- **Note:** shows the figures and the gap; it is a helper, not tax advice (a practitioner files the return).
- **Ships as:** OTA. **Size** M. **Depends on** #3 for receivables.

### 12. Zakat calculator
- **Value:** a once-a-year calculation from figures already in the app.
- **Flow:** Me › Zakat → date, nisab basis (silver / gold; user enters today's price per tola), zakatable assets
  pre-filled (cash, funds, shares at market value, receivables they expect back), minus debts due → zakat at 2.5%.
  Every line editable; clear "estimate — confirm with a scholar" line.
- **Ships as:** OTA, no backend. **Size** S–M.

### 13. Xyro on the phone
- **Value:** plain-language questions ("what did I spend on transport this semester?") answered from your own data.
- **Flow:** Home avatar menu or Me › **Ask Xyro** → chat sheet, suggested questions, answers with figures.
- **Build:** the `xyro` Edge Function `chat` action (server key, daily allowance, model fallbacks already handled).
  Reuse the web's answer formatting rules. **Ships as** OTA. **Size** M.

### 14. PSX watchlist + price alerts
- **Value:** follow stocks before buying; get told when a price you care about is reached.
- **Flow:** Stocks › Watchlist (the web's `favorite_stocks` table already exists — shared with the web) → add symbol;
  bell → "Alert me above / below Rs ___". When prices update and an alert crosses → notification
  "OGDC reached Rs 270 (your alert: above 268)"; the alert then switches off.
- **Data:** `price_alerts` (user_id, symbol, direction above/below, price, active, triggered_at).
- **Build:** checked on the phone (`expo-background-task`, OS-scheduled, roughly every few hours, plus on app open)
  against the published PSX board — no new server cron (free plan). Prices update once a day after the close,
  so alerts are end-of-day, and the UI says so.
- **Ships as:** APK (notifications + background task). **Size** M.

### 15. Quick actions on the app icon
- **Value:** the most common job (add an expense) in one long-press.
- **Flow:** long-press the Fintraxa icon → Add expense · Add income · Upload. Opens behind the fingerprint lock, then
  straight to that screen.
- **Build:** `expo-quick-actions` config plugin; route handler maps the action to `/add?type=debit` etc.
- **Ships as:** APK. **Size** S.

### 16. Net worth / goal widget
- **Value:** progress at a glance without opening the app.
- **Flow:** widget picker → "Net worth" (2×2 and 4×2): net worth, today's change, goal ring (from #1). Respects
  hide-amounts.
- **Build:** a second provider in `react-native-android-widget` (same patterns as Passive income: `'use no memo'`,
  shared config storage). **Ships as** APK. **Size** M.

### 17. Weekly / monthly digest notification
- **Value:** a gentle summary without opening the app; anti-fatigue rules from the mobile plan §10 (max one routine
  notification a day, quiet hours 22:00–08:00, privacy mask hides figures).
- **Flow:** Sunday 20:00 "This week: spent Rs 6,240 · saved Rs 18,000"; 1st of month 09:00 report-card note (#5).
- **Build:** `expo-notifications` + background task recomputes the text before firing (local notifications have
  fixed text). Settings toggle per digest. **Ships as** APK. **Size** S.

### 18. Export (CSV / PDF)
- **Value:** records for a landlord, a family member, a tax practitioner.
- **Flow:** Wallet › Export → range + type → CSV or PDF → Android share sheet / save to Files.
- **Build:** `expo-file-system` (installed) + the Android folder picker already used for invoices; PDF through the
  receipt image pipeline or a simple HTML → PDF. **Ships as** OTA if no new module is needed. **Size** S.

### 19. Delete account
- **Value:** users' right to remove their data; expected of any finance app even when sideloaded.
- **Flow:** Me › Account › Delete account → explains what is removed → type the username → fingerprint →
  Edge Function deletes the user's rows, stored files and the auth user, logs to `deletion_log`; the phone wipes its
  cache and returns to Welcome.
- **Build:** new Edge Function (service role, verify JWT, deletes only `auth.uid()`'s data), PGlite test that it
  never touches other users. **Ships as** OTA + function deploy. **Size** M.

---

## 4. The single APK release (bundle native work)

Collect every native change into one APK so the owner installs once:

| Native piece | Used by |
|---|---|
| `expo-notifications` (+ Android channels: Bills, Prices, Digest) | #2 reminders, #14 alerts, #17 digests, #5 monthly note |
| `expo-background-task` | #14 price checks, #17 digest text |
| `expo-quick-actions` | #15 |
| Second widget provider | #16 |
| Camera permission (only if missing) | #10 |

Checklist: bump `versionCode`; push to `mobile` (CI builds the APK on the new fingerprint); install on the S24 Ultra and
check each piece; add the `app_releases` row (owner, via SQL) with notes; old APKs keep working (backend changes stay
backward compatible, CONTEXT §15 / plan §12.4).

---

## 5. Open questions for the owner (answer before building)

1. Goals: one goal at a time or several? Count receivables (#3) toward goals when that setting is on?
2. Bills: reminder time — 09:00, or a time you choose?
3. Budgets: monthly only, or also per semester (hostel / mess)?
4. Xyro on the phone: chat only, or also the AI review drawers from the web?
5. Price alerts: is an end-of-day alert (after PSX publishes) good enough?
