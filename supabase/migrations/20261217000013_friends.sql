-- ============================================================================
-- Amistades
--  · Cada perfil tiene un código de amigo. No hay buscador de usuarios: solo te encuentra
--    quien tenga tu código.
--  · activity: resumen de cada entreno, lo escribe el propio usuario (se sincroniza como el
--    resto). Los amigos NUNCA leen las tablas directamente: solo a través de funciones que
--    comprueban la amistad y aplican la privacidad de cada uno.
--  · friendships, reactions y routine_shares solo se tocan con funciones (sin permisos directos).
-- ============================================================================

-- ---------- privacidad y código ----------------------------------------------
alter table public.profiles
  add column codigo_amigo text unique
    default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  add column compartir_actividad boolean not null default true,
  add column compartir_pesos     boolean not null default false,
  add column compartir_ranking   boolean not null default true;
update public.profiles set codigo_amigo = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
 where codigo_amigo is null;
alter table public.profiles alter column codigo_amigo set not null;

grant update (compartir_actividad, compartir_pesos, compartir_ranking) on public.profiles to authenticated;

-- ---------- amistades ---------------------------------------------------------
create table public.friendships (
  id            uuid primary key default gen_random_uuid(),
  solicitante   uuid not null references public.profiles (id) on delete cascade,
  destinatario  uuid not null references public.profiles (id) on delete cascade,
  estado        text not null default 'pendiente' check (estado in ('pendiente', 'aceptada', 'bloqueada')),
  bloqueado_por uuid references public.profiles (id) on delete cascade,
  created_at    timestamptz not null default now(),
  respondida_en timestamptz,
  check (solicitante <> destinatario),
  check ((estado = 'bloqueada') = (bloqueado_por is not null))
);
create unique index friendships_pair_idx on public.friendships (least(solicitante, destinatario), greatest(solicitante, destinatario));
create index friendships_destinatario_idx on public.friendships (destinatario);
create index friendships_bloqueado_idx on public.friendships (bloqueado_por);
alter table public.friendships enable row level security;
grant all on public.friendships to service_role;

-- Intentos de añadir amigo (para frenar a quien pruebe códigos al azar)
create table private.friend_attempts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  at      timestamptz not null default now()
);
create index friend_attempts_idx on private.friend_attempts (user_id, at);

create or replace function private.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships f
     where f.estado = 'aceptada'
       and ((f.solicitante = a and f.destinatario = b) or (f.solicitante = b and f.destinatario = a))
  );
$$;
revoke all on function private.are_friends(uuid, uuid) from public, anon;
grant execute on function private.are_friends(uuid, uuid) to authenticated, service_role;

-- ---------- actividad (la escribe cada uno; se sincroniza) --------------------
create table public.activity (
  id           uuid primary key,                       -- = id de la sesión
  user_id      uuid not null references public.profiles (id) on delete cascade,
  fecha        date not null,
  titulo       text check (titulo is null or char_length(titulo) <= 80),
  duracion_min int check (duracion_min is null or duracion_min between 0 and 1440),
  series       int not null default 0 check (series between 0 and 2000),
  volumen      numeric(12,1) not null default 0 check (volumen between 0 and 100000000),
  records      int not null default 0 check (records between 0 and 500),
  detalle      jsonb check (detalle is null or (jsonb_typeof(detalle) = 'array' and octet_length(detalle::text) <= 8000)),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  synced_at    timestamptz not null default clock_timestamp(),
  deleted_at   timestamptz
);
create index activity_user_fecha_idx on public.activity (user_id, fecha);

create trigger a_lww before update on public.activity for each row execute function public.tg_lww();
create trigger b_stamp before insert or update on public.activity for each row execute function public.tg_stamp();

