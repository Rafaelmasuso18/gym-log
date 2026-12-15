-- ============================================================================
-- Funciones nuevas: material del ejercicio (calculadora de discos), ejercicios por
-- tiempo, descanso propio por ejercicio, superseries y objetivos.
-- Todas las columnas nuevas admiten NULL: los clientes antiguos que suben filas sin
-- ellas no rompen nada (NULL = "lo de siempre").
-- ============================================================================

-- ---------- ejercicios --------------------------------------------------------
alter table public.exercises
  add column equipo text
    check (equipo is null or equipo in ('barra','mancuernas','polea','maquina_discos','maquina','peso_corporal','otro')),
  add column medida text
    check (medida is null or medida in ('reps','tiempo'));

-- ---------- ejercicios de la rutina -------------------------------------------
alter table public.routine_day_exercises
  add column descanso_seg      int      check (descanso_seg is null or descanso_seg between 15 and 900),
  add column superserie        smallint check (superserie is null or superserie between 1 and 9),
  add column equipo            text
    check (equipo is null or equipo in ('barra','mancuernas','polea','maquina_discos','maquina','peso_corporal','otro')),
  add column segundos_objetivo int      check (segundos_objetivo is null or segundos_objetivo between 5 and 3600);

-- ---------- series: duración de las series por tiempo (reps = 1) --------------
alter table public.sets
  add column segundos int check (segundos is null or segundos between 1 and 36000);

-- ---------- objetivos ---------------------------------------------------------
create table public.goals (
  id            uuid primary key,                       -- generado en el cliente
  user_id       uuid not null references public.profiles (id) on delete cascade,
  tipo          text not null check (tipo in ('ejercicio', 'peso_corporal')),
  exercise_id   uuid references public.exercises (id) on delete cascade,
  metrica       text not null check (metrica in ('peso', 'e1rm', 'segundos', 'peso_corporal')),
  objetivo      numeric(7,2) not null check (objetivo > 0 and objetivo <= 36000),
  inicial       numeric(7,2) check (inicial is null or inicial >= 0),
  fecha_limite  date,
  conseguido_en date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  synced_at     timestamptz not null default clock_timestamp(),
  deleted_at    timestamptz,
  check ((tipo = 'ejercicio') = (exercise_id is not null))
);
create index goals_user_idx on public.goals (user_id);
create index goals_exercise_idx on public.goals (exercise_id);

create trigger a_lww before update on public.goals for each row execute function public.tg_lww();
create trigger b_stamp before insert or update on public.goals for each row execute function public.tg_stamp();

alter table public.goals enable row level security;
grant select, insert, update on public.goals to authenticated;
grant all on public.goals to service_role;

create policy goals_all on public.goals for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
