-- =============================================================================
-- Corazón de Coco — esquema inicial
-- Tablas del catálogo, rebanadas, ajustes, promociones, pedidos, fechas bloqueadas,
-- administradores, redirecciones de URLs y registro de publicaciones.
-- =============================================================================

create extension if not exists unaccent with schema extensions;

-- -----------------------------------------------------------------------------
-- Funciones auxiliares
-- -----------------------------------------------------------------------------

-- Fecha de hoy en la hora de Cosamaloapan (México centro)
create or replace function public.hoy_mx()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'America/Mexico_City')::date;
$$;

-- Convierte un texto en slug para URL: "Pastel Dragón & Co" -> "pastel-dragon-y-co"
-- (misma regla que scripts/lib/contenido.mjs)
create or replace function public.slugify(texto text)
returns text
language sql
stable
set search_path = ''
as $$
  select trim(both '-' from regexp_replace(
    lower(extensions.unaccent(replace(coalesce(texto, ''), '&', ' y '))),
    '[^a-z0-9]+', '-', 'g'));
$$;

-- Mantiene actualizado_en
create or replace function public.tocar_actualizado_en()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Administradores (usuarios de Supabase Auth con acceso al panel)
-- -----------------------------------------------------------------------------
create table public.admins (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  creado_en timestamptz not null default now()
);

-- ¿El usuario de la sesión es administrador? (security definer: puede leer admins aunque RLS lo impida)
create or replace function public.es_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.user_id = (select auth.uid()));
$$;

-- -----------------------------------------------------------------------------
-- Catálogo
-- -----------------------------------------------------------------------------
create table public.categorias (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  nombre          text not null unique check (length(trim(nombre)) > 0),
  h1              text,
  titulo_seo      text,
  descripcion_seo text,
  intro           text,
  orden           integer not null default 0,
  visible         boolean not null default true,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);

create table public.productos (
  id             uuid primary key default gen_random_uuid(),
  categoria_id   uuid not null references public.categorias (id) on delete restrict,
  slug           text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  nombre         text not null check (length(trim(nombre)) > 0),
  descripcion    text not null default '',
  etiqueta       text,
  foto           text,                      -- ruta dentro del bucket "fotos"
  precio_desde   numeric(10, 2) check (precio_desde is null or precio_desde >= 0),
  visible        boolean not null default true,
  destacado      boolean not null default false,
  orden          integer not null default 0,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (categoria_id, slug)
);
create index productos_categoria_orden_idx on public.productos (categoria_id, orden);

-- -----------------------------------------------------------------------------
-- Rebanadas del día
-- -----------------------------------------------------------------------------
create table public.rebanadas (
  id             uuid primary key default gen_random_uuid(),
  clave          text not null unique check (clave ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), -- id estable para la bandeja
  nombre         text not null check (length(trim(nombre)) > 0),
  descripcion    text not null default '',
  precio         numeric(10, 2) not null check (precio >= 0),
  foto           text,
  etiqueta       text,
  resaltada      boolean not null default false,   -- etiqueta destacada ("hot")
  publicada      boolean not null default true,    -- aparece en el sitio
  disponible     boolean not null default true,    -- false = "Agotado por hoy"
  orden          integer not null default 0,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Ajustes del negocio (una sola fila, id = 1)
-- -----------------------------------------------------------------------------
create table public.ajustes (
  id                smallint primary key default 1 check (id = 1),
  aviso_topbar      text not null default 'Pedidos con 3 días de anticipación',
  horario           jsonb not null default '{
    "lunes":     {"abre": "08:00", "cierra": "20:00"},
    "martes":    {"abre": "08:00", "cierra": "20:00"},
    "miercoles": {"abre": "08:00", "cierra": "20:00"},
    "jueves":    {"abre": "08:00", "cierra": "20:00"},
    "viernes":   {"abre": "08:00", "cierra": "20:00"},
    "sabado":    null,
    "domingo":   {"abre": "16:00", "cierra": "20:00"}
  }'::jsonb,
  dias_anticipacion integer not null default 3 check (dias_anticipacion between 0 and 60),
  capacidad_por_dia integer check (capacidad_por_dia is null or capacidad_por_dia > 0), -- null = sin límite
  cerrado           boolean not null default false,
  cerrado_mensaje   text,
  cerrado_hasta     date,
  zona_entrega      text,
  metodos_pago      text[] not null default '{}',
  precios_desde     jsonb not null default '{}'::jsonb, -- {"mini": 250, "chico": 450, …}
  whatsapp          text not null default '5212881409816' check (whatsapp ~ '^[0-9]{10,15}$'),
  actualizado_en    timestamptz not null default now()
);
insert into public.ajustes (id) values (1);

