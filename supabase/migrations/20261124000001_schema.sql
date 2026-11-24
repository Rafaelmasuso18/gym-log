-- ============================================================================
-- Gym Log · esquema base
-- Todas las tablas sincronizables comparten tres columnas técnicas:
--   updated_at  → la fija el cliente. Gana la última edición (trigger a_lww).
--   synced_at   → la fija el servidor (trigger b_stamp). Es el cursor de la sincronización.
--   deleted_at  → borrado lógico. El cliente nunca borra filas de verdad.
-- ============================================================================

-- ---------- perfiles --------------------------------------------------------
create table public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  email             text,
  nombre            text not null default '' check (char_length(nombre) <= 80),
  idioma            text not null default 'es' check (idioma in ('es', 'en')),
  tema              text not null default 'system' check (tema in ('system', 'light', 'dark')),
  avatar_path       text,
  rol               text not null default 'user' check (rol in ('user', 'admin')),
  consentimiento_en timestamptz,
  creado_en         timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  synced_at         timestamptz not null default clock_timestamp()
);

-- ---------- invitaciones ----------------------------------------------------
create table public.invites (
  codigo     text primary key default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  creado_por uuid not null references public.profiles (id) on delete cascade,
  usado_por  uuid references public.profiles (id) on delete set null,
  usado_en   timestamptz,
  creado_en  timestamptz not null default now(),
  caduca_en  timestamptz not null default (now() + interval '14 days')
);

-- ---------- ejercicios ------------------------------------------------------
create table public.exercises (
  id             uuid primary key default gen_random_uuid(),
  nombre_es      text check (nombre_es is null or char_length(nombre_es) between 1 and 80),
  nombre_en      text check (nombre_en is null or char_length(nombre_en) between 1 and 80),
  grupo_muscular text not null default 'other'
                 check (grupo_muscular in ('chest','back','shoulders','biceps','triceps','quads',
                                           'hamstrings','glutes','calves','abs','other')),
  unilateral     boolean not null default false,
  owner_id       uuid references public.profiles (id) on delete cascade, -- null = catálogo global
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  synced_at      timestamptz not null default clock_timestamp(),
  deleted_at     timestamptz,
  check (nombre_es is not null or nombre_en is not null)
);
create index exercises_owner_idx on public.exercises (owner_id);

-- ---------- rutinas (plantillas, NO registros) -----------------------------
create table public.routines (
  id         uuid primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  nombre     text not null check (char_length(nombre) between 1 and 80),
  activa     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  synced_at  timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);
create index routines_user_idx on public.routines (user_id);

create table public.routine_days (
  id         uuid primary key,
  routine_id uuid not null references public.routines (id) on delete cascade,
  orden      int not null default 0,
  nombre     text not null check (char_length(nombre) between 1 and 80),
  color      text not null default 'sky',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  synced_at  timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);
create index routine_days_routine_idx on public.routine_days (routine_id);

create table public.routine_day_exercises (
  id              uuid primary key,
  routine_day_id  uuid not null references public.routine_days (id) on delete cascade,
  exercise_id     uuid not null references public.exercises (id) on delete cascade,
  orden           int not null default 0,
  series_objetivo int not null default 3 check (series_objetivo between 1 and 20),
  reps_min        int not null default 8 check (reps_min between 1 and 100),
  reps_max        int not null default 12 check (reps_max between 1 and 100),
  unilateral      boolean,                       -- null = según el ejercicio; true/false = ajuste propio
  notas           text check (notas is null or char_length(notas) <= 500),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  synced_at       timestamptz not null default clock_timestamp(),
  deleted_at      timestamptz,
  check (reps_min <= reps_max)
);
create index rde_day_idx on public.routine_day_exercises (routine_day_id);

-- ---------- registros (el historial; jamás se sobrescribe con la rutina) ----
create table public.sessions (
  id               uuid primary key,                    -- generado en el cliente
  user_id          uuid not null references public.profiles (id) on delete cascade,
  routine_day_id   uuid references public.routine_days (id) on delete set null,
  nombre_dia_copia text check (nombre_dia_copia is null or char_length(nombre_dia_copia) <= 80),
  color_dia_copia  text,
  fecha            date not null,                       -- fecha de INICIO (zona horaria del usuario)
  inicio           timestamptz,
  fin              timestamptz,
  notas            text check (notas is null or char_length(notas) <= 2000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  synced_at        timestamptz not null default clock_timestamp(),
  deleted_at       timestamptz
);
create index sessions_user_fecha_idx on public.sessions (user_id, fecha);

create table public.sets (
  id                     uuid primary key,              -- generado en el cliente
  session_id             uuid not null references public.sessions (id) on delete cascade,
  exercise_id            uuid references public.exercises (id) on delete set null,
  nombre_ejercicio_copia text not null check (char_length(nombre_ejercicio_copia) between 1 and 120),
  orden_ejercicio        int not null default 0,        -- posición del ejercicio dentro de la sesión
  orden                  int not null default 1,        -- nº de serie dentro del ejercicio
  peso                   numeric(7,2) not null default 0 check (peso >= 0 and peso <= 1000),
  reps                   int not null check (reps >= 0 and reps <= 1000),
  lado                   text check (lado in ('I', 'D')),
  rpe                    numeric(3,1) check (rpe is null or (rpe >= 1 and rpe <= 10)),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  synced_at              timestamptz not null default clock_timestamp(),
  deleted_at             timestamptz
);
create index sets_session_idx on public.sets (session_id);
create index sets_exercise_idx on public.sets (exercise_id);

create table public.body_weights (
  id         uuid primary key,                          -- determinista por (usuario, fecha)
  user_id    uuid not null references public.profiles (id) on delete cascade,
  fecha      date not null,
  peso       numeric(5,2) not null check (peso > 20 and peso < 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  synced_at  timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);
create index body_weights_user_fecha_idx on public.body_weights (user_id, fecha);

create table public.weekly_summaries (
  id            uuid primary key,                       -- determinista por (usuario, semana)
  user_id       uuid not null references public.profiles (id) on delete cascade,
  semana_inicio date not null,
  datos_json    jsonb not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  synced_at     timestamptz not null default clock_timestamp(),
  deleted_at    timestamptz,
  unique (user_id, semana_inicio)
);

-- ---------- triggers de sincronización -------------------------------------
-- Gana la última edición: si llega una versión más antigua que la guardada, se ignora en silencio.
create function public.tg_lww() returns trigger
language plpgsql as $$
begin
  if new.updated_at < old.updated_at then
    return null;
  end if;
  return new;
end $$;

create function public.tg_stamp() returns trigger
language plpgsql as $$
begin
  new.synced_at := clock_timestamp();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','exercises','routines','routine_days','routine_day_exercises',
    'sessions','sets','body_weights','weekly_summaries'
  ] loop
    execute format('create trigger a_lww before update on public.%I for each row execute function public.tg_lww()', t);
    execute format('create trigger b_stamp before insert or update on public.%I for each row execute function public.tg_stamp()', t);
  end loop;
end $$;
