-- =============================================================================
-- Corazón de Coco — catálogos de temporada, presentaciones y sabores
--
-- 1. Categorías de temporada (p. ej. «Navidad 2026»): la dueña las activa y apaga desde el panel.
--    temporada = true  -> se publican solo si están visibles Y dentro de sus fechas (activa_desde / activa_hasta,
--                         ambas opcionales, en la fecha de México: hoy_mx()). Fuera de fechas se tratan como ocultas
--                         (RLS y redirecciones temporales al catálogo, igual que una categoría oculta).
--    mostrar_en_inicio / texto_inicio -> bloque en Inicio con sus productos mientras esté vigente.
-- 2. Cada día (pg_cron, 00:05 de México) revisar_temporadas():
--      - oculta (visible = false) las temporadas cuya activa_hasta ya pasó (y deja sus redirecciones);
--      - quita las redirecciones de las que empiezan hoy;
--      - si algo cambió, pide publicar el sitio: POST a /api/publicar-temporadas con pg_net (misma base y secreto
--        de Vault que /api/recordatorios; sin esos secretos, p. ej. en dev, no llama a nada).
-- 3. productos.presentaciones [{ "nombre": "6 piezas", "precio": 345 }] y productos.sabores ["Limón", …]
--    para cualquier producto. Con presentaciones, el sitio muestra «Desde $<mínimo>» sin usar precio_desde.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Categorías de temporada
-- -----------------------------------------------------------------------------
alter table public.categorias
  add column if not exists temporada         boolean not null default false,
  add column if not exists activa_desde      date,
  add column if not exists activa_hasta      date,
  add column if not exists mostrar_en_inicio boolean not null default false,
  add column if not exists texto_inicio      text;

alter table public.categorias
  add constraint categorias_fechas_orden check (activa_desde is null or activa_hasta is null or activa_hasta >= activa_desde),
  add constraint categorias_texto_inicio_largo check (texto_inicio is null or length(texto_inicio) <= 300);

