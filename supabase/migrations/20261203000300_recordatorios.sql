-- =============================================================================
-- Corazón de Coco — recordatorio de pedidos nuevos sin abrir
--
-- Cada 15 minutos (pg_cron) Supabase llama a /api/recordatorios con pg_net. La URL y el secreto se guardan
-- cifrados en Vault (nombres 'cdc_recordatorios_url' y 'cdc_recordatorios_secret'); si no existen
-- (p. ej. en dev), la función no hace nada. La lógica (qué pedidos, avisar una sola vez) vive en el endpoint.
-- =============================================================================

create extension if not exists pg_net with schema extensions;

create or replace function public.llamar_recordatorios()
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
  if destino is null or secreto is null then
    return;
  end if;
  perform net.http_post(
    url := destino,
    headers := jsonb_build_object('Authorization', 'Bearer ' || secreto, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
end;
$$;

revoke all on function public.llamar_recordatorios() from public, anon, authenticated;
grant execute on function public.llamar_recordatorios() to service_role;

select cron.schedule('recordatorios-pedidos', '*/15 * * * *', $$select public.llamar_recordatorios()$$);
