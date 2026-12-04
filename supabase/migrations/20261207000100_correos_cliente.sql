-- =============================================================================
-- Correos al cliente (opcional): "Correo (opcional): te mandamos la confirmación y el seguimiento".
-- - pedidos.correo: mismas reglas que validarCorreo() de src/js/comun/validacion.mjs (sitio, panel y /api/pedido).
-- - crear_pedido_web() lo acepta y lo valida (código correo_invalido).
-- - Al anonimizar (12 meses) el correo se borra con lo demás.
-- - seguimiento_pedido() no lo devuelve (no cambia).
-- - pedidos.motivo_rechazo guarda también el motivo de una cancelación (va en el correo y en WhatsApp).
-- =============================================================================

-- Correo ya limpio: minúsculas, sin espacios, máximo 254 (64 antes de la @)
create or replace function public.correo_valido(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select t is not null
     and char_length(t) <= 254
     and t = lower(t)
     and position('@' in t) between 2 and 65
     and t ~ '^[a-z0-9_%+-]+(\.[a-z0-9_%+-]+)*@([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$';
$$;

alter table public.pedidos add column if not exists correo text;
alter table public.pedidos
  add constraint pedidos_correo_valido check (correo is null or public.correo_valido(correo)),
  add constraint pedidos_motivo_valido check (motivo_rechazo is null or (char_length(motivo_rechazo) <= 200 and public.texto_limpio(motivo_rechazo))) not valid;
comment on column public.pedidos.correo is 'Correo opcional del cliente para avisos del pedido (se borra al anonimizar)';
comment on column public.pedidos.motivo_rechazo is 'Motivo al no aceptar o cancelar (va en el mensaje y en el correo al cliente)';

do $$
begin
  alter table public.pedidos validate constraint pedidos_motivo_valido;
exception when check_violation then
  raise notice 'La regla pedidos_motivo_valido no se pudo validar: hay pedidos anteriores que no la cumplen.';
end;
$$;

-- -----------------------------------------------------------------------------
-- crear_pedido_web(): igual que en 20261206000100_validacion_campos.sql, más el correo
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
  correo text := nullif(lower(btrim(coalesce(p ->> 'correo', ''))), '');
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
  if correo is not null and not public.correo_valido(correo) then raise exception 'correo_invalido' using errcode = 'P0001'; end if;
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
    cliente, telefono, correo, descripcion, fecha, franja, entrega, direccion, zona_id, colonia, costo_envio, envio_por_cotizar,
    total, estado, notas, tipo, origen, cotizacion, precio_referencia, aviso_privacidad_en, aparta_hasta, creado_por
  ) values (
    nombre, telefono, correo,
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

-- -----------------------------------------------------------------------------
-- Privacidad: al anonimizar (12 meses) también se borra el correo
-- -----------------------------------------------------------------------------
create or replace function public.anonimizar_pedidos_viejos(p_ahora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  ids uuid[];
begin
  with viejos as (
    update public.pedidos
       set cliente = 'Cliente anonimizado', telefono = null, correo = null, direccion = null, notas = null,
           colonia = null, cotizacion = null, fotos_cliente = '{}', anonimizado_en = p_ahora
     where anonimizado_en is null
       and estado in ('entregado', 'cancelado', 'rechazado')
       and fecha < (public.ahora_mx(p_ahora))::date - interval '12 months'
    returning id
  )
  select coalesce(array_agg(id), '{}') into ids from viejos;
  n := cardinality(ids);
  -- /api/limpiar-referencias borra los archivos en su siguiente pasada
  update public.fotos_referencia set borrar_en = p_ahora where pedido_id = any (ids) and borrar_en is null;
  delete from public.intentos_pedido where creado_en < p_ahora - interval '2 days';
  return n;
end;
$$;
revoke all on function public.anonimizar_pedidos_viejos(timestamptz) from public, anon, authenticated;
grant execute on function public.anonimizar_pedidos_viejos(timestamptz) to service_role;
