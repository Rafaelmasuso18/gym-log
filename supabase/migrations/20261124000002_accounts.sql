-- ============================================================================
-- Cuentas: registro SOLO con invitación (validado en la base de datos, no se puede saltar
-- llamando directamente a la API de Auth con la clave anónima) + helpers.
-- ============================================================================

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles where id = (select auth.uid()) and rol = 'admin'
  );
$$;

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_code        text := upper(coalesce(new.raw_user_meta_data ->> 'invite', ''));
  v_inv         public.invites%rowtype;
  v_provisioned boolean := coalesce((new.raw_app_meta_data ->> 'provisioned')::boolean, false);
  v_rol         text := 'user';
  v_idioma      text := 'es';
begin
  if v_provisioned then
    -- app_metadata solo lo puede escribir la service_role (npm run create-admin)
    v_rol := coalesce(new.raw_app_meta_data ->> 'rol', 'user');
    if v_rol not in ('user', 'admin') then v_rol := 'user'; end if;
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

  if not v_provisioned then
    update public.invites set usado_por = new.id, usado_en = now() where codigo = v_code;
  end if;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Comprobación previa de la invitación (la usa el endpoint de registro con la service_role
-- para dar un error claro; la validación definitiva sigue siendo el trigger de arriba).
create function public.invite_is_valid(p_code text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.invites
    where codigo = upper(coalesce(p_code, ''))
      and usado_por is null
      and caduca_en >= now()
  );
$$;
revoke all on function public.invite_is_valid(text) from public, anon, authenticated;
grant execute on function public.invite_is_valid(text) to service_role;
