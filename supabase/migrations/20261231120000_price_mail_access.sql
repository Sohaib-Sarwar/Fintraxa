-- The one Google account and script allowed to send the managers' daily price emails (Edge Function price-email).
-- client is null = trial: emails are read and checked, nothing is saved. The address itself is never in the repo.
create table if not exists market_private.price_mail (
  only_row boolean primary key default true check (only_row),
  account text not null check (account = lower(account)),
  client text
);
alter table market_private.price_mail enable row level security;
revoke all on market_private.price_mail from public, anon, authenticated;

create or replace function public.price_mail_access(p_email text, p_client text)
returns text language sql stable security definer set search_path to '' as $$
  select case when m.client is null then 'trial' when m.client = p_client then 'live' end
    from market_private.price_mail m where m.account = lower(p_email);
$$;
revoke all on function public.price_mail_access(text, text) from public, anon, authenticated;
grant execute on function public.price_mail_access(text, text) to service_role;
