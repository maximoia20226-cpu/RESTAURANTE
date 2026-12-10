-- Devuelve el pedido activo y conserva el pago confirmado durante 15 segundos para evitar que se vuelva a pagar al recargar.
create or replace function public.resolve_table(p_slug text, p_token uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_restaurant public.restaurants%rowtype;
  v_table public.restaurant_tables%rowtype;
  v_active_order jsonb;
begin
  select * into v_restaurant from public.restaurants where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  select * into v_table from public.restaurant_tables
  where qr_token = p_token and restaurant_id = v_restaurant.id and active;
  if not found then raise exception 'Código QR inválido'; end if;

  select jsonb_build_object('id', o.id, 'public_token', o.public_token)
  into v_active_order
  from public.orders o
  where o.table_id = v_table.id
    and (
      o.status not in ('completed','cancelled')
      or (o.payment_status = 'paid' and o.paid_at > now() - interval '15 seconds' and o.paid_at <= now())
    )
  order by case when o.status not in ('completed','cancelled') then 0 else 1 end,
    case when o.id = v_table.current_order_id then 0 else 1 end,
    o.created_at desc, o.id desc
  limit 1;

  return jsonb_build_object(
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id, 'name', v_restaurant.name, 'slug', v_restaurant.slug,
      'currency', v_restaurant.currency, 'logo_url', v_restaurant.logo_url,
      'tax_rate', v_restaurant.tax_rate, 'service_charge', v_restaurant.service_charge
    ),
    'table', jsonb_build_object(
      'id', v_table.id, 'number', v_table.number, 'name', v_table.name,
      'seats', v_table.seats, 'status', v_table.status, 'qr_token', v_table.qr_token
    ),
    'active_order', v_active_order
  );
end;
$$;