alter table public.activity enable row level security;
grant select, insert, update on public.activity to authenticated;
grant all on public.activity to service_role;
create policy activity_own on public.activity for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------- reacciones ---------------------------------------------------------
create table public.reactions (
  activity_id uuid not null references public.activity (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (activity_id, user_id)
);
create index reactions_user_idx on public.reactions (user_id);
alter table public.reactions enable row level security;
grant all on public.reactions to service_role;

-- ---------- rutinas enviadas a un amigo --------------------------------------
create table public.routine_shares (
  id         uuid primary key default gen_random_uuid(),
  de         uuid not null references public.profiles (id) on delete cascade,
  para       uuid not null references public.profiles (id) on delete cascade,
  nombre     text not null check (char_length(nombre) between 1 and 80),
  datos      jsonb not null check (jsonb_typeof(datos) = 'object' and octet_length(datos::text) <= 60000),
  created_at timestamptz not null default now()
);
create index routine_shares_para_idx on public.routine_shares (para);
create index routine_shares_de_idx on public.routine_shares (de);
alter table public.routine_shares enable row level security;
grant all on public.routine_shares to service_role;

-- Fotos de perfil: también las pueden ver los amigos.
-- (la carpeta se compara como texto: un nombre raro nunca rompe la consulta)
create or replace function private.is_friend_folder(folder text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships f
     where f.estado = 'aceptada'
       and ((f.solicitante::text = folder and f.destinatario = auth.uid())
         or (f.destinatario::text = folder and f.solicitante = auth.uid()))
  );
$$;
revoke all on function private.is_friend_folder(text) from public, anon;
grant execute on function private.is_friend_folder(text) to authenticated, service_role;

create policy avatars_select_friends on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and private.is_friend_folder((storage.foldername(name))[1]));

-- ============================================================================
-- Funciones (API). Todas: SECURITY DEFINER, search_path vacío, solo para usuarios con sesión.
-- ============================================================================