-- ¿Se publica hoy? (visible y, si es de temporada, dentro de sus fechas)
create or replace function public.categoria_publica(p_visible boolean, p_temporada boolean, p_desde date, p_hasta date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(p_visible, false)
     and (not coalesce(p_temporada, false)
          or ((p_desde is null or p_desde <= public.hoy_mx()) and (p_hasta is null or p_hasta >= public.hoy_mx())));
$$;
grant execute on function public.categoria_publica(boolean, boolean, date, date) to anon, authenticated;

-- RLS: el público ve solo lo publicable hoy
drop policy "categorias: lectura pública de visibles" on public.categorias;
create policy "categorias: lectura pública de visibles" on public.categorias
  for select to anon, authenticated
  using (public.categoria_publica(visible, temporada, activa_desde, activa_hasta) or (select public.es_admin()));

drop policy "productos: lectura pública de visibles" on public.productos;
create policy "productos: lectura pública de visibles" on public.productos
  for select to anon, authenticated
  using (
    (visible and exists (select 1 from public.categorias c where c.id = categoria_id
                           and public.categoria_publica(c.visible, c.temporada, c.activa_desde, c.activa_hasta)))
    or (select public.es_admin())
  );

-- Redirecciones de la categoría y sus productos visibles: temporales al catálogo (ocultar) o liberarlas (mostrar)
create or replace function public.redirigir_categoria(p_id uuid, p_slug text, p_publica boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod record;
begin
  if p_publica then
    perform public.liberar_url('/catalogo/' || p_slug);
  else
    perform public.registrar_redireccion('/catalogo/' || p_slug, '/catalogo', false);
  end if;
  for prod in select p.slug from public.productos p where p.categoria_id = p_id and p.visible loop
    if p_publica then
      perform public.liberar_url('/catalogo/' || p_slug || '/' || prod.slug);
    else
      perform public.registrar_redireccion('/catalogo/' || p_slug || '/' || prod.slug, '/catalogo', false);
    end if;
  end loop;
end;
$$;
revoke all on function public.redirigir_categoria(uuid, text, boolean) from public, anon, authenticated;

-- Igual que antes, pero «oculta» = no publicable hoy (apagada o fuera de fechas)
create or replace function public.redirecciones_categorias()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  prod record;
  antes boolean;
  ahora boolean;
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

  antes := public.categoria_publica(old.visible, old.temporada, old.activa_desde, old.activa_hasta);
  ahora := public.categoria_publica(new.visible, new.temporada, new.activa_desde, new.activa_hasta);
  if antes and not ahora then
    perform public.redirigir_categoria(new.id, new.slug, false);
  elsif ahora and not antes then
    perform public.redirigir_categoria(new.id, new.slug, true);
  end if;
  return new;
end;
$$;

drop trigger categorias_redirecciones on public.categorias;
create trigger categorias_redirecciones
  after insert or update of slug, visible, temporada, activa_desde, activa_hasta or delete on public.categorias
  for each row execute function public.redirecciones_categorias();

-- -----------------------------------------------------------------------------
-- 2. Revisión diaria de temporadas
-- -----------------------------------------------------------------------------
create or replace function public.llamar_publicar_temporadas()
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
    url := regexp_replace(destino, '/api/recordatorios/?$', '/api/publicar-temporadas'),
    headers := jsonb_build_object('Authorization', 'Bearer ' || secreto, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end;
$$;
revoke all on function public.llamar_publicar_temporadas() from public, anon, authenticated;
grant execute on function public.llamar_publicar_temporadas() to service_role;

-- Devuelve { vencidas: [nombres], empiezan: [nombres], publicar: bool }
create or replace function public.revisar_temporadas(p_llamar boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  hoy date := public.hoy_mx();
  vencidas text[] := '{}';
  empiezan text[] := '{}';
begin
  -- Vencidas: el trigger ya no ve el cambio (ayer y hoy ambas «no publicables»), por eso se redirige aquí
  for c in select * from public.categorias where temporada and visible and activa_hasta is not null and activa_hasta < hoy loop
    perform public.redirigir_categoria(c.id, c.slug, false);
    update public.categorias set visible = false where id = c.id;
    vencidas := vencidas || c.nombre;
  end loop;
  -- Empiezan hoy: sus direcciones vuelven a existir
  for c in select * from public.categorias where temporada and activa_desde = hoy
             and public.categoria_publica(visible, temporada, activa_desde, activa_hasta) loop
    perform public.redirigir_categoria(c.id, c.slug, true);
    empiezan := empiezan || c.nombre;
  end loop;
  if cardinality(vencidas) + cardinality(empiezan) > 0 then
    insert into public.publicaciones (solicitada_por, estado, detalle)
    values (null, 'solicitada', left('Automática (temporadas): ' || array_to_string(vencidas || empiezan, ', '), 300));
    if p_llamar then
      perform public.llamar_publicar_temporadas();
    end if;
  end if;
  return jsonb_build_object('vencidas', to_jsonb(vencidas), 'empiezan', to_jsonb(empiezan),
                            'publicar', cardinality(vencidas) + cardinality(empiezan) > 0);
end;
$$;
revoke all on function public.revisar_temporadas(boolean) from public, anon, authenticated;
grant execute on function public.revisar_temporadas(boolean) to service_role;

-- 06:05 UTC = 00:05 en México (sin horario de verano)
select cron.schedule('revisar-temporadas', '5 6 * * *', $$select public.revisar_temporadas()$$);

-- -----------------------------------------------------------------------------
-- 3. Presentaciones y sabores (cualquier producto). Mismas reglas en src/js/comun/presentaciones.mjs
-- -----------------------------------------------------------------------------
create or replace function public.presentaciones_validas(j jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select j is not null
     and jsonb_typeof(j) = 'array'
     and jsonb_array_length(j) <= 20
     and not exists (
       select 1 from jsonb_array_elements(j) e
        where jsonb_typeof(e) <> 'object'
           or (e - array['nombre', 'precio']) <> '{}'::jsonb
           or jsonb_typeof(e -> 'nombre') is distinct from 'string'
           or length(btrim(e ->> 'nombre')) not between 1 and 60
           or jsonb_typeof(e -> 'precio') is distinct from 'number'
           or (e ->> 'precio')::numeric not between 0 and 100000
     );
$$;

create or replace function public.sabores_validos(j jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select j is not null
     and jsonb_typeof(j) = 'array'
     and jsonb_array_length(j) <= 20
     and not exists (
       select 1 from jsonb_array_elements(j) e
        where jsonb_typeof(e) <> 'string' or length(btrim(e #>> '{}')) not between 1 and 40
     );
$$;
grant execute on function public.presentaciones_validas(jsonb) to anon, authenticated;
grant execute on function public.sabores_validos(jsonb) to anon, authenticated;

alter table public.productos
  add column if not exists presentaciones jsonb not null default '[]'::jsonb,
  add column if not exists sabores        jsonb not null default '[]'::jsonb;

alter table public.productos
  add constraint productos_presentaciones_validas check (public.presentaciones_validas(presentaciones)),
  add constraint productos_sabores_validos check (public.sabores_validos(sabores));
