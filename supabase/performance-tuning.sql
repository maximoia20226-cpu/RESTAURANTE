-- ============================================================
-- Rendimiento: índices que faltaban y reportes agregados en SQL
-- Ejecutar después de plan-features.sql (última migración).
--
-- Motivo: con muchos pedidos, cargar 1000 pedidos con sus ítems en el
-- panel para calcular reportes crece en memoria. Ahora la base agrega.
-- ============================================================

-- Sesiones de mesa: se consultan en cada apertura de mesa y pedido.
create index if not exists idx_table_sessions_table on public.table_sessions(table_id, status);
create index if not exists idx_table_sessions_restaurant on public.table_sessions(restaurant_id, opened_at desc);

-- Ítems por producto (estadísticas y márgenes).
create index if not exists idx_order_items_product on public.order_items(product_id);

-- Resumen de ventas de un período calculado en la base (una sola consulta).
create or replace function public.restaurant_sales_summary(
  p_restaurant_id uuid,
  p_from timestamptz,
  p_to timestamptz default now(),
  p_tz_offset_minutes int default 0
)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_orders int;
  v_paid int;
  v_sales numeric;
  v_gross numeric;
  v_items int;
  v_cost numeric;
  v_series jsonb;
  v_methods jsonb;
  v_top jsonb;
begin
  if not public.is_member(p_restaurant_id) then raise exception 'No autorizado'; end if;

  select count(*)::int,
         count(*) filter (where o.payment_status = 'paid' or o.status = 'completed')::int,
         coalesce(sum(o.total) filter (where o.payment_status = 'paid' or o.status = 'completed'), 0),
         coalesce(sum(o.total), 0)
  into v_orders, v_paid, v_sales, v_gross
  from public.orders o
  where o.restaurant_id = p_restaurant_id
    and o.created_at >= p_from and o.created_at <= p_to
    and o.status <> 'cancelled';

  select coalesce(sum(i.quantity), 0)::int,
         coalesce(sum(i.quantity * coalesce(pr.cost, 0)), 0)
  into v_items, v_cost
  from public.order_items i
  join public.orders o on o.id = i.order_id
  left join public.products pr on pr.id = i.product_id
  where o.restaurant_id = p_restaurant_id
    and o.created_at >= p_from and o.created_at <= p_to
    and o.status <> 'cancelled';

  select coalesce(jsonb_agg(jsonb_build_object('day', k.day, 'month', k.month, 'total', k.total) order by k.day), '[]'::jsonb)
  into v_series
  from (
    select to_char((o.created_at + make_interval(mins => p_tz_offset_minutes)), 'YYYY-MM-DD') as day,
           to_char((o.created_at + make_interval(mins => p_tz_offset_minutes)), 'YYYY-MM') as month,
           sum(o.total) as total
    from public.orders o
    where o.restaurant_id = p_restaurant_id
      and o.created_at >= p_from and o.created_at <= p_to
      and o.status <> 'cancelled'
    group by 1, 2
  ) k;

  select coalesce(jsonb_object_agg(k.method, k.total), '{}'::jsonb)
  into v_methods
  from (
    select coalesce(o.payment_method, 'cash') as method, sum(o.total) as total
    from public.orders o
    where o.restaurant_id = p_restaurant_id
      and o.created_at >= p_from and o.created_at <= p_to
      and o.status <> 'cancelled'
      and (o.payment_status = 'paid' or o.status = 'completed')
    group by 1
  ) k;

  select coalesce(jsonb_agg(jsonb_build_object('name', k.name, 'qty', k.qty, 'total', k.total, 'cost', k.cost) order by k.total desc), '[]'::jsonb)
  into v_top
  from (
    select max(i.product_name) as name,
           sum(i.quantity)::int as qty,
           sum(i.quantity * i.unit_price) as total,
           sum(i.quantity * coalesce(pr.cost, 0)) as cost
    from public.order_items i
    join public.orders o on o.id = i.order_id
    left join public.products pr on pr.id = i.product_id
    where o.restaurant_id = p_restaurant_id
      and o.created_at >= p_from and o.created_at <= p_to
      and o.status <> 'cancelled'
    group by coalesce(i.product_id::text, i.product_name)
    order by 3 desc
    limit 7
  ) k;

  return jsonb_build_object(
    'orders', v_orders,
    'paid', v_paid,
    'sales', v_sales,
    'gross', v_gross,
    'items_sold', v_items,
    'cost', v_cost,
    'avg', case when v_paid > 0 then round(v_sales / v_paid, 2) else 0 end,
    'paid_pct', case when v_orders > 0 then round(v_paid::numeric * 100 / v_orders) else 0 end,
    'series', v_series,
    'methods', v_methods,
    'top', v_top
  );
end;
$$;

grant execute on function public.restaurant_sales_summary(uuid, timestamptz, timestamptz, int) to authenticated;

notify pgrst, 'reload schema';
