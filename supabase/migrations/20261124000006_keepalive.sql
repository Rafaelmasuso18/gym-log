-- Función mínima para el "latido" que evita la pausa por inactividad de Supabase Free.
-- Hace una consulta real a la base de datos a través de la API (PostgREST). No devuelve datos.
create function public.keepalive() returns text
language sql stable security invoker set search_path = public as $$
  select 'ok'::text
$$;
revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated, service_role;
