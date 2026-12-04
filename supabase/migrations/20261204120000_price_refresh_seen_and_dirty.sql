-- Saved prices reach everyone who holds them (owner, 2026-12-04: "prices are not updated in the system once we get
-- the latest timestamp prices", web and phone).
--
-- 1. Holders' stored figures follow a new price. psx_price_history and mf_nav_history are shared market rows
--    (no user), so their triggers marked nobody: one user's refresh (or the 23:40 scheduled run) saved today's close,
--    but every OTHER holder's stored snapshot for today kept yesterday's price until the 02:45 run (seen 2026-12-04:
--    3 users, 12 holdings on 3 Dec prices at 21:34 although 4 Dec closes were saved at 21:13). market_refresh_save now
--    marks every user who has traded the symbol / holds the fund dirty from the price's date when the price is new or
--    changed; the apps' snapshot_pending() check (and the nightly run) recomputes them.
--
-- 2. A fund price seen again records when. mf_nav_history is insert-only and a re-observed price was a no-op, so a
--    fund's "Fetched" time stayed at its first sighting however often it was confirmed. New column last_seen_at, set
--    on every re-observation; imported_at keeps the FIRST sighting, which the month-end rule ("a past day closes on the
--    NAV fetched by its end") depends on. The append-only trigger only binds the client and service roles, not this
--    SECURITY DEFINER function.

alter table public.mf_nav_history add column if not exists last_seen_at timestamptz;
comment on column public.mf_nav_history.last_seen_at is
  'Last time a refresh saw this exact price again (display only). imported_at = first sighting, used for day-end pricing.';

create or replace function public.market_refresh_save(p_user uuid, p_psx jsonb, p_funds jsonb)
returns jsonb language plpgsql security definer
set search_path = ''
as $$
declare
  v_targets jsonb := public.market_refresh_targets(p_user);
  v_psx integer := 0;
  v_funds integer := 0;
  v_seen integer := 0;
  v_marked integer := 0;
begin
  -- ── PSX: the rows to save, and which of them are new or a different close ──
  create temp table if not exists pg_temp._psx_in (symbol text, day date, close numeric, change numeric, change_pct numeric, changed boolean) on commit drop;
  truncate pg_temp._psx_in;
  insert into pg_temp._psx_in
  select x.symbol, x.day, x.close, x.change, x.change_pct, h.close is distinct from x.close
    from (
      select distinct on (upper(e ->> 'symbol'), (e ->> 'day')::date)
             upper(e ->> 'symbol') as symbol, (e ->> 'day')::date as day, (e ->> 'close')::numeric as close,
             nullif(e ->> 'change', '')::numeric as change, round(nullif(e ->> 'change_pct', '')::numeric, 4) as change_pct
        from jsonb_array_elements(coalesce(p_psx, '[]'::jsonb)) e
       where (e ->> 'close')::numeric > 0 and (e ->> 'day') is not null
         and upper(e ->> 'symbol') in (select jsonb_array_elements_text(v_targets -> 'psx'))
    ) x
    left join public.psx_price_history h on h.symbol = x.symbol and h.price_date = x.day;

  with ins as (
    insert into public.psx_price_history as h (symbol, price_date, close, change, change_pct, captured_at)
    select symbol, day, close, change, change_pct, now() from pg_temp._psx_in
    on conflict (symbol, price_date) do update
       set close = excluded.close, change = excluded.change, change_pct = excluded.change_pct, captured_at = now()
    returning 1
  )
  select count(*) into v_psx from ins;

  -- ── funds: a new observation is a row; the same one seen again only records when ──
  create temp table if not exists pg_temp._nav_in (fund_id uuid, nav_date date, price numeric, kind text, source text, ref text) on commit drop;
  create temp table if not exists pg_temp._nav_new (fund_id uuid, nav_date date) on commit drop;
  truncate pg_temp._nav_in;
  truncate pg_temp._nav_new;
  insert into pg_temp._nav_in
  select distinct (x ->> 'fund_id')::uuid, (x ->> 'nav_date')::date, (x ->> 'price')::numeric,
         case when x ->> 'kind' = 'repurchase' then 'repurchase' else 'nav' end,
         case when x ->> 'source' = 'amc' then 'amc' else 'mufap' end,
         left(x ->> 'slug', 300)
    from jsonb_array_elements(coalesce(p_funds, '[]'::jsonb)) x
   where (x ->> 'price')::numeric > 0
     and (x ->> 'nav_date') is not null
     and (x ->> 'fund_id') in (select f ->> 'id' from jsonb_array_elements(v_targets -> 'funds') f);

  with seen as (
    update public.mf_nav_history h set last_seen_at = now()
      from pg_temp._nav_in n
     where h.fund_id = n.fund_id and h.user_id is null and h.nav_date = n.nav_date
       and h.price_kind = n.kind and h.source = n.source and h.price = n.price
    returning 1
  )
  select count(*) into v_seen from seen;

  with ins as (
    insert into public.mf_nav_history (fund_id, user_id, nav_date, price, price_kind, source, source_ref, verified, last_seen_at)
    select n.fund_id, null, n.nav_date, n.price, n.kind, n.source, n.ref, false, now()
      from pg_temp._nav_in n
     where not exists (
       select 1 from public.mf_nav_history h
        where h.fund_id = n.fund_id and h.user_id is null and h.nav_date = n.nav_date
          and h.price_kind = n.kind and h.source = n.source and h.price = n.price)
    on conflict do nothing
    returning fund_id, nav_date
  )
  insert into pg_temp._nav_new select fund_id, nav_date from ins;
  select count(*) into v_funds from pg_temp._nav_new;

  -- ── everyone holding what moved: recompute their snapshots from that day ──
  with moved as (
    -- current holders of a share whose close is new or changed
    select h.user_id, min(p.day) as from_date
      from pg_temp._psx_in p
      join (select t.user_id, upper(t.symbol) as symbol from public.stock_transactions t
             group by t.user_id, upper(t.symbol)
            having sum(case when t.type = 'buy' then t.quantity else -t.quantity end) > 0) h on h.symbol = p.symbol
     where p.changed
     group by h.user_id
    union all
    -- current holders of a fund with a new price observation
    select h.user_id, min(n.nav_date)
      from pg_temp._nav_new n
      join (select e.user_id, e.fund_id from public.mf_ledger_entries e
             group by e.user_id, e.fund_id
            having coalesce(sum(e.unit_delta), 0) > 0.01) h on h.fund_id = n.fund_id
     group by h.user_id
  ), per_user as (
    select user_id, min(from_date) as from_date from moved group by user_id
  ), marked as (
    select snapshot_private.mark_dirty(user_id, from_date) from per_user
  )
  select count(*) into v_marked from marked;

  return jsonb_build_object('psx_saved', v_psx, 'funds_saved', v_funds, 'funds_seen_again', v_seen, 'users_marked', v_marked);
end;
$$;

revoke all on function public.market_refresh_save(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.market_refresh_save(uuid, jsonb, jsonb) to service_role;
