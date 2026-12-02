-- =============================================================================
-- Corazón de Coco — publicar el sitio y respaldos
--
-- 1. solicitar_publicacion(): la llama /api/publicar con la sesión de la administradora.
--    Comprueba que sea admin y que no haya otra publicación en los últimos 2 minutos, y la registra.
--    Es atómica (bloqueo de la tabla), así dos toques seguidos no lanzan dos builds.
-- 2. Bucket privado "respaldos": el cron semanal guarda ahí un JSON con todas las tablas
--    (con la clave secreta, desde el servidor). Las administradoras solo pueden listar y descargar.
-- =============================================================================

create or replace function public.solicitar_publicacion()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  ultima timestamptz;
  espera integer;
  nueva bigint;
begin
  if not public.es_admin() then
    raise exception 'solo administradoras' using errcode = '42501';
  end if;
  lock table public.publicaciones in share row exclusive mode;
  select max(p.solicitada_en) into ultima from public.publicaciones p where p.estado = 'solicitada';
  if ultima is not null and ultima > now() - interval '2 minutes' then
    espera := ceil(extract(epoch from (ultima + interval '2 minutes' - now())))::integer;
    return jsonb_build_object('permitido', false, 'espera', espera);
  end if;
  insert into public.publicaciones (solicitada_por, estado) values (auth.uid(), 'solicitada') returning id into nueva;
  return jsonb_build_object('permitido', true, 'id', nueva);
end;
$$;

revoke all on function public.solicitar_publicacion() from public, anon;
grant execute on function public.solicitar_publicacion() to authenticated;

-- Si el Deploy Hook falla, /api/publicar marca la solicitud como error (no cuenta para la espera)
create or replace function public.marcar_publicacion_error(p_id bigint, p_detalle text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.publicaciones set estado = 'error', detalle = left(p_detalle, 300)
   where id = p_id and public.es_admin();
$$;

revoke all on function public.marcar_publicacion_error(bigint, text) from public, anon;
grant execute on function public.marcar_publicacion_error(bigint, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Bucket privado de respaldos
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('respaldos', 'respaldos', false, 52428800, array['application/json'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Listar y descargar (con URL firmada): solo administradoras. Escribir y borrar: solo el servidor (clave secreta).
create policy "respaldos: admins listan y descargan" on storage.objects
  for select to authenticated
  using (bucket_id = 'respaldos' and (select public.es_admin()));
