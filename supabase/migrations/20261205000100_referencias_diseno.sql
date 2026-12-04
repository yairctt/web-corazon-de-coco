-- =============================================================================
-- Corazón de Coco — pedidos basados en un diseño del catálogo y/o en fotos del cliente
--
-- 1. Bucket PRIVADO "referencias": fotos que sube el cliente desde /disenar (JPEG o WebP, máx. 3 MB).
--    Nadie del público puede leer, listar ni subir directamente: /api/referencias (con Turnstile y límites)
--    entrega URLs firmadas de subida, una por foto. Las administradoras las ven con URLs firmadas de corta
--    duración (política de SELECT). Escribir y borrar: solo el servidor (clave secreta).
-- 2. fotos_referencia: registro de cada foto entregada (ruta, subida, huella de la conexión, pedido).
--    Sin pedido en 24 h = huérfana. Al anonimizar un pedido (12 meses) sus fotos se marcan para borrar.
-- 3. pedidos.diseno (copia del diseño del catálogo: id, slug, categoría, nombre, foto, url) y
--    pedidos.fotos_cliente (rutas en el bucket). producto_id también apunta al diseño.
-- 4. crear_pedido_con_referencias(): envuelve a crear_pedido_web() en la misma transacción y adjunta el
--    diseño y las fotos (comprueba que existan en Storage, que sean de esa subida y que no estén usadas).
-- 5. Limpieza: Storage no permite borrar archivos desde SQL (trigger protect_objects_delete), así que cada hora
--    pg_cron llama con pg_net a /api/limpiar-referencias, que los borra con la API de Storage. Usa la misma URL
--    base y el mismo secreto que los recordatorios (Vault: cdc_recordatorios_url / cdc_recordatorios_secret).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Bucket privado
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('referencias', 'referencias', false, 3145728, array['image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Solo las administradoras pueden leer (crear URLs firmadas). Sin políticas de escritura: solo la clave secreta.
create policy "referencias: admins ven" on storage.objects
  for select to authenticated
  using (bucket_id = 'referencias' and (select public.es_admin()));

-- -----------------------------------------------------------------------------
-- Pedidos: diseño del catálogo y fotos del cliente
-- -----------------------------------------------------------------------------
alter table public.pedidos
  add column diseno jsonb,
  add column fotos_cliente text[] not null default '{}' check (cardinality(fotos_cliente) <= 3);

-- -----------------------------------------------------------------------------
-- Registro de fotos subidas
-- -----------------------------------------------------------------------------
create table public.fotos_referencia (
  ruta      text primary key check (ruta ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[1-3]\.(jpg|webp)$'),
  subida    uuid not null,
  pedido_id uuid references public.pedidos (id) on delete set null, -- borrar el pedido deja la foto huérfana
  ip_hash   text not null,
  creado_en timestamptz not null default now(),
  borrar_en timestamptz                                             -- marcada al anonimizar el pedido
);
create index fotos_referencia_subida_idx on public.fotos_referencia (subida);
create index fotos_referencia_ip_idx on public.fotos_referencia (ip_hash, creado_en);
create index fotos_referencia_pedido_idx on public.fotos_referencia (pedido_id);

alter table public.fotos_referencia enable row level security;
create policy "fotos_referencia: admins leen" on public.fotos_referencia
  for select to authenticated using ((select public.es_admin()));
revoke all on table public.fotos_referencia from anon;
revoke all on table public.fotos_referencia from authenticated;
grant select on table public.fotos_referencia to authenticated;
grant all on table public.fotos_referencia to service_role;

-- -----------------------------------------------------------------------------
-- /api/referencias: registra una subida (máx. 3 fotos) respetando los límites
--   - 4 subidas por hora por conexión
--   - 300 fotos al día en total (tope de seguridad del bucket)
-- -----------------------------------------------------------------------------
create or replace function public.registrar_subida_referencias(p_subida uuid, p_rutas text[], p_ip_hash text, p_ahora timestamptz default now())
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text;
begin
  if p_subida is null or coalesce(p_ip_hash, '') = '' or p_rutas is null or cardinality(p_rutas) not between 1 and 3 then
    raise exception 'datos_invalidos' using errcode = 'P0001';
  end if;
  foreach r in array p_rutas loop
    if split_part(r, '/', 1) <> p_subida::text then
      raise exception 'datos_invalidos' using errcode = 'P0001';
    end if;
  end loop;
  perform pg_advisory_xact_lock(hashtext('referencias:' || p_ip_hash));
  if (select count(distinct f.subida) from public.fotos_referencia f
       where f.ip_hash = p_ip_hash and f.creado_en > p_ahora - interval '1 hour') >= 4 then
    raise exception 'limite_fotos' using errcode = 'P0001';
  end if;
  if (select count(*) from public.fotos_referencia f where f.creado_en > p_ahora - interval '1 day') + cardinality(p_rutas) > 300 then
    raise exception 'limite_fotos' using errcode = 'P0001';
  end if;
  insert into public.fotos_referencia (ruta, subida, ip_hash, creado_en)
  select x, p_subida, p_ip_hash, p_ahora from unnest(p_rutas) x;
end;
$$;
revoke all on function public.registrar_subida_referencias(uuid, text[], text, timestamptz) from public, anon, authenticated;
grant execute on function public.registrar_subida_referencias(uuid, text[], text, timestamptz) to service_role;

-- -----------------------------------------------------------------------------
-- Crear un pedido web con diseño del catálogo y/o fotos del cliente (solo /api/pedido)
--
-- p: lo mismo que crear_pedido_web, más (solo pasteles)
--   diseno:      "<categoria>/<slug>" de un producto visible (si ya no existe, se ignora)
--   referencias: { subida: uuid, rutas: ["<subida>/1.jpg", …] } (máx. 3)
-- Todo en una transacción: si algo falla, no se crea el pedido ni se descuenta nada.
-- -----------------------------------------------------------------------------
create or replace function public.crear_pedido_con_referencias(p jsonb, p_ip_hash text, p_telefono_hash text, p_ahora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  v_pedido uuid;
  v_ref text := nullif(btrim(coalesce(p ->> 'diseno', '')), '');
  d record;
  v_diseno jsonb;
  v_subida uuid;
  v_rutas text[] := '{}';
  n integer;
begin
  -- Fotos: forma básica antes de crear el pedido
  if p -> 'referencias' is not null and jsonb_typeof(p -> 'referencias') <> 'null' then
    if p ->> 'tipo' <> 'pastel' or jsonb_typeof(p -> 'referencias') <> 'object' or jsonb_typeof(p -> 'referencias' -> 'rutas') <> 'array'
       or jsonb_array_length(p -> 'referencias' -> 'rutas') > 3 then
      raise exception 'fotos_invalidas' using errcode = 'P0001';
    end if;
    begin
      v_subida := (p -> 'referencias' ->> 'subida')::uuid;
    exception when others then
      raise exception 'fotos_invalidas' using errcode = 'P0001';
    end;
    select coalesce(array_agg(distinct x order by x), '{}') into v_rutas from jsonb_array_elements_text(p -> 'referencias' -> 'rutas') x;
    if v_subida is null or cardinality(v_rutas) <> jsonb_array_length(p -> 'referencias' -> 'rutas') then
      raise exception 'fotos_invalidas' using errcode = 'P0001';
    end if;
  end if;

  r := public.crear_pedido_web(p - 'diseno' - 'referencias', p_ip_hash, p_telefono_hash, p_ahora);
  v_pedido := (r ->> 'id')::uuid;

  -- Diseño del catálogo (solo pasteles): se guarda una copia por si luego cambia o se borra
  if v_ref is not null and p ->> 'tipo' = 'pastel' and v_ref ~ '^[a-z0-9-]{1,80}/[a-z0-9-]{1,120}$' then
    select pr.id, pr.slug, pr.nombre, pr.foto, c.slug as cat_slug, c.nombre as cat_nombre into d
      from public.productos pr join public.categorias c on c.id = pr.categoria_id
     where c.slug = split_part(v_ref, '/', 1) and pr.slug = split_part(v_ref, '/', 2)
       and pr.visible and c.visible;
    if found then
      v_diseno := jsonb_build_object('id', d.id, 'slug', d.slug, 'categoria', d.cat_slug, 'categoria_nombre', d.cat_nombre,
        'nombre', d.nombre, 'foto', d.foto, 'url', '/catalogo/' || d.cat_slug || '/' || d.slug);
    end if;
  end if;

  -- Fotos: de esa subida, sin pedido, recientes y subidas de verdad a Storage. Si alguna no cumple, se
  -- deshace todo (también el pedido). Dos pedidos con la misma subida: el segundo ya no las encuentra libres.
  if cardinality(v_rutas) > 0 then
    update public.fotos_referencia f set pedido_id = v_pedido
     where f.ruta = any (v_rutas) and f.subida = v_subida and f.pedido_id is null and f.borrar_en is null
       and f.creado_en > p_ahora - interval '24 hours'
       and exists (select 1 from storage.objects o where o.bucket_id = 'referencias' and o.name = f.ruta);
    get diagnostics n = row_count;
    if n <> cardinality(v_rutas) then
      raise exception 'fotos_invalidas' using errcode = 'P0001';
    end if;
  end if;

  if v_diseno is not null or cardinality(v_rutas) > 0 then
    update public.pedidos pe
       set diseno = v_diseno,
           producto_id = coalesce((v_diseno ->> 'id')::uuid, pe.producto_id),
           fotos_cliente = v_rutas
     where pe.id = v_pedido;
  end if;

  return r || jsonb_build_object('fotos', cardinality(v_rutas), 'diseno', v_diseno -> 'nombre');
end;
$$;
revoke all on function public.crear_pedido_con_referencias(jsonb, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.crear_pedido_con_referencias(jsonb, text, text, timestamptz) to service_role;

-- -----------------------------------------------------------------------------
-- Seguimiento público: ahora con el diseño del catálogo (nunca las fotos del cliente)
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
    'diseno', case when p.diseno is not null then jsonb_build_object('nombre', p.diseno ->> 'nombre', 'url', p.diseno ->> 'url', 'foto', p.diseno ->> 'foto') end,
    'creado_en', p.creado_en
  )
  from public.pedidos p
  where p_token is not null and length(p_token) >= 20 and p.token_seguimiento = p_token;
$$;
revoke all on function public.seguimiento_pedido(text) from public;
grant execute on function public.seguimiento_pedido(text) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Privacidad: al anonimizar (12 meses) también se quitan las fotos del cliente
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
       set cliente = 'Cliente anonimizado', telefono = null, direccion = null, notas = null,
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

-- -----------------------------------------------------------------------------
-- Limpieza (la usa /api/limpiar-referencias con la clave secreta)
-- Fotos por borrar: sin pedido después de 24 h, marcadas al anonimizar, o archivos del bucket sin registro
-- (p. ej. si se borró el pedido). Máximo 500 por pasada.
-- -----------------------------------------------------------------------------
create or replace function public.referencias_por_borrar(p_ahora timestamptz default now())
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select ruta from (
    select f.ruta from public.fotos_referencia f
     where f.borrar_en is not null or (f.pedido_id is null and f.creado_en < p_ahora - interval '24 hours')
    union
    select o.name from storage.objects o
     where o.bucket_id = 'referencias' and o.created_at < p_ahora - interval '24 hours'
       and not exists (select 1 from public.fotos_referencia f where f.ruta = o.name and f.pedido_id is not null and f.borrar_en is null)
  ) x
  order by 1
  limit 500;
$$;

-- Después de borrar los archivos, se quita su registro
create or replace function public.referencias_borradas(p_rutas text[])
returns integer
language sql
security definer
set search_path = ''
as $$
  with b as (delete from public.fotos_referencia where ruta = any (p_rutas) returning 1) select count(*)::integer from b;
$$;
revoke all on function public.referencias_por_borrar(timestamptz) from public, anon, authenticated;
revoke all on function public.referencias_borradas(text[]) from public, anon, authenticated;
grant execute on function public.referencias_por_borrar(timestamptz) to service_role;
grant execute on function public.referencias_borradas(text[]) to service_role;

-- -----------------------------------------------------------------------------
-- Cada hora (pg_cron + pg_net): POST a /api/limpiar-referencias (misma base y secreto que los recordatorios).
-- Si Vault no tiene esos secretos (p. ej. en dev), no hace nada.
-- -----------------------------------------------------------------------------
create or replace function public.llamar_limpieza_referencias()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  destino text;
  secreto text;
begin
  select ds.decrypted_secret into destino from vault.decrypted_secrets ds where ds.name = 'cdc_recordatorios_url';
  select ds.decrypted_secret into secreto from vault.decrypted_secrets ds where ds.name = 'cdc_recordatorios_secret';
  if destino is null or secreto is null or destino !~ '/api/recordatorios/?$' then
    return;
  end if;
  perform net.http_post(
    url := regexp_replace(destino, '/api/recordatorios/?$', '/api/limpiar-referencias'),
    headers := jsonb_build_object('Authorization', 'Bearer ' || secreto, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end;
$$;
revoke all on function public.llamar_limpieza_referencias() from public, anon, authenticated;
grant execute on function public.llamar_limpieza_referencias() to service_role;

select cron.schedule('limpiar-referencias', '17 * * * *', $$select public.llamar_limpieza_referencias()$$);
