-- =============================================================================
-- Corazón de Coco — pedidos desde la web: funciones
--
-- Reglas (decisiones de la dueña):
--  - Rebanadas: para hoy (hasta `rebanadas_limite_minutos` antes del cierre) o mañana; solo por inventario.
--  - Pasteles: desde hoy + días de anticipación, respetando capacidad por día (solo pasteles) y fechas bloqueadas.
--    Un pastel "Nuevo" desde la web aparta el día 24 h; si no se confirma, deja de contar.
--  - Franjas de 2 h derivadas del horario de cada día.
--  - Domicilio: interruptor global, días sin domicilio y zonas activas ("Mi colonia no está" = envío por cotizar).
--  - Límites: 3 pedidos por hora por conexión y 5 al día por teléfono.
-- Los errores de validación se lanzan con código P0001 y un mensaje corto en `message`
-- (p. ej. 'fecha_no_disponible'); /api/pedido los traduce a un texto para el cliente.
-- =============================================================================

-- Hora actual en Cosamaloapan
create or replace function public.ahora_mx(p_ahora timestamptz default now())
returns timestamp
language sql
stable
set search_path = ''
as $$
  select p_ahora at time zone 'America/Mexico_City';
$$;

-- Horario ({abre, cierra}) de una fecha, o null si ese día no se abre
create or replace function public.horario_del_dia(p_fecha date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when jsonb_typeof(h) = 'object' and h ? 'abre' and h ? 'cierra' then h end
    from (select a.horario -> (array['lunes','martes','miercoles','jueves','viernes','sabado','domingo'])[extract(isodow from p_fecha)::int] as h
            from public.ajustes a where a.id = 1) x;
$$;

-- Franjas de 2 h del horario de ese día: {"08:00-10:00", …}. La última puede ser más corta.
create or replace function public.franjas_del_dia(p_fecha date)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  h jsonb := public.horario_del_dia(p_fecha);
  abre time;
  cierra time;
  t time;
  fin time;
  franjas text[] := '{}';
begin
  if h is null then
    return franjas;
  end if;
  abre := (h ->> 'abre')::time;
  cierra := (h ->> 'cierra')::time;
  t := abre;
  while t < cierra loop
    fin := case when cierra - t > interval '2 hours' then t + interval '2 hours' else cierra end;
    franjas := franjas || (to_char(t, 'HH24:MI') || '-' || to_char(fin, 'HH24:MI'));
    exit when fin >= cierra;
    t := fin;
  end loop;
  return franjas;
end;
$$;

-- ¿Cuenta para la capacidad del día? Solo pasteles activos; un "Nuevo" web solo mientras su apartado siga vigente.
create or replace function public.pedido_ocupa_dia(p_estado text, p_tipo text, p_origen text, p_aparta_hasta timestamptz, p_ahora timestamptz default now())
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_tipo = 'pastel' and (
    p_estado in ('esperando_anticipo', 'confirmado', 'en_preparacion', 'listo', 'entregado')
    or (p_estado = 'nuevo' and (p_origen = 'panel' or p_aparta_hasta > p_ahora))
  );
$$;

-- Fechas no disponibles para pasteles (cotizador): bloqueadas o llenas. Reemplaza a la versión anterior.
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
    select f.fecha from public.fechas_bloqueadas f where f.fecha between d and h and f.tipo = 'todo'
    union
    select p.fecha
      from public.pedidos p
     where capacidad is not null
       and p.fecha between d and h
       and public.pedido_ocupa_dia(p.estado, p.tipo, p.origen, p.aparta_hasta)
     group by p.fecha
    having count(*) >= capacidad
    order by 1;
end;
$$;

-- Días sin entrega a domicilio (solo fechas)
create or replace function public.fechas_sin_domicilio(desde date default null, hasta date default null)
returns setof date
language sql
stable
security definer
set search_path = ''
as $$
  select f.fecha from public.fechas_bloqueadas f
   where f.tipo = 'sin_domicilio'
     and f.fecha between coalesce(desde, public.hoy_mx()) and least(coalesce(hasta, coalesce(desde, public.hoy_mx()) + 120), coalesce(desde, public.hoy_mx()) + 180)
   order by 1;
$$;

-- -----------------------------------------------------------------------------
-- Opciones de una fecha para un tipo de pedido (la usa el formulario y la valida crear_pedido_web)
-- Devuelve { permitido, motivo, franjas[], domicilio }.
-- -----------------------------------------------------------------------------
create or replace function public.evaluar_fecha(p_tipo text, p_fecha date, p_ahora timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.ajustes;
  hoy date := (public.ahora_mx(p_ahora))::date;
  hora_actual time := (public.ahora_mx(p_ahora))::time;
  h jsonb := public.horario_del_dia(p_fecha);
  franjas text[] := public.franjas_del_dia(p_fecha);
  bloqueo text;
  ocupados integer;
  domicilio boolean;
  limite time;
  vigentes text[] := '{}';
  f text;
begin
  select * into a from public.ajustes where id = 1;
  if p_tipo not in ('rebanadas', 'pastel') or p_fecha is null then
    return jsonb_build_object('permitido', false, 'motivo', 'datos_invalidos');
  end if;
  if a.cerrado and (a.cerrado_hasta is null or p_fecha < a.cerrado_hasta) then
    return jsonb_build_object('permitido', false, 'motivo', 'cerrado');
  end if;
  if p_fecha < hoy then
    return jsonb_build_object('permitido', false, 'motivo', 'fecha_pasada');
  end if;
  select fb.tipo into bloqueo from public.fechas_bloqueadas fb where fb.fecha = p_fecha;
  if bloqueo = 'todo' then
    return jsonb_build_object('permitido', false, 'motivo', 'fecha_bloqueada');
  end if;
  if h is null or cardinality(franjas) = 0 then
    return jsonb_build_object('permitido', false, 'motivo', 'dia_cerrado');
  end if;

  if p_tipo = 'rebanadas' then
    if p_fecha > hoy + 1 then
      return jsonb_build_object('permitido', false, 'motivo', 'rebanadas_solo_hoy_o_manana');
    end if;
    if p_fecha = hoy then
      limite := (h ->> 'cierra')::time - make_interval(mins => a.rebanadas_limite_minutos);
      if hora_actual >= limite or limite <= (h ->> 'abre')::time then
        return jsonb_build_object('permitido', false, 'motivo', 'hora_limite_pasada');
      end if;
    end if;
  else
    if p_fecha < hoy + a.dias_anticipacion then
      return jsonb_build_object('permitido', false, 'motivo', 'falta_anticipacion');
    end if;
    if p_fecha > hoy + 180 then
      return jsonb_build_object('permitido', false, 'motivo', 'fecha_muy_lejana');
    end if;
    if a.capacidad_por_dia is not null then
      select count(*) into ocupados from public.pedidos p
       where p.fecha = p_fecha and public.pedido_ocupa_dia(p.estado, p.tipo, p.origen, p.aparta_hasta, p_ahora);
      if ocupados >= a.capacidad_por_dia then
        return jsonb_build_object('permitido', false, 'motivo', 'dia_lleno');
      end if;
    end if;
  end if;

  -- Hoy solo quedan las franjas que todavía no terminan
  foreach f in array franjas loop
    if p_fecha > hoy or split_part(f, '-', 2)::time > hora_actual then
      vigentes := vigentes || f;
    end if;
  end loop;
  if cardinality(vigentes) = 0 then
    return jsonb_build_object('permitido', false, 'motivo', 'hora_limite_pasada');
  end if;

  domicilio := a.domicilio_activo and coalesce(bloqueo, '') <> 'sin_domicilio';
  return jsonb_build_object('permitido', true, 'franjas', to_jsonb(vigentes), 'domicilio', domicilio);
end;
$$;

-- -----------------------------------------------------------------------------
-- Inventario
-- -----------------------------------------------------------------------------
-- Mueve el inventario de una rebanada y lo registra. Devuelve el cambio aplicado (0 si no se lleva inventario).
-- Interna: no se expone a la API.
create or replace function public.mover_stock(p_rebanada uuid, p_delta integer, p_motivo text, p_pedido uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s integer;
begin
  select r.stock into s from public.rebanadas r where r.id = p_rebanada for update;
  if not found then
    raise exception 'rebanada_no_existe' using errcode = 'P0001';
  end if;
  if s is null or p_delta = 0 then
    return 0;
  end if;
  if s + p_delta < 0 then
    raise exception 'sin_existencias' using errcode = 'P0001', detail = p_rebanada::text;
  end if;
  update public.rebanadas set stock = s + p_delta where id = p_rebanada;
  insert into public.movimientos_inventario (rebanada_id, delta, motivo, pedido_id, stock_resultante)
  values (p_rebanada, p_delta, p_motivo, p_pedido, s + p_delta);
  return p_delta;
end;
$$;
revoke all on function public.mover_stock(uuid, integer, text, uuid) from public, anon, authenticated;

-- Panel: botones − / + (venta en tienda, horneé más, corrección). Devuelve el inventario nuevo.
create or replace function public.ajustar_stock(p_rebanada uuid, p_delta integer, p_motivo text default 'ajuste')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s integer;
begin
  if not public.es_admin() then
    raise exception 'solo administradoras' using errcode = '42501';
  end if;
  if p_motivo not in ('venta_tienda', 'ajuste') then
    raise exception 'motivo_invalido' using errcode = 'P0001';
  end if;
  select r.stock into s from public.rebanadas r where r.id = p_rebanada;
  if s is null then
    -- Empezar a llevar inventario con un "+"
    if p_delta > 0 then
      return public.fijar_stock(p_rebanada, p_delta);
    end if;
    return null;
  end if;
  if s + p_delta < 0 then
    p_delta := -s; -- con el botón "−" no se baja de 0
  end if;
  perform public.mover_stock(p_rebanada, p_delta, p_motivo);
  return s + p_delta;
end;
$$;

-- Panel: fijar el inventario (p. ej. al empezar el día) o dejar de llevarlo (null)
create or replace function public.fijar_stock(p_rebanada uuid, p_cantidad integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s integer;
begin
  if not public.es_admin() then
    raise exception 'solo administradoras' using errcode = '42501';
  end if;
  if p_cantidad is not null and (p_cantidad < 0 or p_cantidad > 999) then
    raise exception 'cantidad_invalida' using errcode = 'P0001';
  end if;
  select r.stock into s from public.rebanadas r where r.id = p_rebanada for update;
  if not found then
    raise exception 'rebanada_no_existe' using errcode = 'P0001';
  end if;
  update public.rebanadas set stock = p_cantidad where id = p_rebanada;
  if p_cantidad is not null then
    insert into public.movimientos_inventario (rebanada_id, delta, motivo, stock_resultante)
    values (p_rebanada, p_cantidad - coalesce(s, 0), 'ajuste', p_cantidad);
  end if;
  return p_cantidad;
end;
$$;

revoke all on function public.ajustar_stock(uuid, integer, text) from public, anon;
revoke all on function public.fijar_stock(uuid, integer) from public, anon;
grant execute on function public.ajustar_stock(uuid, integer, text) to authenticated;
grant execute on function public.fijar_stock(uuid, integer) to authenticated;

-- Al agregar rebanadas a un pedido activo se descuentan (web o panel); `descontado` recuerda cuántas
create or replace function public.items_descontar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.pedidos;
begin
  select * into p from public.pedidos where id = new.pedido_id;
  if new.rebanada_id is not null and p.estado not in ('cancelado', 'rechazado') then
    new.descontado := -public.mover_stock(new.rebanada_id, -new.cantidad,
      case when p.origen = 'web' then 'pedido_web' else 'pedido_panel' end, new.pedido_id);
  else
    new.descontado := 0;
  end if;
  return new;
end;
$$;
create trigger pedido_items_descontar before insert on public.pedido_items
  for each row execute function public.items_descontar();

-- Al quitar una rebanada de un pedido (o borrar el pedido) se devuelve lo que se había descontado
create or replace function public.items_devolver()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.descontado > 0 and old.rebanada_id is not null then
    perform public.mover_stock(old.rebanada_id, old.descontado, 'devolucion', old.pedido_id);
  end if;
  return old;
end;
$$;
create trigger pedido_items_devolver after delete on public.pedido_items
  for each row execute function public.items_devolver();

-- Cancelar o rechazar devuelve el inventario; reabrir lo vuelve a descontar
create or replace function public.pedidos_inventario_por_estado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  it record;
  inactivo_antes boolean := old.estado in ('cancelado', 'rechazado');
  inactivo_ahora boolean := new.estado in ('cancelado', 'rechazado');
begin
  if not inactivo_antes and inactivo_ahora then
    for it in select * from public.pedido_items where pedido_id = new.id and descontado > 0 and rebanada_id is not null loop
      perform public.mover_stock(it.rebanada_id, it.descontado, 'devolucion', new.id);
      update public.pedido_items set descontado = 0 where id = it.id;
    end loop;
  elsif inactivo_antes and not inactivo_ahora then
    for it in select * from public.pedido_items where pedido_id = new.id and rebanada_id is not null loop
      update public.pedido_items
         set descontado = -public.mover_stock(it.rebanada_id, -it.cantidad,
               case when new.origen = 'web' then 'pedido_web' else 'pedido_panel' end, new.id)
       where id = it.id;
    end loop;
  end if;
  return new;
end;
$$;
create trigger pedidos_inventario_por_estado after update of estado on public.pedidos
  for each row execute function public.pedidos_inventario_por_estado();

-- -----------------------------------------------------------------------------
-- Crear un pedido desde la web (solo /api/pedido, con la clave secreta)
--
-- p: { tipo, nombre, telefono, fecha, franja, entrega, zona_id, colonia, direccion, notas,
--      aviso_privacidad (true), items: [{clave, cantidad}] (rebanadas), cotizacion, precio_referencia (pastel) }
-- p_ip_hash / p_telefono_hash: huellas HMAC calculadas por /api/pedido (límites de envío).
-- Devuelve { id, folio, token, total, costo_envio, envio_por_cotizar }.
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
  if length(nombre) < 2 or length(nombre) > 80 then raise exception 'nombre_invalido' using errcode = 'P0001'; end if;
  if length(telefono) = 12 and telefono like '52%' then telefono := substr(telefono, 3); end if;
  if length(telefono) = 13 and telefono like '521%' then telefono := substr(telefono, 4); end if;
  if telefono !~ '^[0-9]{10}$' then raise exception 'telefono_invalido' using errcode = 'P0001'; end if;
  if coalesce((p ->> 'aviso_privacidad')::boolean, false) is not true then raise exception 'falta_aviso_privacidad' using errcode = 'P0001'; end if;
  if notas is not null and length(notas) > 500 then raise exception 'notas_largas' using errcode = 'P0001'; end if;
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
    if direccion is null or length(direccion) > 300 then raise exception 'direccion_invalida' using errcode = 'P0001'; end if;
    if p ->> 'zona_id' is not null then
      select * into zona from public.zonas_entrega z where z.id = (p ->> 'zona_id')::uuid and z.activa;
      if not found then raise exception 'zona_invalida' using errcode = 'P0001'; end if;
      colonia := zona.nombre;
    elsif colonia is null or length(colonia) > 80 then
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
  end if;

  insert into public.pedidos (
    cliente, telefono, descripcion, fecha, franja, entrega, direccion, zona_id, colonia, costo_envio, envio_por_cotizar,
    total, estado, notas, tipo, origen, cotizacion, precio_referencia, aviso_privacidad_en, aparta_hasta, creado_por
  ) values (
    nombre, telefono,
    case when tipo = 'pastel' then coalesce(left(p -> 'cotizacion' ->> 'resumen', 500), 'Pastel personalizado') else '' end,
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

-- -----------------------------------------------------------------------------
-- Seguimiento público con el token (sin teléfono, dirección ni notas)
-- -----------------------------------------------------------------------------
create or replace function public.seguimiento_pedido(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'folio', p.folio, 'tipo', p.tipo, 'estado', p.estado, 'fecha', p.fecha, 'franja', p.franja, 'hora', p.hora,
    'entrega', p.entrega, 'colonia', p.colonia, 'costo_envio', p.costo_envio, 'envio_por_cotizar', p.envio_por_cotizar,
    'total', p.total, 'anticipo', p.anticipo, 'precio_referencia', p.precio_referencia,
    'resumen', case when p.tipo = 'pastel' then p.descripcion end,
    'nombre', case when p.anonimizado_en is null then split_part(p.cliente, ' ', 1) end,
    'items', coalesce((select jsonb_agg(jsonb_build_object('nombre', i.nombre, 'cantidad', i.cantidad, 'precio', i.precio) order by i.creado_en)
                         from public.pedido_items i where i.pedido_id = p.id), '[]'::jsonb),
    'anticipo_porcentaje', case when p.tipo = 'pastel' then (select a.anticipo_porcentaje from public.ajustes a where a.id = 1) end,
    'whatsapp', (select a.whatsapp from public.ajustes a where a.id = 1),
    'creado_en', p.creado_en
  )
  from public.pedidos p
  where p_token is not null and length(p_token) >= 20 and p.token_seguimiento = p_token;
$$;

-- -----------------------------------------------------------------------------
-- Privacidad: 12 meses después de la fecha, los pedidos terminados se anonimizan (diario con pg_cron)
-- -----------------------------------------------------------------------------
create or replace function public.anonimizar_pedidos_viejos(p_ahora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.pedidos
     set cliente = 'Cliente anonimizado', telefono = null, direccion = null, notas = null,
         colonia = null, cotizacion = null, anonimizado_en = p_ahora
   where anonimizado_en is null
     and estado in ('entregado', 'cancelado', 'rechazado')
     and fecha < (public.ahora_mx(p_ahora))::date - interval '12 months';
  get diagnostics n = row_count;
  delete from public.intentos_pedido where creado_en < p_ahora - interval '2 days';
  return n;
end;
$$;
revoke all on function public.anonimizar_pedidos_viejos(timestamptz) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Permisos de las funciones públicas
-- -----------------------------------------------------------------------------
revoke all on function public.evaluar_fecha(text, date, timestamptz) from public;
revoke all on function public.seguimiento_pedido(text) from public;
revoke all on function public.fechas_sin_domicilio(date, date) from public;
revoke all on function public.franjas_del_dia(date) from public;
revoke all on function public.horario_del_dia(date) from public;
grant execute on function public.evaluar_fecha(text, date, timestamptz) to anon, authenticated, service_role;
grant execute on function public.seguimiento_pedido(text) to anon, authenticated, service_role;
grant execute on function public.fechas_sin_domicilio(date, date) to anon, authenticated, service_role;
grant execute on function public.franjas_del_dia(date) to anon, authenticated, service_role;
grant execute on function public.horario_del_dia(date) to anon, authenticated, service_role;
grant execute on function public.ahora_mx(timestamptz) to anon, authenticated, service_role;
grant execute on function public.pedido_ocupa_dia(text, text, text, timestamptz, timestamptz) to anon, authenticated, service_role;
grant execute on function public.anonimizar_pedidos_viejos(timestamptz) to service_role;
grant execute on function public.mover_stock(uuid, integer, text, uuid) to service_role;

-- -----------------------------------------------------------------------------
-- Tarea diaria (pg_cron): anonimizar pedidos viejos y borrar huellas de límites. 4:30 de Cosamaloapan.
-- -----------------------------------------------------------------------------
create extension if not exists pg_cron;
select cron.schedule('anonimizar-pedidos', '30 10 * * *', $$select public.anonimizar_pedidos_viejos()$$);
