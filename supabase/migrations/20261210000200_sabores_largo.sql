-- Sabores de hasta 80 letras (antes 40): hay sabores compuestos como
-- «Chocolate con cheesecake y crema de avellana». Misma regla en src/js/comun/presentaciones.mjs (LARGO_SABOR).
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
        where jsonb_typeof(e) <> 'string' or length(btrim(e #>> '{}')) not between 1 and 80
     );
$$;
