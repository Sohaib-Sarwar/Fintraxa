-- Unit balances printed by the AMC on each imported statement, as checkpoints for the profit engine.
--
-- UBL prints each transaction's units to 2 dp but the balance to 4 dp, and allots units from NAVs carried to more
-- decimals than it prints, so the ledger (Σ printed 2-dp units) drifts from UBL's true balance by a few thousandths
-- of a unit. Every import already stores the statement's printed closing balance per fund section
-- (reconciliation.sections[].unit_chain.printed_closing, 4 dp). The engine sets a holding's units to that balance on
-- the statement's last day when the difference is rounding-sized (cost unchanged), so units × NAV equals the AMC's
-- own valuation to the paisa (owner, 2026-11-30). No ledger row is written or changed.
--
-- One row per (account, fund, class, date): the latest import for that date wins.
-- SECURITY INVOKER: RLS on the imports and staged rows limits a signed-in caller to their own; the snapshot job
-- (service role) passes p_user.
create or replace function public.mf_unit_checkpoints(p_user uuid default null)
returns table (account_id uuid, fund_id uuid, unit_class text, as_of date, units numeric, import_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (select coalesce(p_user, (select auth.uid())) as uid),
  secs as (
    select i.id as import_id, i.account_id, i.period_end as as_of, i.created_at,
           s->>'section_key' as section_key, s->'unit_chain'->>'printed_closing' as closing
      from public.mf_statement_imports i
      cross join me
      cross join lateral jsonb_array_elements(coalesce(i.reconciliation->'sections', '[]'::jsonb)) s
     where i.user_id = me.uid
       and i.status in ('approved', 'completed', 'completed_with_warnings')
       and i.period_end is not null
       and i.account_id is not null
       and s->'unit_chain'->>'printed_closing' ~ '^-?[0-9]+(\.[0-9]+)?$'
  ),
  mapped as (
    select distinct on (secs.import_id, secs.section_key)
           secs.import_id, secs.account_id, secs.as_of, secs.created_at, secs.closing, t.fund_id, t.unit_class
      from secs
      join public.mf_staged_transactions t
        on t.import_id = secs.import_id and t.section_key = secs.section_key and t.fund_id is not null
     order by secs.import_id, secs.section_key, t.seq
  )
  select distinct on (m.account_id, m.fund_id, m.unit_class, m.as_of)
         m.account_id, m.fund_id, m.unit_class, m.as_of, m.closing::numeric, m.import_id
    from mapped m
   order by m.account_id, m.fund_id, m.unit_class, m.as_of, m.created_at desc;
$$;

revoke all on function public.mf_unit_checkpoints(uuid) from public, anon;
grant execute on function public.mf_unit_checkpoints(uuid) to authenticated, service_role;
