-- =============================================================================
-- Corazón de Coco — pedidos desde la web: esquema y permisos
--
-- - pedidos: folio CC-0001, tipo (rebanadas | pastel), origen (web | panel), token de seguimiento,
--   franja, zona y costo de envío, cotización del pastel, apartado de 24 h y estados nuevos.
-- - pedido_items (rebanadas pedidas), zonas_entrega, movimientos_inventario, suscripciones_push,
--   intentos_pedido (límites por conexión/teléfono) y ajustes_privados (datos de pago, plantillas).
-- - rebanadas.stock (inventario aproximado): el público NUNCA lo lee; solo ve `nivel`
--   (disponible | ultimas | agotado).
-- - fechas_bloqueadas.tipo: 'todo' (no hay pedidos) o 'sin_domicilio' (solo se puede recoger).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Ajustes nuevos (públicos) y ajustes privados (solo admins)
-- -----------------------------------------------------------------------------
alter table public.ajustes
  add column domicilio_activo boolean not null default true,
  add column anticipo_porcentaje integer not null default 50 check (anticipo_porcentaje between 0 and 100),
  -- "Rebanadas para hoy" se aceptan hasta N minutos antes del cierre
  add column rebanadas_limite_minutos integer not null default 120 check (rebanadas_limite_minutos between 0 and 720);

create table public.ajustes_privados (
  id                  smallint primary key default 1 check (id = 1),
  datos_anticipo      text,                               -- banco, CLABE, a nombre de… (se comparte por WhatsApp)
  plantillas_whatsapp jsonb not null default '{}'::jsonb, -- mensajes por estado (bloque del panel)
  actualizado_en      timestamptz not null default now()
);
insert into public.ajustes_privados (id) values (1);
create trigger ajustes_privados_actualizado_en before update on public.ajustes_privados
  for each row execute function public.tocar_actualizado_en();

-- -----------------------------------------------------------------------------
-- Zonas de entrega (colonias con costo)
-- -----------------------------------------------------------------------------
create table public.zonas_entrega (
  id             uuid primary key default gen_random_uuid(),
  nombre         text not null unique check (length(trim(nombre)) > 0),
  costo          numeric(10, 2) not null default 0 check (costo >= 0),
  activa         boolean not null default true,
  orden          integer not null default 0,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create trigger zonas_entrega_actualizado_en before update on public.zonas_entrega
  for each row execute function public.tocar_actualizado_en();

-- -----------------------------------------------------------------------------
-- Días sin domicilio
-- -----------------------------------------------------------------------------
alter table public.fechas_bloqueadas
  add column tipo text not null default 'todo' check (tipo in ('todo', 'sin_domicilio'));

-- -----------------------------------------------------------------------------
-- Inventario aproximado de rebanadas
-- -----------------------------------------------------------------------------
alter table public.rebanadas
  add column stock integer check (stock is null or stock >= 0),  -- null = no se lleva inventario
  add column nivel text generated always as (
    case
      when not disponible then 'agotado'
      when stock is null then 'disponible'
      when stock = 0 then 'agotado'
      when stock <= 2 then 'ultimas'
      else 'disponible'
    end
  ) stored;

create table public.movimientos_inventario (
  id              bigint generated always as identity primary key,
  rebanada_id     uuid not null references public.rebanadas (id) on delete cascade,
  delta           integer not null,
  motivo          text not null check (motivo in ('venta_tienda', 'pedido_web', 'pedido_panel', 'devolucion', 'ajuste')),
  pedido_id       uuid,
  stock_resultante integer,
  creado_por      uuid default auth.uid() references auth.users (id) on delete set null,
  creado_en       timestamptz not null default now()
);
create index movimientos_inventario_rebanada_idx on public.movimientos_inventario (rebanada_id, creado_en desc);

-- -----------------------------------------------------------------------------
-- Pedidos
-- -----------------------------------------------------------------------------
create sequence public.pedidos_folio_seq;

-- Token de seguimiento: 144 bits aleatorios en base64url (no adivinable)
create or replace function public.nuevo_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_');
$$;

alter table public.pedidos drop constraint pedidos_estado_check;
update public.pedidos set estado = 'nuevo' where estado = 'pendiente';

alter table public.pedidos
  alter column estado set default 'nuevo',
  add constraint pedidos_estado_check check (estado in
    ('nuevo', 'esperando_anticipo', 'confirmado', 'en_preparacion', 'listo', 'entregado', 'cancelado', 'rechazado')),
  add column folio text not null unique default ('CC-' || lpad(nextval('public.pedidos_folio_seq')::text, 4, '0')),
  add column tipo text not null default 'pastel' check (tipo in ('rebanadas', 'pastel')),
  add column origen text not null default 'panel' check (origen in ('web', 'panel')),
  add column token_seguimiento text not null unique default public.nuevo_token(),
  add column franja text check (franja is null or franja ~ '^[0-2][0-9]:[0-5][0-9]-[0-2][0-9]:[0-5][0-9]$'),
  add column zona_id uuid references public.zonas_entrega (id) on delete set null,
  add column colonia text,
  add column costo_envio numeric(10, 2) check (costo_envio is null or costo_envio >= 0),
  add column envio_por_cotizar boolean not null default false,
  add column cotizacion jsonb,
  add column precio_referencia numeric(10, 2) check (precio_referencia is null or precio_referencia >= 0),
  add column aviso_privacidad_en timestamptz,
  add column aparta_hasta timestamptz,         -- pastel "Nuevo" desde la web: aparta el día 24 h
  add column visto_en timestamptz,             -- la dueña lo abrió en el panel
  add column recordatorio_en timestamptz,      -- se le recordó que no lo ha abierto
  add column motivo_rechazo text,
  add column anonimizado_en timestamptz;

create index pedidos_estado_idx on public.pedidos (estado, fecha);

-- Compatibilidad: el panel publicado antes de esta fase todavía manda 'pendiente'
create or replace function public.estado_compatible()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.estado = 'pendiente' then
    new.estado := 'nuevo';
  end if;
  return new;
end;
$$;
create trigger pedidos_estado_compatible before insert or update of estado on public.pedidos
  for each row execute function public.estado_compatible();

-- Rebanadas pedidas (copia del nombre y precio al momento del pedido)
create table public.pedido_items (
  id          uuid primary key default gen_random_uuid(),
  pedido_id   uuid not null references public.pedidos (id) on delete cascade,
  rebanada_id uuid references public.rebanadas (id) on delete set null,
  nombre      text not null,
  precio      numeric(10, 2) not null check (precio >= 0),
  cantidad    integer not null check (cantidad between 1 and 50),
  descontado  integer not null default 0 check (descontado >= 0), -- piezas que se restaron del inventario
  creado_en   timestamptz not null default now()
);
create index pedido_items_pedido_idx on public.pedido_items (pedido_id);

-- -----------------------------------------------------------------------------
-- Avisos push del panel y límites de pedidos web
-- -----------------------------------------------------------------------------
create table public.suscripciones_push (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  dispositivo text,
  creado_en   timestamptz not null default now(),
  ultimo_uso  timestamptz
);

-- Huellas HMAC de la IP y del teléfono (nunca los datos en claro); se borran a los 2 días
create table public.intentos_pedido (
  id            bigint generated always as identity primary key,
  ip_hash       text not null,
  telefono_hash text not null,
  creado_en     timestamptz not null default now()
);
create index intentos_pedido_ip_idx on public.intentos_pedido (ip_hash, creado_en);
create index intentos_pedido_tel_idx on public.intentos_pedido (telefono_hash, creado_en);

-- -----------------------------------------------------------------------------
-- RLS y permisos
-- -----------------------------------------------------------------------------
alter table public.ajustes_privados       enable row level security;
alter table public.zonas_entrega          enable row level security;
alter table public.movimientos_inventario enable row level security;
alter table public.pedido_items           enable row level security;
alter table public.suscripciones_push     enable row level security;
alter table public.intentos_pedido        enable row level security;

create policy "ajustes_privados: solo admins" on public.ajustes_privados
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));

