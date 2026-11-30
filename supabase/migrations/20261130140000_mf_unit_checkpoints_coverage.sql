-- mf_unit_checkpoints: only balances whose statement covers every ledger row of that holding in its period.
--
-- A row dated inside a statement's period that reached the ledger from another statement (e.g. a 30 June payout in
-- a statement downloaded later) is not in this statement's closing balance; applying that balance would silently
-- trim the row's units (SQA 2026-11-30). A row is covered when this import staged it: approved into the ledger
-- (ledger_entry_id) or recognised as already there (duplicate_of). Reversed rows and reversals are not counted.
--
-- The balance is returned as TEXT, exactly as stored: the engine compares its printed decimals with the rows' (a
-- numeric would drop trailing zeros — 0.1150 would read as 3 decimals).
drop function if exists public.mf_unit_checkpoints(uuid);
create function public.mf_unit_checkpoints(p_user uuid default null)
returns table (account_id uuid, fund_id uuid, unit_class text, as_of date, units text, import_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (select coalesce(p_user, (select auth.uid())) as uid),
  secs as (
    select i.id as import_id, i.account_id, i.period_start, i.period_end as as_of, i.created_at,
           s->>'section_key' as section_key, s->'unit_chain'->>'printed_closing' as closing
      from public.mf_statement_imports i
      cross join me
      cross join lateral jsonb_array_elements(coalesce(i.reconciliation->'sections', '[]'::jsonb)) s
     where i.user_id = me.uid
       and i.status in ('approved', 'completed_with_warnings')
       and i.period_end is not null
       and i.account_id is not null
       and s->'unit_chain'->>'printed_closing' ~ '^-?[0-9]+(\.[0-9]+)?$'
  ),
  mapped as (
    select distinct on (secs.import_id, secs.section_key)
           secs.import_id, secs.account_id, secs.period_start, secs.as_of, secs.created_at, secs.closing, t.fund_id, t.unit_class
      from secs
      join public.mf_staged_transactions t
        on t.import_id = secs.import_id and t.section_key = secs.section_key and t.fund_id is not null
     order by secs.import_id, secs.section_key, t.seq
  ),
  covering as (
    select m.*
      from mapped m
      cross join me
     where not exists (
       select 1
         from public.mf_ledger_entries le
        where le.user_id = me.uid
          and le.account_id = m.account_id and le.fund_id = m.fund_id
          and le.unit_class is not distinct from m.unit_class
          and le.trade_date between coalesce(m.period_start, m.as_of) and m.as_of
          and le.reverses_entry_id is null
          and not exists (select 1 from public.mf_ledger_entries r where r.reverses_entry_id = le.id)
          and not exists (
            select 1 from public.mf_staged_transactions st
             where st.import_id = m.import_id and (st.ledger_entry_id = le.id or st.duplicate_of = le.id))
     )
  )
  select distinct on (c.account_id, c.fund_id, c.unit_class, c.as_of)
         c.account_id, c.fund_id, c.unit_class, c.as_of, c.closing, c.import_id
    from covering c
   order by c.account_id, c.fund_id, c.unit_class, c.as_of, c.created_at desc;
$$;

revoke all on function public.mf_unit_checkpoints(uuid) from public, anon;
grant execute on function public.mf_unit_checkpoints(uuid) to authenticated, service_role;
