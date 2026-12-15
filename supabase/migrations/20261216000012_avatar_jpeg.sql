-- Foto de perfil: además de WebP se admite JPEG (navegadores que no saben generar WebP).
-- El archivo sigue siendo <uid>/avatar.webp (lo exigen las políticas); el tipo real va en su content-type.
update storage.buckets
   set allowed_mime_types = array['image/webp', 'image/jpeg']
 where id = 'avatars';
