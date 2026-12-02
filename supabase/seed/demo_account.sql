-- Demo account seed: MADE-UP data for screenshots, the README and the demo video. Never run it on a real account.
--
-- Fills one empty account with a believable Pakistani investor's year: salary and spending since July, a savings
-- account, PSX shares deliberately concentrated in banks (so the AI review has something to say), two mutual funds
-- and a few cash dividends. Every figure here is invented; prices are near real market levels so values look right.
--
-- Run (Supabase SQL editor or MCP execute_sql) after replacing {{DEMO_USER_ID}} with the demo user's id. It refuses
-- to touch an account that already has transactions, trades or fund entries.
do $$
declare
  v_user uuid := '{{DEMO_USER_ID}}';
  v_acct uuid;
  m date;
  cat jsonb := '{}'::jsonb;
  r record;
  nav numeric;
begin
  if exists (select 1 from public.income_expense_transactions where user_id = v_user)
     or exists (select 1 from public.stock_transactions where user_id = v_user)
     or exists (select 1 from public.mf_ledger_entries where user_id = v_user) then
    raise exception 'This account already has data; the demo seed only fills an empty account.';
  end if;

  -- Act as the demo user for the RPCs that check auth.uid().
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- Profile and preferences.
  insert into public.profiles (user_id, full_name, filer_status) values (v_user, 'Demo Investor', 'filer')
  on conflict (user_id) do update set filer_status = 'filer', full_name = coalesce(public.profiles.full_name, 'Demo Investor');

  -- The app's default categories (src/lib/defaultCategories.js), if the app has not created them yet.
  insert into public.categories (user_id, name, type, icon, kind, default_tax_rate, is_default)
  select v_user, c.name, c.type, c.icon, c.kind, c.rate, true
  from (values
    ('Salary', 'income', 'Work', 'active', null::numeric), ('Freelance', 'income', 'Computer', 'active', null),
    ('Business', 'income', 'Business', 'active', null), ('Investment Returns', 'income', 'TrendingUp', 'passive', null),
    ('Gift', 'income', 'CardGiftcard', 'active', null), ('Other Income', 'income', 'AttachMoney', 'active', null),
    ('Savings profit', 'income', 'AccountBalance', 'passive', 0.2),
    ('Food & Dining', 'expense', 'Restaurant', 'spend', null), ('Transport', 'expense', 'DirectionsCar', 'spend', null),
    ('Shopping', 'expense', 'ShoppingBag', 'spend', null), ('Bills & Utilities', 'expense', 'Receipt', 'spend', null),
    ('Health', 'expense', 'LocalHospital', 'spend', null), ('Education', 'expense', 'School', 'spend', null),
    ('Entertainment', 'expense', 'SportsEsports', 'spend', null), ('Rent', 'expense', 'Home', 'spend', null),
    ('Groceries', 'expense', 'ShoppingCart', 'spend', null), ('Insurance', 'expense', 'Shield', 'spend', null),
    ('Savings', 'expense', 'Savings', 'transfer', null), ('Other Expense', 'expense', 'MoreHoriz', 'spend', null),
    ('Investment - Mutual Funds', 'expense', 'AccountBalance', 'transfer', null), ('Investment - Stocks', 'expense', 'ShowChart', 'transfer', null)
  ) as c(name, type, icon, kind, rate)
  where not exists (select 1 from public.categories x where x.user_id = v_user and lower(x.name) = lower(c.name));
  -- One id per name (the app may have created its defaults at the same moment).
  select jsonb_object_agg(name, id) into cat
    from (select distinct on (lower(name)) name, id from public.categories where user_id = v_user order by lower(name), created_at) c;

  insert into public.savings_accounts (user_id, bank_symbol, bank_name, name, profit_rate, tax_rate)
  values (v_user, 'MEBL', 'Meezan Bank', 'Savings account', 9.5, 0.2) returning id into v_acct;

  -- Income and spending, July to today: the same shape each month with different amounts.
  for r in select * from (values
    ('2026-07', 0), ('2026-08', 1), ('2026-09', 2), ('2026-10', 3), ('2026-11', 4)
  ) as t(ym, i) loop
    m := (r.ym || '-01')::date;
    insert into public.income_expense_transactions (user_id, amount, type, category_id, date, notes) values
      (v_user, 285000, 'credit', (cat->>'Salary')::uuid, m, 'Salary from Northwind Labs'),
      (v_user, 70000, 'debit', (cat->>'Rent')::uuid, m + 4, 'Apartment rent'),
      (v_user, (array[14820, 17350, 15960, 12480, 9870])[r.i + 1], 'debit', (cat->>'Bills & Utilities')::uuid, m + 9, 'K-Electric bill'),
      (v_user, (array[2150, 2380, 2610, 3120, 3940])[r.i + 1], 'debit', (cat->>'Bills & Utilities')::uuid, m + 11, 'SSGC gas bill'),
      (v_user, 4499, 'debit', (cat->>'Bills & Utilities')::uuid, m + 12, 'Home internet'),
      (v_user, (array[11240, 9870, 12650, 10980, 13420])[r.i + 1], 'debit', (cat->>'Groceries')::uuid, m + 2, 'Groceries at Imtiaz'),
      (v_user, (array[8730, 10210, 7940, 9360, 8810])[r.i + 1], 'debit', (cat->>'Groceries')::uuid, m + 16, 'Groceries at Carrefour'),
      (v_user, (array[4850, 6200, 3900, 7400, 5650])[r.i + 1], 'debit', (cat->>'Food & Dining')::uuid, m + 7, 'Dinner out'),
      (v_user, (array[2300, 1850, 2950, 2100, 3400])[r.i + 1], 'debit', (cat->>'Food & Dining')::uuid, m + 20, 'Coffee and lunch'),
      (v_user, (array[10500, 11200, 9800, 12100, 10900])[r.i + 1], 'debit', (cat->>'Transport')::uuid, m + 6, 'Fuel'),
      (v_user, (array[1450, 2200, 1780, 2640, 1990])[r.i + 1], 'debit', (cat->>'Transport')::uuid, m + 18, 'Ride hailing'),
      (v_user, (array[6900, 14500, 5200, 9800, 18900])[r.i + 1], 'debit', (cat->>'Shopping')::uuid, m + 14, (array['Clothes', 'Headphones', 'Household items', 'Shoes', 'Winter clothes'])[r.i + 1]),
      (v_user, (array[2500, 1800, 3200, 2400, 2900])[r.i + 1], 'debit', (cat->>'Entertainment')::uuid, m + 22, (array['Cinema', 'Streaming subscriptions', 'Cricket match tickets', 'Streaming subscriptions', 'Bowling'])[r.i + 1]);
    -- Savings profit (gross, 20% tax withheld), on the last day of the month.
    insert into public.income_expense_transactions (user_id, amount, type, category_id, date, notes, gross_amount, tax_amount, tax_rate, savings_account_id)
    values (v_user, (array[2960, 3120, 3280, 3410, 3560])[r.i + 1], 'credit', (cat->>'Savings profit')::uuid, (m + interval '1 month' - interval '1 day')::date,
            'Profit on savings', (array[3700, 3900, 4100, 4262.5, 4450])[r.i + 1], (array[740, 780, 820, 852.5, 890])[r.i + 1], 0.2, v_acct);
  end loop;
  insert into public.income_expense_transactions (user_id, amount, type, category_id, date, notes) values
    (v_user, 45000, 'credit', (cat->>'Freelance')::uuid, '2026-08-24', 'Freelance dashboard project'),
    (v_user, 60000, 'credit', (cat->>'Freelance')::uuid, '2026-10-19', 'Freelance API integration'),
    (v_user, 18500, 'debit', (cat->>'Education')::uuid, '2026-09-03', 'Online data engineering course'),
    (v_user, 6400, 'debit', (cat->>'Health')::uuid, '2026-10-11', 'Doctor visit and medicines'),
    (v_user, 9200, 'debit', (cat->>'Insurance')::uuid, '2026-07-15', 'Car insurance, quarterly'),
    (v_user, 9200, 'debit', (cat->>'Insurance')::uuid, '2026-10-15', 'Car insurance, quarterly'),
    -- Money moved into investments (transfers, not spending).
    (v_user, 84850, 'debit', (cat->>'Investment - Stocks')::uuid, '2026-07-02', 'SYS shares'),
    (v_user, 120000, 'debit', (cat->>'Investment - Mutual Funds')::uuid, '2026-07-08', 'Meezan Cash Fund'),
    (v_user, 80000, 'debit', (cat->>'Investment - Mutual Funds')::uuid, '2026-08-12', 'Meezan Islamic Fund'),
    (v_user, 49930, 'debit', (cat->>'Investment - Stocks')::uuid, '2026-08-20', 'MEBL shares'),
    (v_user, 67900, 'debit', (cat->>'Investment - Stocks')::uuid, '2026-09-15', 'LUCK shares'),
    -- December so far.
    (v_user, 285000, 'credit', (cat->>'Salary')::uuid, '2026-12-01', 'Salary from Northwind Labs'),
    (v_user, 12380, 'debit', (cat->>'Groceries')::uuid, '2026-12-02', 'Groceries at Imtiaz');

  -- PSX trades: banks are most of the shares on purpose. Fee ≈ 0.15% (commission and charges).
  insert into public.stock_transactions (user_id, symbol, company_name, price, quantity, type, date, settlement_date, fee, source)
  select v_user, s, n, p, q, t, d::date, (d::date + case extract(isodow from d::date) when 5 then 3 when 6 then 2 else 1 end)::date,
         round(p * q * 0.0015, 2), 'manual'
  from (values
    ('OGDC', 'Oil & Gas Development Company Limited', 268.30, 400, 'buy', '2026-03-18'),
    ('MCB', 'MCB Bank Limited', 352.10, 300, 'buy', '2026-03-24'),
    ('MEBL', 'Meezan Bank Limited', 452.00, 300, 'buy', '2026-04-14'),
    ('HBL', 'Habib Bank Limited', 281.40, 500, 'buy', '2026-05-06'),
    ('UBL', 'United Bank Limited', 389.00, 250, 'buy', '2026-06-10'),
    ('SYS', 'Systems Limited', 141.25, 600, 'buy', '2026-07-02'),
    ('MEBL', 'Meezan Bank Limited', 498.50, 100, 'buy', '2026-08-20'),
    ('LUCK', 'Lucky Cement Limited', 452.00, 150, 'buy', '2026-09-15'),
    ('OGDC', 'Oil & Gas Development Company Limited', 301.20, 100, 'sell', '2026-10-08')
  ) as x(s, n, p, q, t, d);

  -- Cash dividends received (15% tax as a filer).
  insert into public.stock_dividends (user_id, symbol, company_name, payment_date, shares, dps, gross_amount, tax_amount, net_amount, filer_status, dividend_type, source)
  values
    (v_user, 'MCB', 'MCB Bank Limited', '2026-08-28', 300, 9.00, 2700.00, 405.00, 2295.00, 'filer', 'interim', 'manual'),
    (v_user, 'MEBL', 'Meezan Bank Limited', '2026-09-05', 300, 7.00, 2100.00, 315.00, 1785.00, 'filer', 'interim', 'manual'),
    (v_user, 'HBL', 'Habib Bank Limited', '2026-09-12', 500, 4.25, 2125.00, 318.75, 1806.25, 'filer', 'interim', 'manual'),
    (v_user, 'OGDC', 'Oil & Gas Development Company Limited', '2026-10-02', 400, 4.25, 1700.00, 255.00, 1445.00, 'filer', 'interim', 'manual'),
    (v_user, 'UBL', 'United Bank Limited', '2026-11-14', 250, 11.00, 2750.00, 412.50, 2337.50, 'filer', 'interim', 'manual');

  -- Mutual funds, entered by hand at the fund's NAV on the day (market data already in mf_nav_history).
  for r in select * from (values
    ('meezan-cash-fund', 'Meezan Cash Fund', 'Al Meezan', 'Shariah Compliant Money Market', 120000::numeric, '2026-07-08'::date, 51.4887::numeric),
    ('meezan-islamic-fund', 'Meezan Islamic Fund', 'Al Meezan', 'Shariah Compliant Equity', 80000::numeric, '2026-08-12'::date, 168.8494::numeric)
  ) as f(slug, fund, amc, category, gross, d, fallback) loop
    select h.price into nav from public.mf_nav_history h join public.mf_funds mf on mf.id = h.fund_id
     where mf.mufap_slug = r.slug and h.nav_date <= r.d order by h.nav_date desc limit 1;
    nav := coalesce(nav, r.fallback);
    perform public.mf_record_manual_entry(
      jsonb_build_object('fund_name', r.fund, 'amc', r.amc, 'slug', r.slug, 'category', r.category),
      'purchase', r.d, r.gross, nav, round(r.gross / nav, 4), null);
  end loop;

  -- Charts: recompute this user's daily snapshots from the first trade.
  insert into snapshot_private.dirty (user_id, from_date) values (v_user, '2026-03-01')
  on conflict (user_id) do update set from_date = least(snapshot_private.dirty.from_date, excluded.from_date);
end $$;

select snapshot_private.request_run();
