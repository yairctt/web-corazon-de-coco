-- =============================================================================
-- ajustes.precios_desde: solo las 6 claves fijas de los tamaños del cotizador (src/js/comun/tamanos.mjs):
--   mini, chico, mediano, grande, extra, fiesta  ->  { "mini": 250, "chico": 450, … }
-- Antes el panel dejaba escribir el nombre del tamaño a mano ("Chico (10 personas)"): los valores que ya existen se
-- pasan a su clave cuando se puede inferir por el nombre. Los que no, se quitan y se avisan con NOTICE (nombre y
-- precio) y en el comentario de la columna, para volver a capturarlos en el panel → Ajustes → Precios “desde”:
--   select col_description('public.ajustes'::regclass, (select attnum from pg_attribute
--     where attrelid = 'public.ajustes'::regclass and attname = 'precios_desde'));
-- =============================================================================

create or replace function public.precios_desde_validos(j jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select j is not null
     and jsonb_typeof(j) = 'object'
     and (j - array['mini', 'chico', 'mediano', 'grande', 'extra', 'fiesta']) = '{}'::jsonb
     and not exists (select 1 from jsonb_each(j) e where jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric < 0);
$$;

do $$
declare
  actual jsonb;
  nuevo jsonb := '{}'::jsonb;
  sobran text[] := '{}';
  k text;
  v jsonb;
  n text;
  clave text;
  precio numeric;
begin
  select precios_desde into actual from public.ajustes where id = 1;
  for k, v in select e.key, e.value from jsonb_each(coalesce(actual, '{}'::jsonb)) e loop
    n := lower(translate(btrim(k), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'));
    clave := case
      when n in ('mini', 'chico', 'mediano', 'grande', 'extra', 'fiesta') then n
      when n like 'mini%' or n like '%pareja%' or n like '%bento%' then 'mini'
      when n like 'extra%' then 'extra'
      when n like 'fiesta%' or n like '%pisos%' then 'fiesta'
      when n like 'chico%' then 'chico'
      when n like 'mediano%' then 'mediano'
      when n like 'grande%' then 'grande'
    end;
    precio := case
      when jsonb_typeof(v) = 'number' then (v #>> '{}')::numeric
      when jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^\s*\$?\s*[0-9]+(\.[0-9]+)?\s*$'
        then regexp_replace(v #>> '{}', '[^0-9.]', '', 'g')::numeric
    end;
    if clave is null or precio is null or precio < 0 or nuevo ? clave then
      sobran := sobran || format('"%s" = %s', k, v);
    else
      nuevo := nuevo || jsonb_build_object(clave, precio);
    end if;
  end loop;

  if actual is distinct from nuevo then
    update public.ajustes set precios_desde = nuevo where id = 1;
  end if;
  if cardinality(sobran) > 0 then
    -- Queda registrado porque el CLI no muestra los NOTICE (ver la consulta del encabezado)
    execute format('comment on column public.ajustes.precios_desde is %L',
      'Quitados al pasar a claves fijas (migración 20261209000200): ' || array_to_string(sobran, ', '));
    raise notice 'Precios “desde” que no se pudieron pasar a un tamaño (se quitaron; captúralos de nuevo en Ajustes): %', array_to_string(sobran, ', ');
  end if;
  raise notice 'precios_desde: % -> %', coalesce(actual, '{}'::jsonb), nuevo;
end;
$$;

alter table public.ajustes
  add constraint ajustes_precios_desde_validos check (public.precios_desde_validos(precios_desde));
