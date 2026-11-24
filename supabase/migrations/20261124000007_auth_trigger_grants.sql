-- El trigger de alta de usuarios lo ejecuta el rol supabase_auth_admin (GoTrue). Necesita poder usar
-- el esquema y ejecutar la función; si no, el registro falla con "Database error creating new user".
-- Además la función de trigger no debe poder llamarse desde la API (RPC).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema public to supabase_auth_admin;
    grant execute on function public.handle_new_user() to supabase_auth_admin;
    grant select, insert, update on public.invites to supabase_auth_admin;
    grant insert on public.profiles to supabase_auth_admin;
  end if;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
