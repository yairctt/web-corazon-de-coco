-- =============================================================================
-- Validación estricta de los datos que escribe el cliente (y la dueña en el panel).
-- Mismas reglas que src/js/comun/validacion.mjs (sitio, panel y /api/pedido):
--   nombre 2–60 (letras con acentos y ñ, espacios, punto, guion, apóstrofo; al menos 2 letras),
--   WhatsApp de 10 dígitos de México, dirección 5–200, colonia escrita 2–60, dedicatoria ≤ 40 sin emojis,
--   cambios ≤ 500, notas del cliente ≤ 300, rebanadas de 1 a 20 por renglón; textos sin etiquetas HTML,
--   sin caracteres de control y sin espacios de sobra.
-- Los CHECK entran como NOT VALID y se validan si los pedidos que ya existen cumplen (si alguno no, se queda sin
-- validar y se avisa con NOTICE: los pedidos nuevos y los que se editen sí deben cumplir).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Reglas (inmutables: se pueden usar en CHECK)
-- -----------------------------------------------------------------------------

-- Texto de una línea ya limpio: sin espacios al inicio/final ni dobles, sin etiquetas HTML ni caracteres de control
create or replace function public.texto_limpio(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select t is not null
     and t = btrim(t)
     and t !~ '\s\s'
     and t !~ '<[^>]*>'
     and t !~ '[\u0001-\u001F\u007F-\u009F\u200B\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF]';
$$;

-- Texto de varias líneas (notas del panel): como texto_limpio, pero se permiten saltos de línea
create or replace function public.texto_seguro(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select t is not null
     and t = btrim(t)
     and t !~ '<[^>]*>'
     and t !~ '[\u0001-\u0009\u000B-\u001F\u007F-\u009F\u200B\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF]';
$$;

create or replace function public.nombre_valido(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select t is not null
     and char_length(t) <= 60
     and public.texto_limpio(t)
     and t ~ '^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF .''\u2019-]+$'
     and char_length(regexp_replace(t, '[^A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF]', '', 'g')) >= 2;
$$;

create or replace function public.telefono_valido(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select t is not null and t ~ '^[2-9][0-9]{9}$';
$$;

create or replace function public.direccion_valida(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select t is not null
     and char_length(t) between 5 and 200
     and public.texto_limpio(t)
     and t ~ '[A-Za-z0-9\u00C0-\u00FF]';
$$;

-- Colonia guardada en el pedido (de la lista de zonas o escrita por el cliente)
create or replace function public.colonia_valida(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select t is not null and char_length(t) between 2 and 60 and public.texto_limpio(t);
$$;

-- Colonia que escribe el cliente con "Mi colonia no está": además, solo letras, números y . , ' # / -
create or replace function public.colonia_escrita_valida(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public.colonia_valida(t)
     and t ~ '^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF0-9 .,''\u2019#/-]+$'
     and char_length(regexp_replace(t, '[^A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF]', '', 'g')) >= 2;
$$;

-- Dedicatoria (opcional): ≤ 40, letras, números y signos básicos; sin emojis
create or replace function public.dedicatoria_valida(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select t is null or t = '' or (
    char_length(t) <= 40
    and public.texto_limpio(t)
    and t ~ '^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF0-9 .,;:!¡?¿''\u2019"\u201C\u201D()&#/+%-]+$');
$$;

-- "¿Qué cambios o detalles quieres?" (opcional): ≤ 500
create or replace function public.cambios_validos(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select t is null or t = '' or (char_length(t) <= 500 and public.texto_limpio(t));
$$;

-- -----------------------------------------------------------------------------
-- Pedidos que ya existen: espacios de sobra y teléfonos con +52, guiones o espacios
-- -----------------------------------------------------------------------------
update public.pedidos set cliente = regexp_replace(btrim(cliente), '\s+', ' ', 'g')
 where cliente <> regexp_replace(btrim(cliente), '\s+', ' ', 'g');
update public.pedidos set direccion = nullif(regexp_replace(btrim(direccion), '\s+', ' ', 'g'), '')
 where direccion is not null and direccion <> regexp_replace(btrim(direccion), '\s+', ' ', 'g');
update public.pedidos set colonia = nullif(regexp_replace(btrim(colonia), '\s+', ' ', 'g'), '')
 where colonia is not null and colonia <> regexp_replace(btrim(colonia), '\s+', ' ', 'g');
update public.pedidos set notas = nullif(btrim(notas), '') where notas is not null and notas <> btrim(notas);
update public.pedidos set telefono = null where telefono is not null and btrim(telefono) = '';
with t as (
  select id, regexp_replace(telefono, '\D', '', 'g') as d from public.pedidos
   where telefono is not null and not public.telefono_valido(telefono)
)
update public.pedidos p
   set telefono = case when length(t.d) = 12 and t.d like '52%' then substr(t.d, 3)
                       when length(t.d) = 13 and t.d like '521%' then substr(t.d, 4)
                       else t.d end
  from t
 where p.id = t.id
   and public.telefono_valido(case when length(t.d) = 12 and t.d like '52%' then substr(t.d, 3)
                                   when length(t.d) = 13 and t.d like '521%' then substr(t.d, 4)
                                   else t.d end);

-- -----------------------------------------------------------------------------
-- CHECK en la tabla (también protegen lo que escribe el panel)
-- -----------------------------------------------------------------------------
alter table public.pedidos
  add constraint pedidos_cliente_valido check (public.nombre_valido(cliente)) not valid,
  add constraint pedidos_telefono_valido check (telefono is null or public.telefono_valido(telefono)) not valid,
  add constraint pedidos_direccion_valida check (direccion is null or public.direccion_valida(direccion)) not valid,
  add constraint pedidos_colonia_valida check (colonia is null or public.colonia_valida(colonia)) not valid,
  add constraint pedidos_notas_validas check (notas is null or (char_length(notas) <= 1000 and public.texto_seguro(notas))) not valid,
  add constraint pedidos_cotizacion_textos check (
    cotizacion is null or (public.dedicatoria_valida(cotizacion ->> 'dedicatoria') and public.cambios_validos(cotizacion ->> 'cambios'))
  ) not valid;

alter table public.pedido_items drop constraint if exists pedido_items_cantidad_check;
alter table public.pedido_items add constraint pedido_items_cantidad_check check (cantidad between 1 and 20) not valid;

-- Validar ahora los que se pueda (si algún pedido viejo no cumple, la regla queda solo para lo nuevo y editado)
do $$
declare
  c record;
begin
  for c in select conrelid::regclass::text as tabla, conname from pg_constraint
            where conname in ('pedidos_cliente_valido', 'pedidos_telefono_valido', 'pedidos_direccion_valida',
                              'pedidos_colonia_valida', 'pedidos_notas_validas', 'pedidos_cotizacion_textos',
                              'pedido_items_cantidad_check')
  loop
    begin
      execute format('alter table %s validate constraint %I', c.tabla, c.conname);
    exception when check_violation then
      raise notice 'La regla % no se pudo validar: hay pedidos anteriores que no la cumplen.', c.conname;
    end;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- crear_pedido_web(): mismas reglas, con códigos de error para el formulario
-- (igual que en 20261203000200_pedidos_web_funciones.sql salvo las validaciones)
-- -----------------------------------------------------------------------------
create or replace function public.crear_pedido_web(p jsonb, p_ip_hash text, p_telefono_hash text, p_ahora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  tipo text := p ->> 'tipo';
  nombre text := btrim(coalesce(p ->> 'nombre', ''));
  telefono text := regexp_replace(coalesce(p ->> 'telefono', ''), '\D', '', 'g');
  fecha date;
  franja text := p ->> 'franja';
  entrega text := coalesce(p ->> 'entrega', 'recoger');
  direccion text := nullif(btrim(coalesce(p ->> 'direccion', '')), '');
  colonia text := nullif(btrim(coalesce(p ->> 'colonia', '')), '');
  notas text := nullif(btrim(coalesce(p ->> 'notas', '')), '');
  zona public.zonas_entrega;
  ev jsonb;
  nuevo public.pedidos;
  it jsonb;
  reb public.rebanadas;
  cant integer;
  total numeric(10, 2) := 0;
  piezas integer := 0;
  claves text[] := '{}';
begin
  -- Límites de envío (antes que nada)
  if coalesce(p_ip_hash, '') = '' or coalesce(p_telefono_hash, '') = '' then
    raise exception 'datos_invalidos' using errcode = 'P0001';
  end if;
  if (select count(*) from public.intentos_pedido i where i.ip_hash = p_ip_hash and i.creado_en > p_ahora - interval '1 hour') >= 3 then
    raise exception 'limite_conexion' using errcode = 'P0001';
  end if;
  if (select count(*) from public.intentos_pedido i where i.telefono_hash = p_telefono_hash and i.creado_en > p_ahora - interval '1 day') >= 5 then
    raise exception 'limite_telefono' using errcode = 'P0001';
  end if;

  -- Datos del cliente
  if tipo not in ('rebanadas', 'pastel') then raise exception 'tipo_invalido' using errcode = 'P0001'; end if;
  if not public.nombre_valido(nombre) then raise exception 'nombre_invalido' using errcode = 'P0001'; end if;
  if length(telefono) = 12 and telefono like '52%' then telefono := substr(telefono, 3); end if;
  if length(telefono) = 13 and telefono like '521%' then telefono := substr(telefono, 4); end if;
  if not public.telefono_valido(telefono) then raise exception 'telefono_invalido' using errcode = 'P0001'; end if;
  if coalesce((p ->> 'aviso_privacidad')::boolean, false) is not true then raise exception 'falta_aviso_privacidad' using errcode = 'P0001'; end if;
  if notas is not null and not (char_length(notas) <= 300 and public.texto_limpio(notas)) then raise exception 'notas_largas' using errcode = 'P0001'; end if;
  begin
    fecha := (p ->> 'fecha')::date;
  exception when others then
    raise exception 'fecha_invalida' using errcode = 'P0001';
  end;

  -- Fecha, franja y capacidad (el candado evita que dos pedidos simultáneos llenen el mismo día de más)
  if tipo = 'pastel' then
    perform pg_advisory_xact_lock(hashtext('capacidad:' || fecha::text));
  end if;
  ev := public.evaluar_fecha(tipo, fecha, p_ahora);
  if not (ev ->> 'permitido')::boolean then
    raise exception '%', ev ->> 'motivo' using errcode = 'P0001';
  end if;
  if franja is null or not (ev -> 'franjas') ? franja then
    raise exception 'franja_invalida' using errcode = 'P0001';
  end if;

  -- Entrega
  if entrega not in ('recoger', 'domicilio') then raise exception 'entrega_invalida' using errcode = 'P0001'; end if;
  if entrega = 'domicilio' then
    if not (ev ->> 'domicilio')::boolean then raise exception 'sin_domicilio' using errcode = 'P0001'; end if;
    if not public.direccion_valida(direccion) then raise exception 'direccion_invalida' using errcode = 'P0001'; end if;
    if p ->> 'zona_id' is not null then
      select * into zona from public.zonas_entrega z where z.id = (p ->> 'zona_id')::uuid and z.activa;
      if not found then raise exception 'zona_invalida' using errcode = 'P0001'; end if;
      colonia := zona.nombre;
    elsif not public.colonia_escrita_valida(colonia) then
      raise exception 'colonia_invalida' using errcode = 'P0001';
    end if;
  else
    direccion := null; colonia := null;
  end if;

  -- Rebanadas: validar antes de crear (el inventario se descuenta al insertar los items)
  if tipo = 'rebanadas' then
    if jsonb_typeof(p -> 'items') <> 'array' or jsonb_array_length(p -> 'items') = 0 or jsonb_array_length(p -> 'items') > 20 then
      raise exception 'items_invalidos' using errcode = 'P0001';
    end if;
    for it in select * from jsonb_array_elements(p -> 'items') loop
      cant := (it ->> 'cantidad')::integer;
      if cant is null or cant < 1 or cant > 20 or (it ->> 'clave') = any (claves) then
        raise exception 'items_invalidos' using errcode = 'P0001';
      end if;
      claves := claves || (it ->> 'clave');
      select * into reb from public.rebanadas r where r.clave = it ->> 'clave' and r.publicada;
      if not found then raise exception 'items_invalidos' using errcode = 'P0001'; end if;
      if not reb.disponible or (reb.stock is not null and reb.stock < cant) then
        raise exception 'sin_existencias' using errcode = 'P0001', detail = reb.clave;
      end if;
      total := total + reb.precio * cant;
      piezas := piezas + cant;
    end loop;
    if piezas > 40 then raise exception 'items_invalidos' using errcode = 'P0001'; end if;
  elsif p -> 'cotizacion' is null or jsonb_typeof(p -> 'cotizacion') <> 'object' or length((p -> 'cotizacion')::text) > 4000 then
    raise exception 'cotizacion_invalida' using errcode = 'P0001';
  elsif not public.dedicatoria_valida(p -> 'cotizacion' ->> 'dedicatoria') then
    raise exception 'dedicatoria_invalida' using errcode = 'P0001';
  elsif not public.cambios_validos(p -> 'cotizacion' ->> 'cambios') then
    raise exception 'cambios_invalidos' using errcode = 'P0001';
  end if;

  insert into public.pedidos (
    cliente, telefono, descripcion, fecha, franja, entrega, direccion, zona_id, colonia, costo_envio, envio_por_cotizar,
    total, estado, notas, tipo, origen, cotizacion, precio_referencia, aviso_privacidad_en, aparta_hasta, creado_por
  ) values (
    nombre, telefono,
    case when tipo = 'pastel' then coalesce(left(p -> 'cotizacion' ->> 'resumen', 900), 'Pastel personalizado') else '' end,
    fecha, franja, entrega, direccion, zona.id, colonia,
    case when entrega = 'domicilio' and zona.id is not null then zona.costo end,
    entrega = 'domicilio' and zona.id is null,
    case when tipo = 'rebanadas' then total + coalesce(case when entrega = 'domicilio' then zona.costo end, 0) end,
    'nuevo', notas, tipo, 'web',
    case when tipo = 'pastel' then p -> 'cotizacion' end,
    case when tipo = 'pastel' then nullif(p ->> 'precio_referencia', '')::numeric end,
    p_ahora,
    case when tipo = 'pastel' then p_ahora + interval '24 hours' end,
    null
  ) returning * into nuevo;

  if tipo = 'rebanadas' then
    for it in select * from jsonb_array_elements(p -> 'items') loop
      select * into reb from public.rebanadas r where r.clave = it ->> 'clave';
      insert into public.pedido_items (pedido_id, rebanada_id, nombre, precio, cantidad)
      values (nuevo.id, reb.id, reb.nombre, reb.precio, (it ->> 'cantidad')::integer);
    end loop;
  end if;

  insert into public.intentos_pedido (ip_hash, telefono_hash, creado_en) values (p_ip_hash, p_telefono_hash, p_ahora);

  return jsonb_build_object('id', nuevo.id, 'folio', nuevo.folio, 'token', nuevo.token_seguimiento,
    'total', nuevo.total, 'costo_envio', nuevo.costo_envio, 'envio_por_cotizar', nuevo.envio_por_cotizar);
end;
$$;
revoke all on function public.crear_pedido_web(jsonb, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.crear_pedido_web(jsonb, text, text, timestamptz) to service_role;
