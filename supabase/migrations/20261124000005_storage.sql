-- ============================================================================
-- Foto de perfil: bucket PRIVADO "avatars".
--  · Un único archivo por usuario: avatars/<uid>/avatar.webp (se reemplaza al subir otro).
--  · Máximo 500 KB y solo image/webp (el cliente recorta a 512x512 y reescala, lo que además
--    elimina los datos EXIF). Storage aplica estos límites aunque se salten la app.
--  · RLS: solo el propietario puede leer, subir, reemplazar y borrar su foto.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 512000, array['image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = 512000,
      allowed_mime_types = array['image/webp'];

create policy avatars_select_own on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy avatars_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
              and name = (select auth.uid())::text || '/avatar.webp');

create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
              and name = (select auth.uid())::text || '/avatar.webp');

create policy avatars_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
