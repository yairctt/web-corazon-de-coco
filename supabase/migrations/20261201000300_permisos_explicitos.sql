-- =============================================================================
-- Corazón de Coco — permisos explícitos por rol
--
-- Los proyectos nuevos de Supabase no otorgan permisos automáticos sobre las tablas creadas por
-- migraciones. Aquí se declara exactamente qué puede hacer cada rol; RLS (migración anterior)
-- decide además qué filas.
--   anon           -> público del sitio (clave publishable sin sesión)
--   authenticated  -> sesión iniciada (el panel); RLS limita la escritura a admins
--   service_role   -> clave secreta (scripts locales y pruebas); ignora RLS
-- =============================================================================

grant usage on schema public to anon, authenticated, service_role;

-- Público: solo lectura del contenido publicable (RLS filtra lo visible/vigente)
grant select on table
  public.categorias, public.productos, public.rebanadas, public.ajustes,
  public.promociones, public.redirecciones
to anon;

-- Sesión iniciada: lectura y escritura (RLS permite escribir solo a admins)
grant select, insert, update, delete on table
  public.categorias, public.productos, public.rebanadas, public.promociones,
  public.pedidos, public.fechas_bloqueadas, public.redirecciones, public.publicaciones
to authenticated;
grant select, update on table public.ajustes to authenticated;  -- la fila única no se crea ni se borra
grant select on table public.admins to authenticated;           -- solo su propia fila (RLS)
grant usage, select on sequence public.publicaciones_id_seq to authenticated;

-- Clave secreta (scripts locales y pruebas)
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Funciones que puede llamar el sitio / el panel
grant execute on function public.es_admin() to anon, authenticated;
grant execute on function public.fechas_no_disponibles(date, date) to anon, authenticated;
grant execute on function public.hoy_mx() to anon, authenticated;
grant execute on function public.slugify(text) to anon, authenticated;
