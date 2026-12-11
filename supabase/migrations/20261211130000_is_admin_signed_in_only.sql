-- is_admin(): callable by signed-in users only (Supabase security advisor 0028, "Public Can Execute SECURITY
-- DEFINER Function": anon could call POST /rest/v1/rpc/is_admin).
--
-- The baseline kept anon's EXECUTE because RLS policies call is_admin() as the querying role. Every policy that calls
-- it is now scoped TO authenticated (the admin_* policies), and the admin_* functions that call it are SECURITY
-- DEFINER (they run as the owner), so a signed-out request never evaluates it. The guard below stops the migration
-- if a policy for another role ever calls it, since revoking would then turn that table's answers into
-- "permission denied" instead of no rows.
--
-- Signed-in users keep EXECUTE: the admin_* policies need it, and it reports only on the caller (auth.uid()).

do $$
begin
  if exists (
    select 1 from pg_policies
     where (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ 'is_admin\('
       and not (roles <@ array['authenticated']::name[])
  ) then
    raise exception 'a policy calling is_admin() applies to a role other than authenticated; keep anon''s EXECUTE';
  end if;
end $$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;
