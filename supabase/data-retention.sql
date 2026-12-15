-- Retención de datos: borra IP/navegador de pedidos antiguos y límites caducados.
-- Ejecutar después de security-hardening-rpc.sql.
create or replace function public.purge_old_client_data(p_days int default 90)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  update public.orders
  set client_ip = null, client_agent = null
  where created_at < now() - make_interval(days => greatest(coalesce(p_days, 90), 1))
    and (client_ip is not null or client_agent is not null);
  get diagnostics v = row_count;
  delete from public.rate_limits where window_start < now() - interval '2 days';
  return v;
end $$;
revoke all on function public.purge_old_client_data(int) from public, anon, authenticated;
grant execute on function public.purge_old_client_data(int) to service_role;

-- Programa la limpieza diaria si pg_cron está disponible.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
      perform cron.schedule('purge-client-data', '30 4 * * *', 'select public.purge_old_client_data(90)');
    end if;
  end if;
exception when others then
  raise notice 'No se pudo programar la limpieza: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
