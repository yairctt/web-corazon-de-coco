-- =============================================================================
-- Corazón de Coco — Storage: bucket "fotos"
--
-- - Lectura pública por URL (bucket público): el sitio y el build muestran/descargan las fotos.
--   No hay política de SELECT para el público, así que no puede listar el contenido del bucket.
-- - Subir, reemplazar, listar y borrar: solo administradoras (es_admin()).
-- - Solo WebP (el panel comprime en el navegador antes de subir) y máximo 3 MB por archivo.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 3145728, array['image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "fotos: admins listan" on storage.objects
  for select to authenticated
  using (bucket_id = 'fotos' and (select public.es_admin()));

create policy "fotos: admins suben" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and (select public.es_admin()));

create policy "fotos: admins reemplazan" on storage.objects
  for update to authenticated
  using (bucket_id = 'fotos' and (select public.es_admin()))
  with check (bucket_id = 'fotos' and (select public.es_admin()));

create policy "fotos: admins borran" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fotos' and (select public.es_admin()));
