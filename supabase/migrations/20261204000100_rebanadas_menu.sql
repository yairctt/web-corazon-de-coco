-- Rebanadas: "En el menú hoy" y "Ocultar rebanadas agotadas".
--
-- - rebanadas.disponible pasa a significar "En el menú hoy": apagado = la rebanada NO aparece en el sitio
--   (ni en el build ni en vivo) y no se puede pedir (crear_pedido_web ya la rechaza).
-- - El inventario (stock) decide el estado público de las que están en el menú: disponible / ultimas / agotado.
-- - ajustes.ocultar_rebanadas_agotadas (por defecto false): si está encendido, las que llegan a 0 también
--   desaparecen del sitio.
-- - publicada sigue siendo "Activa": apagada, la rebanada se guarda pero no sale ni en Hoy ni en el sitio.

alter table public.ajustes
  add column ocultar_rebanadas_agotadas boolean not null default false;

-- Lo que el público puede ver (lo usa la política; el admin sigue viendo todo)
create or replace function public.rebanada_visible(p_publicada boolean, p_disponible boolean, p_nivel text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_publicada and p_disponible
    and not (p_nivel = 'agotado'
             and coalesce((select a.ocultar_rebanadas_agotadas from public.ajustes a where a.id = 1), false));
$$;
revoke all on function public.rebanada_visible(boolean, boolean, text) from public;
grant execute on function public.rebanada_visible(boolean, boolean, text) to anon, authenticated, service_role;

drop policy "rebanadas: lectura pública de publicadas" on public.rebanadas;
create policy "rebanadas: lectura pública de las del menú" on public.rebanadas
  for select to anon, authenticated
  using (public.rebanada_visible(publicada, disponible, nivel) or (select public.es_admin()));
