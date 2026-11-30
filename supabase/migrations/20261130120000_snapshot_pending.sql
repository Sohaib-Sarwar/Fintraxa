-- Lets the signed-in user's app see that their own snapshots are out of date.
--
-- A change (statement import, trade, transaction, dividend, new NAV) marks the user in snapshot_private.dirty;
-- until the next run recomputes, portfolio_snapshots still holds the earlier figures. The apps asked for a
-- recompute only when today's row was missing, so an import made after the night's run left the charts
-- behind the live figures for the rest of the day (owner, 2026-11-30: mutual fund bars not at the current value).
--
-- Returns the date the caller's snapshots must be recomputed from, or null when they are current.
-- Own row only (auth.uid()); the private schema stays closed to clients.
create or replace function public.snapshot_pending()
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select d.from_date from snapshot_private.dirty d where d.user_id = (select auth.uid());
$$;

revoke all on function public.snapshot_pending() from public, anon;
grant execute on function public.snapshot_pending() to authenticated;
