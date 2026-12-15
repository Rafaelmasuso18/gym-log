-- Endurecimiento según el asesor de Supabase (db advisors):
--  1. is_admin() era SECURITY DEFINER y estaba expuesta por la API (/rest/v1/rpc/is_admin), incluso a
--     anónimos. Se mueve a un esquema privado que PostgREST no publica; las políticas la siguen usando.
--  2. Los triggers de sincronización tenían search_path mutable.
--  3. Índices para las claves foráneas sin índice.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles where id = (select auth.uid()) and rol = 'admin'
  );
$$;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated, service_role;

drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));

drop policy invites_select on public.invites;
create policy invites_select on public.invites for select to authenticated
  using ((select private.is_admin()));
drop policy invites_insert on public.invites;
create policy invites_insert on public.invites for insert to authenticated
  with check ((select private.is_admin()) and creado_por = (select auth.uid()) and usado_por is null);
drop policy invites_delete on public.invites;
create policy invites_delete on public.invites for delete to authenticated
  using ((select private.is_admin()) and usado_por is null);

drop function public.is_admin();

alter function public.tg_lww() set search_path = '';
alter function public.tg_stamp() set search_path = '';

create index if not exists invites_creado_por_idx on public.invites (creado_por);
create index if not exists invites_usado_por_idx on public.invites (usado_por);
create index if not exists rde_exercise_idx on public.routine_day_exercises (exercise_id);
create index if not exists sessions_routine_day_idx on public.sessions (routine_day_id);
