-- ============================================================================
-- Row Level Security en TODAS las tablas.
--  · Cada usuario solo ve y modifica lo suyo.
--  · El administrador gestiona invitaciones y ve perfiles, pero NO lee entrenos ajenos.
--  · Nadie (salvo service_role) puede BORRAR de verdad entrenos, series ni pesos:
--    el borrado es lógico (deleted_at).
-- ============================================================================

alter table public.profiles              enable row level security;
alter table public.invites               enable row level security;
alter table public.exercises             enable row level security;
alter table public.routines              enable row level security;
alter table public.routine_days          enable row level security;
alter table public.routine_day_exercises enable row level security;
alter table public.sessions              enable row level security;
alter table public.sets                  enable row level security;
alter table public.body_weights          enable row level security;
alter table public.weekly_summaries      enable row level security;

-- ---------- privilegios (mínimos) -------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;

grant select on public.profiles to authenticated;
grant update (nombre, idioma, tema, avatar_path, consentimiento_en, updated_at)
  on public.profiles to authenticated;

grant select, insert, delete on public.invites to authenticated;

grant select, insert, update on
  public.exercises, public.routines, public.routine_days, public.routine_day_exercises,
  public.sessions, public.sets, public.body_weights, public.weekly_summaries
  to authenticated;

grant execute on function public.is_admin() to authenticated;

-- ---------- perfiles ----------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_admin());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ---------- invitaciones (solo administrador) ---------------------------------
create policy invites_select on public.invites for select to authenticated
  using (public.is_admin());
create policy invites_insert on public.invites for insert to authenticated
  with check (public.is_admin() and creado_por = (select auth.uid()) and usado_por is null);
create policy invites_delete on public.invites for delete to authenticated
  using (public.is_admin() and usado_por is null);

-- ---------- ejercicios: catálogo global (lectura) + propios -------------------
create policy exercises_select on public.exercises for select to authenticated
  using (owner_id is null or owner_id = (select auth.uid()));
create policy exercises_insert on public.exercises for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy exercises_update on public.exercises for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- ---------- rutinas -----------------------------------------------------------
create policy routines_all on public.routines for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- (no hay GRANT de delete: la política "all" solo se usa para select/insert/update)

create policy routine_days_all on public.routine_days for all to authenticated
  using (exists (select 1 from public.routines r
                 where r.id = routine_id and r.user_id = (select auth.uid())))
  with check (exists (select 1 from public.routines r
                      where r.id = routine_id and r.user_id = (select auth.uid())));

create policy rde_all on public.routine_day_exercises for all to authenticated
  using (exists (select 1 from public.routine_days d
                 join public.routines r on r.id = d.routine_id
                 where d.id = routine_day_id and r.user_id = (select auth.uid())))
  with check (exists (select 1 from public.routine_days d
                      join public.routines r on r.id = d.routine_id
                      where d.id = routine_day_id and r.user_id = (select auth.uid())));

-- ---------- registros ---------------------------------------------------------
create policy sessions_all on public.sessions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy sets_all on public.sets for all to authenticated
  using (exists (select 1 from public.sessions s
                 where s.id = session_id and s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.sessions s
                      where s.id = session_id and s.user_id = (select auth.uid())));

create policy body_weights_all on public.body_weights for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy weekly_summaries_all on public.weekly_summaries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
