-- =============================================================================
-- Publicar: registrar el job que devuelve el Deploy Hook de Vercel
-- /api/publicar exige que el hook responda 201 con job.id y lo guarda en la solicitud,
-- así cada publicación queda ligada a su despliegue (útil para revisar en Vercel si algo falla).
-- =============================================================================

alter table public.publicaciones add column if not exists job_id text;

create or replace function public.registrar_publicacion_job(p_id bigint, p_job text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.publicaciones set job_id = left(p_job, 100)
   where id = p_id and estado = 'solicitada' and public.es_admin();
$$;

revoke all on function public.registrar_publicacion_job(bigint, text) from public, anon;
grant execute on function public.registrar_publicacion_job(bigint, text) to authenticated;
