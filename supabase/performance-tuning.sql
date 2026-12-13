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

-- Claves foráneas sin índice (hallazgos de Supabase Advisors).
create index if not exists idx_inventory_movements_created_by on public.inventory_movements(created_by);
create index if not exists idx_inventory_movements_item on public.inventory_movements(item_id);
create index if not exists idx_inventory_movements_order on public.inventory_movements(order_id);
create index if not exists idx_inventory_movements_restaurant on public.inventory_movements(restaurant_id);
create index if not exists idx_orders_created_by on public.orders(created_by);
create index if not exists idx_orders_session on public.orders(session_id);
create index if not exists idx_payments_created_by on public.payments(created_by);
create index if not exists idx_payments_restaurant on public.payments(restaurant_id);
create index if not exists idx_products_category on public.products(category_id);
create index if not exists idx_purchases_created_by on public.purchases(created_by);
create index if not exists idx_push_events_restaurant on public.push_notification_events(restaurant_id);
create index if not exists idx_tables_current_order on public.restaurant_tables(current_order_id);
create index if not exists idx_reviews_table on public.reviews(table_id);
create index if not exists idx_audit_actor on public.security_audit_log(actor);
create index if not exists idx_subscriptions_plan on public.subscriptions(plan_id);
create index if not exists idx_table_sessions_closed_by on public.table_sessions(closed_by);
create index if not exists idx_waiter_calls_order on public.waiter_calls(order_id);
create index if not exists idx_waiter_calls_resolved_by on public.waiter_calls(resolved_by);
create index if not exists idx_waiter_calls_table on public.waiter_calls(table_id);

-- search_path mutable (hallazgo de Advisors).
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

notify pgrst, 'reload schema';
