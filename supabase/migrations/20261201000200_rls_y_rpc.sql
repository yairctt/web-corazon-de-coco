-- =============================================================================
-- Corazón de Coco — seguridad (RLS), permisos y RPC pública
--
-- Público (anon): solo lee contenido publicado. Nunca escribe.
-- Administradores (tabla admins): leen y escriben todo.
-- Pedidos, fechas bloqueadas, admins y publicaciones: invisibles para el público.
-- =============================================================================

alter table public.admins            enable row level security;
alter table public.categorias        enable row level security;
alter table public.productos         enable row level security;
alter table public.rebanadas         enable row level security;
alter table public.ajustes           enable row level security;
alter table public.promociones       enable row level security;
alter table public.pedidos           enable row level security;
alter table public.fechas_bloqueadas enable row level security;
alter table public.redirecciones     enable row level security;
alter table public.publicaciones     enable row level security;

-- -----------------------------------------------------------------------------
-- Permisos base (defensa en profundidad además de RLS)
-- -----------------------------------------------------------------------------
-- El público nunca escribe en ninguna tabla
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon;
alter default privileges in schema public revoke insert, update, delete, truncate, references, trigger on tables from anon;

-- Datos privados: el público ni siquiera puede consultarlos
revoke all on table public.pedidos, public.fechas_bloqueadas, public.admins, public.publicaciones from anon;

-- Nadie (salvo la clave secreta) administra la tabla de admins por la API
revoke insert, update, delete, truncate on table public.admins from authenticated;

grant execute on function public.es_admin() to anon, authenticated;

-- -----------------------------------------------------------------------------
-- admins: cada usuario solo puede ver su propia fila
-- -----------------------------------------------------------------------------
create policy "admins: ver la propia fila" on public.admins
  for select to authenticated
  using (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- categorias / productos: el público ve lo visible; los admins todo
-- -----------------------------------------------------------------------------
create policy "categorias: lectura pública de visibles" on public.categorias
  for select to anon, authenticated
  using (visible or (select public.es_admin()));

create policy "categorias: admins escriben" on public.categorias
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

create policy "productos: lectura pública de visibles" on public.productos
  for select to anon, authenticated
  using (
    (visible and exists (select 1 from public.categorias c where c.id = categoria_id and c.visible))
    or (select public.es_admin())
  );

create policy "productos: admins escriben" on public.productos
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

-- -----------------------------------------------------------------------------
-- rebanadas: el público ve las publicadas (incluidas las agotadas)
-- -----------------------------------------------------------------------------
create policy "rebanadas: lectura pública de publicadas" on public.rebanadas
  for select to anon, authenticated
  using (publicada or (select public.es_admin()));

create policy "rebanadas: admins escriben" on public.rebanadas
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

-- -----------------------------------------------------------------------------
-- ajustes: lectura pública; solo admins actualizan (la fila única ya existe)
-- -----------------------------------------------------------------------------
create policy "ajustes: lectura pública" on public.ajustes
  for select to anon, authenticated
  using (true);

create policy "ajustes: admins actualizan" on public.ajustes
  for update to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

-- -----------------------------------------------------------------------------
-- promociones: el público solo ve las vigentes
-- -----------------------------------------------------------------------------
create policy "promociones: lectura pública de vigentes" on public.promociones
  for select to anon, authenticated
  using (
    (activa and inicio <= now() and (fin is null or fin > now()))
    or (select public.es_admin())
  );

create policy "promociones: admins escriben" on public.promociones
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

-- -----------------------------------------------------------------------------
-- Solo admins: pedidos, fechas bloqueadas, publicaciones
-- -----------------------------------------------------------------------------
create policy "pedidos: solo admins" on public.pedidos
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

create policy "fechas_bloqueadas: solo admins" on public.fechas_bloqueadas
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

create policy "publicaciones: solo admins" on public.publicaciones
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

-- -----------------------------------------------------------------------------
-- redirecciones: el build las lee con la clave pública; las escriben los triggers o admins
-- -----------------------------------------------------------------------------
create policy "redirecciones: lectura pública" on public.redirecciones
  for select to anon, authenticated
  using (true);

create policy "redirecciones: admins escriben" on public.redirecciones
  for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));

-- -----------------------------------------------------------------------------
-- RPC pública: fechas sin disponibilidad para el cotizador (solo fechas, sin datos personales)
-- Une las fechas bloqueadas y los días que alcanzaron la capacidad de pedidos (no cancelados).
-- Rango máximo: 180 días.
-- -----------------------------------------------------------------------------
create or replace function public.fechas_no_disponibles(desde date default null, hasta date default null)
returns setof date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d date := coalesce(desde, public.hoy_mx());
  h date := coalesce(hasta, coalesce(desde, public.hoy_mx()) + 120);
  capacidad integer;
begin
  if h < d then
    return;
  end if;
  if h - d > 180 then
    h := d + 180;
  end if;

  select a.capacidad_por_dia into capacidad from public.ajustes a where a.id = 1;

  return query
    select f.fecha from public.fechas_bloqueadas f where f.fecha between d and h
    union
    select p.fecha
      from public.pedidos p
     where capacidad is not null
       and p.fecha between d and h
       and p.estado <> 'cancelado'
     group by p.fecha
    having count(*) >= capacidad
    order by 1;
end;
$$;

revoke all on function public.fechas_no_disponibles(date, date) from public;
grant execute on function public.fechas_no_disponibles(date, date) to anon, authenticated;