-- -----------------------------------------------------------------------------
-- Promociones (se muestran solas entre inicio y fin)
-- -----------------------------------------------------------------------------
create table public.promociones (
  id             uuid primary key default gen_random_uuid(),
  titulo         text not null check (length(trim(titulo)) > 0),
  texto          text not null default '',
  foto           text,
  boton_texto    text,
  boton_url      text,
  inicio         timestamptz not null default now(),
  fin            timestamptz,
  activa         boolean not null default true,
  orden          integer not null default 0,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check (fin is null or fin > inicio)
);

-- -----------------------------------------------------------------------------
-- Pedidos (solo panel)
-- -----------------------------------------------------------------------------
create table public.pedidos (
  id             uuid primary key default gen_random_uuid(),
  cliente        text not null check (length(trim(cliente)) > 0),
  telefono       text,
  producto_id    uuid references public.productos (id) on delete set null,
  descripcion    text not null default '',
  fecha          date not null,
  hora           time,
  entrega        text not null default 'recoger' check (entrega in ('recoger', 'domicilio')),
  direccion      text,
  total          numeric(10, 2) check (total is null or total >= 0),
  anticipo       numeric(10, 2) check (anticipo is null or anticipo >= 0),
  estado         text not null default 'pendiente'
                 check (estado in ('pendiente', 'confirmado', 'en_preparacion', 'entregado', 'cancelado')),
  notas          text,
  creado_por     uuid default auth.uid() references auth.users (id) on delete set null,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index pedidos_fecha_idx on public.pedidos (fecha);

-- Días sin pedidos (vacaciones, días llenos por eventos, etc.)
create table public.fechas_bloqueadas (
  fecha     date primary key,
  motivo    text,
  creado_en timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Redirecciones de URLs (el build las convierte en "redirects" de vercel.json)
-- -----------------------------------------------------------------------------
create table public.redirecciones (
  origen     text primary key check (origen ~ '^/'),
  destino    text not null check (destino ~ '^/'),
  permanente boolean not null default true, -- false (307) para productos/categorías ocultos
  creado_en  timestamptz not null default now(),
  check (origen <> destino)
);

-- Registro de publicaciones (Deploy Hook de Vercel)
create table public.publicaciones (
  id             bigint generated always as identity primary key,
  solicitada_por uuid default auth.uid() references auth.users (id) on delete set null,
  solicitada_en  timestamptz not null default now(),
  estado         text not null default 'solicitada' check (estado in ('solicitada', 'error')),
  detalle        text
);

-- -----------------------------------------------------------------------------
-- actualizado_en automático
-- -----------------------------------------------------------------------------
create trigger categorias_actualizado_en before update on public.categorias for each row execute function public.tocar_actualizado_en();
create trigger productos_actualizado_en  before update on public.productos  for each row execute function public.tocar_actualizado_en();
create trigger rebanadas_actualizado_en  before update on public.rebanadas  for each row execute function public.tocar_actualizado_en();
create trigger ajustes_actualizado_en    before update on public.ajustes    for each row execute function public.tocar_actualizado_en();
create trigger promociones_actualizado_en before update on public.promociones for each row execute function public.tocar_actualizado_en();
create trigger pedidos_actualizado_en    before update on public.pedidos    for each row execute function public.tocar_actualizado_en();

-- -----------------------------------------------------------------------------
-- Slugs automáticos: se generan al crear (desde el nombre, únicos) y NO cambian al editar el nombre
-- -----------------------------------------------------------------------------
create or replace function public.asignar_slug_categoria()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  base text;
  candidato text;
  n integer := 1;
begin
  if new.slug is null or new.slug = '' then
    base := coalesce(nullif(public.slugify(new.nombre), ''), 'categoria');
    candidato := base;
    while exists (select 1 from public.categorias c where c.slug = candidato and c.id <> new.id) loop
      n := n + 1;
      candidato := base || '-' || n;
    end loop;
    new.slug := candidato;
  end if;
  return new;
end;
$$;

create or replace function public.asignar_slug_producto()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  base text;
  candidato text;
  n integer := 1;
begin
  if new.slug is null or new.slug = '' then
    base := coalesce(nullif(public.slugify(new.nombre), ''), 'producto');
    candidato := base;
    while exists (select 1 from public.productos p
                  where p.categoria_id = new.categoria_id and p.slug = candidato and p.id <> new.id) loop
      n := n + 1;
      candidato := base || '-' || n;
    end loop;
    new.slug := candidato;
  end if;
  return new;
end;
$$;

create or replace function public.asignar_clave_rebanada()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  base text;
  candidato text;
  n integer := 1;
begin
  if new.clave is null or new.clave = '' then
    base := coalesce(nullif(public.slugify(new.nombre), ''), 'rebanada');
    candidato := base;
    while exists (select 1 from public.rebanadas r where r.clave = candidato and r.id <> new.id) loop
      n := n + 1;
      candidato := base || '-' || n;
    end loop;
    new.clave := candidato;
  end if;
  return new;
end;
$$;

create trigger categorias_slug before insert on public.categorias for each row execute function public.asignar_slug_categoria();
create trigger productos_slug  before insert on public.productos  for each row execute function public.asignar_slug_producto();
create trigger rebanadas_clave before insert on public.rebanadas  for each row execute function public.asignar_clave_rebanada();

-- -----------------------------------------------------------------------------
-- Redirecciones automáticas cuando cambia o desaparece una URL
-- -----------------------------------------------------------------------------

-- Registra origen -> destino sin cadenas (A->B, B->C se vuelve A->C, B->C) ni ciclos
create or replace function public.registrar_redireccion(p_origen text, p_destino text, p_permanente boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_origen = p_destino then
    return;
  end if;
  update public.redirecciones set destino = p_destino where destino = p_origen;
  delete from public.redirecciones where origen = p_destino;   -- la URL de destino vuelve a existir
  delete from public.redirecciones where origen = destino;     -- por si se formó un ciclo
  insert into public.redirecciones (origen, destino, permanente)
  values (p_origen, p_destino, p_permanente)
  on conflict (origen) do update set destino = excluded.destino, permanente = excluded.permanente, creado_en = now();
end;
$$;

-- Una URL que vuelve a existir deja de redirigir
create or replace function public.liberar_url(p_url text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.redirecciones where origen = p_url;
$$;

revoke all on function public.registrar_redireccion(text, text, boolean) from public, anon, authenticated;
revoke all on function public.liberar_url(text) from public, anon, authenticated;

create or replace function public.url_producto(p_categoria_id uuid, p_slug text)
returns text
language sql
stable
set search_path = ''
as $$
  select '/catalogo/' || c.slug || '/' || p_slug from public.categorias c where c.id = p_categoria_id;
$$;

create or replace function public.redirecciones_productos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  url_vieja text;
  url_nueva text;
  url_categoria text;
begin
  if tg_op = 'INSERT' then
    perform public.liberar_url(public.url_producto(new.categoria_id, new.slug));
    return new;
  end if;

  url_vieja := public.url_producto(old.categoria_id, old.slug);

  if tg_op = 'DELETE' then
    -- Producto borrado: su URL lleva a su categoría (permanente)
    select '/catalogo/' || c.slug into url_categoria from public.categorias c where c.id = old.categoria_id;
    if url_categoria is not null then
      perform public.registrar_redireccion(url_vieja, url_categoria, true);
    end if;
    return old;
  end if;

  -- UPDATE
  url_nueva := public.url_producto(new.categoria_id, new.slug);
  if url_nueva is distinct from url_vieja then
    perform public.registrar_redireccion(url_vieja, url_nueva, true);
  end if;
  if old.visible and not new.visible then
    -- Oculto: redirección temporal a su categoría (se quita al volver a mostrarlo)
    perform public.registrar_redireccion(url_nueva, '/catalogo/' || (select c.slug from public.categorias c where c.id = new.categoria_id), false);
  elsif not old.visible and new.visible then
    perform public.liberar_url(url_nueva);
  end if;
  return new;
end;
$$;

create trigger productos_redirecciones
  after insert or update of slug, categoria_id, visible or delete on public.productos
  for each row execute function public.redirecciones_productos();

create or replace function public.redirecciones_categorias()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod record;
begin
  if tg_op = 'INSERT' then
    perform public.liberar_url('/catalogo/' || new.slug);
    return new;
  end if;

  if tg_op = 'DELETE' then
    perform public.registrar_redireccion('/catalogo/' || old.slug, '/catalogo', true);
    return old;
  end if;

  -- UPDATE: cambio de slug -> la categoría y todos sus productos cambian de URL
  if new.slug <> old.slug then
    perform public.registrar_redireccion('/catalogo/' || old.slug, '/catalogo/' || new.slug, true);
    for prod in select p.slug from public.productos p where p.categoria_id = new.id loop
      perform public.registrar_redireccion('/catalogo/' || old.slug || '/' || prod.slug,
                                           '/catalogo/' || new.slug || '/' || prod.slug, true);
    end loop;
  end if;

  -- Ocultar categoría: ella y sus productos visibles redirigen (temporalmente) al catálogo
  if old.visible and not new.visible then
    perform public.registrar_redireccion('/catalogo/' || new.slug, '/catalogo', false);
    for prod in select p.slug from public.productos p where p.categoria_id = new.id and p.visible loop
      perform public.registrar_redireccion('/catalogo/' || new.slug || '/' || prod.slug, '/catalogo', false);
    end loop;
  elsif not old.visible and new.visible then
    perform public.liberar_url('/catalogo/' || new.slug);
    for prod in select p.slug from public.productos p where p.categoria_id = new.id and p.visible loop
      perform public.liberar_url('/catalogo/' || new.slug || '/' || prod.slug);
    end loop;
  end if;
  return new;
end;
$$;

create trigger categorias_redirecciones
  after insert or update of slug, visible or delete on public.categorias
  for each row execute function public.redirecciones_categorias();
