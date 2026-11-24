-- GoTrue crea el usuario y DESPUÉS le aplica app_metadata, así que el trigger no puede fiarse de
-- app_metadata en el INSERT. Para crear cuentas sin invitación (el administrador inicial y los usuarios
-- temporales de `npm run doctor -- --deep`) se usa un token de un solo uso y corta vida que solo la
-- service_role puede crear. Un registro público no puede adivinarlo (256 bits) ni leer la tabla.
create table public.provision_tokens (
  token      text primary key,
  rol        text not null default 'user' check (rol in ('user', 'admin')),
  expires_at timestamptz not null default (now() + interval '5 minutes')
);
alter table public.provision_tokens enable row level security;
revoke all on public.provision_tokens from public, anon, authenticated;
grant all on public.provision_tokens to service_role;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_code   text := upper(coalesce(new.raw_user_meta_data ->> 'invite', ''));
  v_token  text := coalesce(new.raw_user_meta_data ->> 'provision_token', '');
  v_inv    public.invites%rowtype;
  v_rol    text := 'user';
  v_prov   boolean := false;
  v_idioma text := 'es';
begin
  if v_token <> '' then
    delete from public.provision_tokens
      where token = v_token and expires_at >= now()
      returning rol into v_rol;
    if found then
      v_prov := true;
    else
      raise exception 'invalid_provision_token' using errcode = 'P0001';
    end if;
  else
    select * into v_inv from public.invites where codigo = v_code for update;
    if not found or v_inv.usado_por is not null or v_inv.caduca_en < now() then
      raise exception 'invalid_invite' using errcode = 'P0001';
    end if;
  end if;

  if new.raw_user_meta_data ->> 'idioma' in ('es', 'en') then
    v_idioma := new.raw_user_meta_data ->> 'idioma';
  end if;

  insert into public.profiles (id, email, nombre, idioma, rol, consentimiento_en)
  values (
    new.id,
    new.email,
    left(coalesce(new.raw_user_meta_data ->> 'nombre', ''), 80),
    v_idioma,
    v_rol,
    nullif(new.raw_user_meta_data ->> 'consent_at', '')::timestamptz
  );

  if not v_prov then
    update public.invites set usado_por = new.id, usado_en = now() where codigo = v_code;
  end if;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function public.handle_new_user() to supabase_auth_admin;
    grant select, delete on public.provision_tokens to supabase_auth_admin;
  end if;
end $$;
