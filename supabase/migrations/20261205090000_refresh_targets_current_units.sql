-- Funds to refresh = funds with units on hand now (owner 2026-12-05: "see what I currently hold in units and fetch
-- their NAV; clients may buy new funds later"). Replaces 20261204190000 (every fund ever in the ledger).
--
-- Worked out from the ledger at every call, so nothing has to be registered or cleaned up:
--   * a fund bought today is in the next refresh (its first ledger entry gives it units);
--   * a fund redeemed to zero drops out at once;
--   * a position is (account, fund, unit class): units in one account are not cancelled by another account's sale,
--     and a reversed entry nets out through its own opposite entry.
-- p_user = one user's funds (their refresh); null = every user's (the nightly run), each fund once.
-- PSX is unchanged: symbols with shares held now. market_refresh_save checks prices against this same list, so a
-- price for a fund nobody holds is never stored. Served by mf_ledger_user_position_idx (user_id, fund_id, account_id …).
create or replace function public.market_refresh_targets(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'psx', coalesce((
      select jsonb_agg(distinct s.symbol order by s.symbol) from (
        select upper(t.symbol) as symbol from public.stock_transactions t
         where p_user is null or t.user_id = p_user
         group by t.user_id, upper(t.symbol)
        having sum(case when t.type = 'buy' then t.quantity else -t.quantity end) > 0
      ) s), '[]'::jsonb),
    'funds', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'category', f.category, 'slug', f.mufap_slug,
                                          'amc_code', a.code, 'amc_name', a.name) order by f.name)
        from public.mf_funds f
        left join public.mf_amcs a on a.id = f.amc_id
       where f.id in (
           select e.fund_id from public.mf_ledger_entries e
            where p_user is null or e.user_id = p_user
            group by e.user_id, e.account_id, e.fund_id, e.unit_class
           having coalesce(sum(e.unit_delta), 0) > 0.01)
    ), '[]'::jsonb)
  );
$function$;

-- Service role only (the refresh function); clients never see other users' holdings through it.
revoke all on function public.market_refresh_targets(uuid) from public, anon, authenticated;
grant execute on function public.market_refresh_targets(uuid) to service_role;
