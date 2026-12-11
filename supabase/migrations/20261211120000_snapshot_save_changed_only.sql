-- Snapshots: write only what changed (free-plan Disk IO budget, 2026-12-11).
--
-- portfolio-snapshot used to delete every holding row from the recompute date and insert them all again, and
-- upsert every day row with a fresh computed_at, even when the figures were identical. Over 35 days that was
-- ~127k holding inserts + ~116k deletes for ~11k live rows and ~21k day updates for ~2.8k rows: about 80% of
-- every row the database wrote, and nearly half its WAL.
--
-- snapshot_save takes one window of recomputed days and, in one transaction:
--   * deletes only holding rows in the window that the new run no longer has (a holding sold since);
--   * inserts new rows, and updates an existing row only when a figure differs (IS DISTINCT FROM);
--   * stamps computed_at only on day rows that actually changed.
-- p_to null = open-ended (everything from p_from on), as the old `delete ... >= from` was.
-- Called by the Edge Function with the service role only.

create or replace function public.snapshot_save(
  p_user uuid, p_from date, p_to date, p_days jsonb, p_holdings jsonb, p_version text
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_removed int := 0;
  v_holdings int := 0;
  v_days int := 0;
begin
  if p_user is null or p_from is null or p_version is null then
    raise exception 'snapshot_save: user, from and version are required';
  end if;

  delete from public.holding_snapshots s
   where s.user_id = p_user
     and s.snap_date >= p_from and (p_to is null or s.snap_date <= p_to)
     and not exists (
       select 1 from jsonb_to_recordset(coalesce(p_holdings, '[]'::jsonb)) as h(snap_date date, asset_type text, asset_key text)
        where h.snap_date = s.snap_date and h.asset_type = s.asset_type and h.asset_key = s.asset_key);
  get diagnostics v_removed = row_count;

  insert into public.holding_snapshots as s
    (user_id, snap_date, asset_type, asset_key, name, units, cost, price, price_date, value, unrealized, realized_day, tax_day)
  select p_user, h.snap_date, h.asset_type, h.asset_key, h.name, h.units, h.cost, h.price, h.price_date,
         h.value, h.unrealized, h.realized_day, h.tax_day
    from jsonb_to_recordset(coalesce(p_holdings, '[]'::jsonb)) as h(
      snap_date date, asset_type text, asset_key text, name text, units numeric, cost numeric, price numeric,
      price_date date, value numeric, unrealized numeric, realized_day numeric, tax_day numeric)
   where h.snap_date >= p_from and (p_to is null or h.snap_date <= p_to)
  on conflict (user_id, asset_type, asset_key, snap_date) do update set
    name = excluded.name, units = excluded.units, cost = excluded.cost, price = excluded.price,
    price_date = excluded.price_date, value = excluded.value, unrealized = excluded.unrealized,
    realized_day = excluded.realized_day, tax_day = excluded.tax_day
  where (s.name, s.units, s.cost, s.price, s.price_date, s.value, s.unrealized, s.realized_day, s.tax_day)
        is distinct from
        (excluded.name, excluded.units, excluded.cost, excluded.price, excluded.price_date, excluded.value,
         excluded.unrealized, excluded.realized_day, excluded.tax_day);
  get diagnostics v_holdings = row_count;

  insert into public.portfolio_snapshots as s
    (user_id, snap_date, funds_value, funds_cost, funds_unrealized, stocks_value, stocks_cost, stocks_unrealized,
     savings, net_worth, funds_realized_day, stocks_realized_day, realized_day, tax_day,
     stocks_flow_day, stocks_dividend_day, stocks_return_day, engine_version, computed_at)
  select p_user, d.snap_date, d.funds_value, d.funds_cost, d.funds_unrealized, d.stocks_value, d.stocks_cost,
         d.stocks_unrealized, d.savings, d.net_worth, d.funds_realized_day, d.stocks_realized_day, d.realized_day,
         d.tax_day, d.stocks_flow_day, d.stocks_dividend_day, d.stocks_return_day, p_version, now()
    from jsonb_to_recordset(coalesce(p_days, '[]'::jsonb)) as d(
      snap_date date, funds_value numeric, funds_cost numeric, funds_unrealized numeric, stocks_value numeric,
      stocks_cost numeric, stocks_unrealized numeric, savings numeric, net_worth numeric,
      funds_realized_day numeric, stocks_realized_day numeric, realized_day numeric, tax_day numeric,
      stocks_flow_day numeric, stocks_dividend_day numeric, stocks_return_day numeric)
   where d.snap_date >= p_from and (p_to is null or d.snap_date <= p_to)
  on conflict (user_id, snap_date) do update set
    funds_value = excluded.funds_value, funds_cost = excluded.funds_cost, funds_unrealized = excluded.funds_unrealized,
    stocks_value = excluded.stocks_value, stocks_cost = excluded.stocks_cost, stocks_unrealized = excluded.stocks_unrealized,
    savings = excluded.savings, net_worth = excluded.net_worth, funds_realized_day = excluded.funds_realized_day,
    stocks_realized_day = excluded.stocks_realized_day, realized_day = excluded.realized_day, tax_day = excluded.tax_day,
    stocks_flow_day = excluded.stocks_flow_day, stocks_dividend_day = excluded.stocks_dividend_day,
    stocks_return_day = excluded.stocks_return_day, engine_version = excluded.engine_version, computed_at = now()
  where (s.funds_value, s.funds_cost, s.funds_unrealized, s.stocks_value, s.stocks_cost, s.stocks_unrealized,
         s.savings, s.net_worth, s.funds_realized_day, s.stocks_realized_day, s.realized_day, s.tax_day,
         s.stocks_flow_day, s.stocks_dividend_day, s.stocks_return_day, s.engine_version)
        is distinct from
        (excluded.funds_value, excluded.funds_cost, excluded.funds_unrealized, excluded.stocks_value,
         excluded.stocks_cost, excluded.stocks_unrealized, excluded.savings, excluded.net_worth,
         excluded.funds_realized_day, excluded.stocks_realized_day, excluded.realized_day, excluded.tax_day,
         excluded.stocks_flow_day, excluded.stocks_dividend_day, excluded.stocks_return_day, excluded.engine_version);
  get diagnostics v_days = row_count;

  return jsonb_build_object('removed', v_removed, 'holdings', v_holdings, 'days', v_days);
end;
$$;

revoke all on function public.snapshot_save(uuid, date, date, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.snapshot_save(uuid, date, date, jsonb, jsonb, text) to service_role;