-- Añadir amigo por código. Devuelve: sent | accepted | already | not_found | self | rate_limited
create or replace function public.friend_send(code text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  other uuid;
  f public.friendships;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if (select count(*) from private.friend_attempts where user_id = me and at > now() - interval '1 hour') >= 20 then
    return 'rate_limited';
  end if;
  insert into private.friend_attempts (user_id) values (me);
  delete from private.friend_attempts where at < now() - interval '1 day';

  select id into other from public.profiles where codigo_amigo = upper(btrim(code));
  if other is null then return 'not_found'; end if;
  if other = me then return 'self'; end if;

  select * into f from public.friendships
   where least(solicitante, destinatario) = least(me, other) and greatest(solicitante, destinatario) = greatest(me, other);
  if found then
    if f.estado = 'bloqueada' then return 'not_found'; end if;    -- no revelamos el bloqueo
    if f.estado = 'aceptada' then return 'already'; end if;
    if f.solicitante = me then return 'already'; end if;
    update public.friendships set estado = 'aceptada', respondida_en = now() where id = f.id;  -- ya me lo había pedido
    return 'accepted';
  end if;
  insert into public.friendships (solicitante, destinatario) values (me, other);
  return 'sent';
end $$;

create or replace function public.friend_respond(fid uuid, accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if accept then
    update public.friendships set estado = 'aceptada', respondida_en = now()
     where id = fid and destinatario = auth.uid() and estado = 'pendiente';
  else
    delete from public.friendships where id = fid and destinatario = auth.uid() and estado = 'pendiente';
  end if;
end $$;

-- Quitar amigo, cancelar solicitud o desbloquear.
create or replace function public.friend_remove(other uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  delete from public.friendships
   where least(solicitante, destinatario) = least(me, other) and greatest(solicitante, destinatario) = greatest(me, other)
     and (estado <> 'bloqueada' or bloqueado_por = me);
end $$;

create or replace function public.friend_block(other uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or other = me or not exists (select 1 from public.profiles where id = other) then return; end if;
  delete from public.friendships
   where least(solicitante, destinatario) = least(me, other) and greatest(solicitante, destinatario) = greatest(me, other);
  insert into public.friendships (solicitante, destinatario, estado, bloqueado_por, respondida_en)
  values (me, other, 'bloqueada', me, now());
  delete from public.routine_shares where de = other and para = me;
end $$;

create or replace function public.friend_code_reset() returns text
language plpgsql security definer set search_path = '' as $$
declare c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
begin
  update public.profiles set codigo_amigo = c where id = auth.uid();
  return c;
end $$;

-- Amigos, solicitudes y bloqueados (solo los que bloqueé yo).
create or replace function public.friend_list()
returns table (friendship_id uuid, user_id uuid, nombre text, avatar_path text, estado text, entrante boolean, desde timestamptz)
language sql stable security definer set search_path = '' as $$
  select f.id,
         p.id,
         p.nombre,
         p.avatar_path,
         f.estado,
         f.destinatario = auth.uid(),
         coalesce(f.respondida_en, f.created_at)
    from public.friendships f
    join public.profiles p on p.id = case when f.solicitante = auth.uid() then f.destinatario else f.solicitante end
   where (f.solicitante = auth.uid() or f.destinatario = auth.uid())
     and (f.estado <> 'bloqueada' or f.bloqueado_por = auth.uid())
   order by f.estado, p.nombre;
$$;

-- Actividad mía y de mis amigos (respetando la privacidad de cada uno).
create or replace function public.friend_feed(desde date)
returns table (id uuid, user_id uuid, nombre text, avatar_path text, mio boolean, fecha date, titulo text,
               duracion_min int, series int, volumen numeric, records int, detalle jsonb,
               reacciones int, reaccionado boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.user_id, p.nombre, p.avatar_path, a.user_id = auth.uid(), a.fecha, a.titulo,
         a.duracion_min, a.series,
         case when a.user_id = auth.uid() or p.compartir_pesos then a.volumen end,
         a.records,
         case when a.user_id = auth.uid() or p.compartir_pesos then a.detalle end,
         (select count(*)::int from public.reactions r where r.activity_id = a.id),
         exists (select 1 from public.reactions r where r.activity_id = a.id and r.user_id = auth.uid()),
         a.created_at
    from public.activity a
    join public.profiles p on p.id = a.user_id
   where a.deleted_at is null
     and a.fecha >= desde
     and (a.user_id = auth.uid() or (p.compartir_actividad and private.are_friends(a.user_id, auth.uid())))
   order by a.fecha desc, a.created_at desc
   limit 300;
$$;

-- Ranking entre amigos (y yo) entre dos fechas.
create or replace function public.friend_ranking(desde date, hasta date)
returns table (user_id uuid, nombre text, avatar_path text, mio boolean, dias int, entrenos int, volumen numeric)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nombre, p.avatar_path, p.id = auth.uid(),
         count(distinct a.fecha)::int,
         count(a.id)::int,
         case when p.id = auth.uid() or p.compartir_pesos then coalesce(sum(a.volumen), 0) end
    from public.profiles p
    left join public.activity a on a.user_id = p.id and a.deleted_at is null and a.fecha between desde and hasta
   where p.id = auth.uid()
      or (p.compartir_ranking and p.compartir_actividad and private.are_friends(p.id, auth.uid()))
   group by p.id
   order by 5 desc, 7 desc nulls last, p.nombre;
$$;

-- Dar/quitar 💪. Devuelve el estado nuevo.
create or replace function public.react_toggle(aid uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  owner uuid;
begin
  select a.user_id into owner from public.activity a join public.profiles p on p.id = a.user_id
   where a.id = aid and a.deleted_at is null and (a.user_id = me or (p.compartir_actividad and private.are_friends(a.user_id, me)));
  if owner is null then raise exception 'not_found'; end if;
  delete from public.reactions where activity_id = aid and user_id = me;
  if found then return false; end if;
  insert into public.reactions (activity_id, user_id) values (aid, me);
  return true;
end $$;

-- Enviar una rutina a un amigo.
create or replace function public.routine_send(to_user uuid, routine_name text, payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not private.are_friends(me, to_user) then raise exception 'not_friends'; end if;
  if (select count(*) from public.routine_shares s where s.de = me and s.para = to_user) >= 10 then
    raise exception 'too_many';
  end if;
  insert into public.routine_shares (de, para, nombre, datos) values (me, to_user, btrim(routine_name), payload);
end $$;

create or replace function public.routine_inbox()
returns table (id uuid, de uuid, nombre_de text, nombre text, datos jsonb, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.de, p.nombre, s.nombre, s.datos, s.created_at
    from public.routine_shares s join public.profiles p on p.id = s.de
   where s.para = auth.uid() and private.are_friends(s.de, auth.uid())
   order by s.created_at desc;
$$;

create or replace function public.routine_dismiss(sid uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.routine_shares where id = sid and (para = auth.uid() or de = auth.uid());
$$;

do $$
declare fn text;
begin
  foreach fn in array array[
    'friend_send(text)', 'friend_respond(uuid, boolean)', 'friend_remove(uuid)', 'friend_block(uuid)',
    'friend_code_reset()', 'friend_list()', 'friend_feed(date)', 'friend_ranking(date, date)',
    'react_toggle(uuid)', 'routine_send(uuid, text, jsonb)', 'routine_inbox()', 'routine_dismiss(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', fn);
    execute format('grant execute on function public.%s to authenticated', fn);
  end loop;
end $$;
