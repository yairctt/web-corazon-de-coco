-- =============================================================================
-- Nombre de las zonas de entrega: misma regla que pedidos.colonia (colonia_valida: 2–60, texto limpio).
-- crear_pedido_web copia zonas_entrega.nombre a pedidos.colonia; una zona mal capturada (p. ej. de 70 caracteres
-- o con espacios dobles) hacía fallar el pedido por el CHECK pedidos_colonia_valida.
-- Mismo criterio en el panel: validarNombreZona() de src/js/comun/validacion.mjs.
-- =============================================================================

-- Espacios de sobra en las zonas que ya existen (si el nombre limpio no choca con otra zona)
update public.zonas_entrega z
   set nombre = regexp_replace(btrim(z.nombre), '\s+', ' ', 'g')
 where z.nombre <> regexp_replace(btrim(z.nombre), '\s+', ' ', 'g')
   and not exists (select 1 from public.zonas_entrega o
                    where o.id <> z.id and o.nombre = regexp_replace(btrim(z.nombre), '\s+', ' ', 'g'));

alter table public.zonas_entrega
  add constraint zonas_entrega_nombre_valido check (public.colonia_valida(nombre)) not valid;

-- Se valida si todas las zonas cumplen; si alguna no, el CHECK queda sin validar (las nuevas y las que se editen sí
-- deben cumplir) y se avisa cuáles son para corregirlas en el panel.
do $$
declare
  malas text;
begin
  select string_agg(format('"%s" (%s caracteres)', nombre, char_length(nombre)), ', ' order by nombre)
    into malas
    from public.zonas_entrega
   where not public.colonia_valida(nombre);
  if malas is null then
    alter table public.zonas_entrega validate constraint zonas_entrega_nombre_valido;
  else
    raise notice 'Zonas de entrega que no cumplen la regla (2 a 60 caracteres, sin espacios dobles ni etiquetas): %. Corrígelas en el panel → Zonas de entrega.', malas;
  end if;
end;
$$;
