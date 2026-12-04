-- Funds held before are refreshed too (owner 2026-12-04: "most of the time he invests back in his historical funds,
-- so their prices must refresh"). market_refresh_targets now lists every fund in the user's ledger (everyone's for the
-- schedule), each with `held` = units on hand in some account. refresh-prices reads all of them from the managers'
-- pages / MUFAP (cheap: one page per manager); the AI fallback and the run's status cover held funds only.
-- market_refresh_save accepts prices for every listed fund (it checks against this list); only current holders are
-- marked dirty, as before.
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
                                          'amc_code', a.code, 'amc_name', a.name, 'held', h.held) order by f.name)
        from (
          select x.fund_id, bool_or(coalesce(x.units, 0) > 0.01) as held
            from (
              select e.fund_id, sum(e.unit_delta) as units
                from public.mf_ledger_entries e
               where p_user is null or e.user_id = p_user
               group by e.user_id, e.account_id, e.fund_id, e.unit_class
            ) x
           group by x.fund_id
        ) h
        join public.mf_funds f on f.id = h.fund_id
        left join public.mf_amcs a on a.id = f.amc_id
    ), '[]'::jsonb)
  );
$function$;