create policy "zonas_entrega: lectura pública de activas" on public.zonas_entrega
  for select to anon, authenticated using (activa or (select public.es_admin()));
create policy "zonas_entrega: admins escriben" on public.zonas_entrega
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));

create policy "movimientos_inventario: admins leen" on public.movimientos_inventario
  for select to authenticated using ((select public.es_admin()));

create policy "pedido_items: solo admins" on public.pedido_items
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));

create policy "suscripciones_push: las propias de una admin" on public.suscripciones_push
  for all to authenticated
  using (user_id = (select auth.uid()) and (select public.es_admin()))
  with check (user_id = (select auth.uid()) and (select public.es_admin()));
-- intentos_pedido: sin políticas (solo la clave secreta, desde /api/pedido)

-- Público
revoke all on table public.ajustes_privados, public.movimientos_inventario, public.pedido_items,
  public.suscripciones_push, public.intentos_pedido from anon;
grant select on table public.zonas_entrega to anon;

-- rebanadas: el público lee todo MENOS el número de piezas (ve `nivel`)
revoke select on table public.rebanadas from anon;
grant select (id, clave, nombre, descripcion, precio, foto, etiqueta, resaltada, publicada, disponible, orden,
  creado_en, actualizado_en, nivel) on table public.rebanadas to anon;

-- Sesión iniciada (RLS limita a admins)
grant select, update on table public.ajustes_privados to authenticated;
grant select, insert, update, delete on table public.zonas_entrega, public.pedido_items to authenticated;
grant select on table public.movimientos_inventario to authenticated;
grant select, insert, update, delete on table public.suscripciones_push to authenticated;
revoke all on table public.intentos_pedido from authenticated;
-- El inventario solo cambia con ajustar_stock / fijar_stock / pedidos (queda registrado en movimientos)
revoke update on table public.rebanadas from authenticated;
grant update (clave, nombre, descripcion, precio, foto, etiqueta, resaltada, publicada, disponible, orden)
  on table public.rebanadas to authenticated;
-- descontado lo calculan los triggers
revoke update on table public.pedido_items from authenticated;

-- Clave secreta
grant all on table public.ajustes_privados, public.zonas_entrega, public.movimientos_inventario,
  public.pedido_items, public.suscripciones_push, public.intentos_pedido to service_role;
grant usage, select on all sequences in schema public to service_role;
grant usage, select on sequence public.pedidos_folio_seq to authenticated;
