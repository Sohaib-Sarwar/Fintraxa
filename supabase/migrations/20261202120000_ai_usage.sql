-- Xyro AI on the project's own Gemini key (Edge Function `xyro`, owner 2026-12-02: no more per-user API keys).
--
-- The key is shared, so each user gets a daily allowance per action (chat, insights, news, scan). The function takes
-- one unit before every Gemini call with ai_usage_take(); null back = today's limit is used up. Days are Pakistan
-- days. One row per user, day and action, so the table stays tiny; rows older than 30 days are removed by the same
-- call (no extra cron job).
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  action text not null check (action in ('chat', 'insights', 'news', 'scan')),
  calls integer not null default 0 check (calls >= 0),
  primary key (user_id, day, action)
);

alter table public.ai_usage enable row level security;

-- Users may read their own usage (Settings shows it); only the function writes.
drop policy if exists ai_usage_select_own on public.ai_usage;
create policy ai_usage_select_own on public.ai_usage
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;

-- Take one call from today's allowance. Returns the calls used today including this one, or null when the limit
-- was already reached (nothing is counted then).
create or replace function public.ai_usage_take(p_user uuid, p_action text, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'Asia/Karachi')::date;
  v_used integer;
begin
  insert into public.ai_usage as u (user_id, day, action, calls)
  values (p_user, v_day, p_action, 1)
  on conflict (user_id, day, action) do update set calls = u.calls + 1
    where u.calls < p_limit
  returning u.calls into v_used;

  if v_used = 1 then
    delete from public.ai_usage where user_id = p_user and day < v_day - 30;
  end if;
  return v_used;
end;
$$;

revoke all on function public.ai_usage_take(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.ai_usage_take(uuid, text, integer) to service_role;
