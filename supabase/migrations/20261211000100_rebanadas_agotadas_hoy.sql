-- ¿Hay rebanadas en el menú de hoy que ya se agotaron?
--
-- Con "Ocultar rebanadas agotadas" encendido, el público no ve las agotadas (RLS), así que el sitio no sabría
-- distinguir "Hoy ya se acabaron las rebanadas" de "Hoy no hay rebanadas". Esta función responde solo eso
-- (un sí/no; nunca nombres, piezas ni stock). La usan el build y el sitio en vivo (GET /rest/v1/rpc/...).
create or replace function public.rebanadas_agotadas_hoy()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rebanadas r
    where r.publicada and r.disponible and r.nivel = 'agotado'
  );
$$;
revoke all on function public.rebanadas_agotadas_hoy() from public;
grant execute on function public.rebanadas_agotadas_hoy() to anon, authenticated, service_role;
