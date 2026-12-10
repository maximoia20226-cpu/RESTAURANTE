-- Cierra los controles del cliente un minuto después del pago y la reseña.
create or replace function public.get_order_tracking(p_order_id uuid, p_public_token uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_restaurant public.restaurants%rowtype;
  v_items jsonb;
  v_paid numeric(12,2);
  v_table_number integer;
  v_table_name text;
  v_reviewed_at timestamptz;
begin
  select * into v_order from public.orders
  where id = p_order_id and public_token = p_public_token;
  if not found then raise exception 'Pedido no encontrado'; end if;

  select * into v_restaurant from public.restaurants where id = v_order.restaurant_id;

  if v_order.table_id is not null then
    select t.number, t.name into v_table_number, v_table_name
    from public.restaurant_tables t where t.id = v_order.table_id;
  end if;

  select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at), '[]'::jsonb)
  into v_items from public.order_items i where i.order_id = v_order.id;

  select coalesce(sum(amount), 0) into v_paid
  from public.payments where order_id = v_order.id and status = 'completed';

  select created_at into v_reviewed_at
  from public.reviews where order_id = v_order.id;

  return jsonb_build_object(
    'order', jsonb_build_object(
      'id', v_order.id, 'order_number', v_order.order_number, 'status', v_order.status,
      'kitchen_status', v_order.kitchen_status, 'payment_status', v_order.payment_status,
      'subtotal', v_order.subtotal, 'tax', v_order.tax, 'service_charge', v_order.service_charge,
      'tip', v_order.tip, 'discount', v_order.discount, 'total', v_order.total,
      'notes', v_order.notes, 'created_at', v_order.created_at, 'paid_at', v_order.paid_at,
      'reviewed_at', v_reviewed_at
    ),
    'items', v_items,
    'paid', v_paid,
    'restaurant', jsonb_build_object('name', v_restaurant.name, 'currency', v_restaurant.currency),
    'table', jsonb_build_object('number', v_table_number, 'name', coalesce(v_table_name, 'Sin mesa'))
  );
end;
$$;

create or replace function public.call_waiter(p_slug text, p_table_token uuid, p_reason text default 'Asistencia')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_restaurant public.restaurants;
  v_table public.restaurant_tables;
  v_existing uuid;
  v_id uuid;
  v_payment_status text;
  v_paid_at timestamptz;
  v_reviewed_at timestamptz;
begin
  if not public.check_rate_limit('call_waiter:' || p_table_token::text || ':' || coalesce(inet_client_addr()::text, 'anon'), 12, 60) then
    raise exception 'Demasiadas solicitudes. Intenta más tarde.';
  end if;

  select * into v_restaurant from public.restaurants where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  select * into v_table from public.restaurant_tables
  where qr_token = p_table_token and restaurant_id = v_restaurant.id and active;
  if not found then raise exception 'Mesa no válida'; end if;

  select o.payment_status, o.paid_at, r.created_at
  into v_payment_status, v_paid_at, v_reviewed_at
  from public.orders o
  left join public.reviews r on r.order_id = o.id
  where o.table_id = v_table.id
  order by o.created_at desc, o.id desc
  limit 1;

  if found and v_payment_status = 'paid' and v_paid_at is not null and v_reviewed_at is not null
    and now() >= greatest(v_paid_at, v_reviewed_at) + interval '1 minute' then
    raise exception 'La cuenta ya fue cerrada. Solicita ayuda al personal.';
  end if;

  select id into v_existing from public.waiter_calls
  where table_id = v_table.id and status = 'pending' and created_at > now() - interval '90 seconds'
  order by created_at desc limit 1;

  if v_existing is not null then
    if coalesce(p_reason, '') = 'Cuenta' then
      update public.waiter_calls set reason = 'Cuenta' where id = v_existing and reason <> 'Cuenta';
    end if;
    return v_existing;
  end if;

  insert into public.waiter_calls (restaurant_id, table_id, reason)
  values (v_restaurant.id, v_table.id, coalesce(nullif(left(coalesce(p_reason, ''), 120), ''), 'Asistencia'))
  returning id into v_id;

  return v_id;
end;
$$;
