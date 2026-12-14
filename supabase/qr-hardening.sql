-- ============================================================
-- Protección del QR de mesa
-- Ejecutar después de plan-limits.sql (última migración).
--
-- 1) Los pedidos de la carta QR entran "por confirmar": el personal
--    los acepta o rechaza antes de que lleguen a cocina.
-- 2) El pedido activo de una mesa deja de filtrarse a cualquiera que
--    tenga una foto del QR: solo se entrega al dispositivo que ya
--    conoce su public_token.
-- 3) Límites más estrictos, bloqueo temporal tras un rechazo y
--    registro de IP/navegador de origen.
-- 4) Opción por local (settings.qrRequireOpenTable): exigir que el
--    mesero abra la mesa antes de aceptar pedidos QR.
-- ============================================================

-- 0) Origen del pedido QR (para que el personal pueda evaluarlo).
alter table public.orders add column if not exists client_ip text;
alter table public.orders add column if not exists client_agent text;

-- IP real del cliente (PostgREST expone x-forwarded-for).
create or replace function public.request_client_ip()
returns text language sql stable set search_path = public as $$
  select coalesce(
    nullif(trim(split_part(coalesce(current_setting('request.headers', true), '{}')::json->>'x-forwarded-for', ',', 1)), ''),
    nullif(inet_client_addr()::text, ''),
    'anon'
  );
$$;
revoke all on function public.request_client_ip() from public, anon, authenticated;

-- ¿Está bloqueado este QR para esta IP? (se activa al rechazar un pedido)
create or replace function public.qr_is_blocked(p_token uuid, p_ip text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.rate_limits rl
    where rl.key = 'qr_block:' || p_token::text || ':' || coalesce(p_ip, 'anon')
      and rl.window_start > now() - interval '15 minutes'
  );
$$;
revoke all on function public.qr_is_blocked(uuid, text) from public, anon, authenticated;

-- Agrega productos a un pedido QR abierto y recalcula sus totales.
create or replace function public.append_qr_order_items(p_order_id uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_restaurant public.restaurants;
  v_item jsonb;
  v_product_id uuid;
  v_product_name text;
  v_unit_price numeric(12,2);
  v_quantity int;
  v_subtotal numeric(12,2);
  v_tax numeric(12,2);
  v_service numeric(12,2);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if v_order.payment_status <> 'unpaid'
     or v_order.status not in ('pending','confirmed')
     or v_order.kitchen_status <> 'pending' then
    raise exception 'El pedido ya no admite más productos';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido no tiene productos';
  end if;
  select * into v_restaurant from public.restaurants where id = v_order.restaurant_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_product_id := nullif(v_item->>'product_id', '')::uuid;
    v_quantity := greatest(coalesce((v_item->>'quantity')::integer, 1), 1);
    select id, name, price into v_product_id, v_product_name, v_unit_price
    from public.products
    where id = v_product_id and restaurant_id = v_order.restaurant_id and is_available;
    if not found then raise exception 'Producto no disponible o inexistente'; end if;
    insert into public.order_items (order_id, product_id, product_name, unit_price, quantity, notes)
    values (p_order_id, v_product_id, v_product_name, v_unit_price, v_quantity, nullif(v_item->>'notes', ''));
  end loop;

  select coalesce(sum(unit_price * quantity), 0) into v_subtotal
  from public.order_items where order_id = p_order_id;
  v_tax := round(v_subtotal * v_restaurant.tax_rate / 100.0, 2);
  v_service := round(v_subtotal * v_restaurant.service_charge / 100.0, 2);

  update public.orders
  set subtotal = v_subtotal, tax = v_tax, service_charge = v_service,
      total = v_subtotal + v_tax + v_service + tip - discount
  where id = p_order_id
  returning * into v_order;

  return jsonb_build_object(
    'order_id', v_order.id, 'order_number', v_order.order_number, 'public_token', v_order.public_token,
    'subtotal', v_order.subtotal, 'tax', v_order.tax, 'service_charge', v_order.service_charge,
    'total', v_order.total, 'status', v_order.status
  );
end;
$$;
revoke all on function public.append_qr_order_items(uuid, jsonb) from public, anon, authenticated;

-- 1) Pedido desde la carta QR: límites estrictos, bloqueo, un solo ticket
--    abierto por mesa y origen registrado.
create or replace function public.place_qr_order(
  p_slug text,
  p_table_token uuid,
  p_customer_name text,
  p_items jsonb,
  p_notes text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_restaurant public.restaurants;
  v_table public.restaurant_tables;
  v_existing public.orders;
  v_result jsonb;
  v_order_id uuid;
  v_ip text := public.request_client_ip();
  v_agent text;
begin
  v_agent := left(coalesce(current_setting('request.headers', true)::json->>'user-agent', ''), 300);

  if public.qr_is_blocked(p_table_token, v_ip) then
    raise exception 'Esta mesa está bloqueada temporalmente. Pide ayuda al mesero.';
  end if;
  if not public.check_rate_limit('qr_order:' || p_table_token::text || ':' || v_ip, 5, 600) then
    raise exception 'Demasiadas solicitudes. Intenta más tarde.';
  end if;

  select * into v_restaurant from public.restaurants where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  select * into v_table from public.restaurant_tables
  where qr_token = p_table_token and restaurant_id = v_restaurant.id and active;
  if not found then raise exception 'Código QR inválido o mesa inactiva'; end if;

  -- 4) Mesa abierta por el personal (opcional por local).
  if coalesce((v_restaurant.settings->>'qrRequireOpenTable')::boolean, false) then
    if not exists (
      select 1 from public.table_sessions ts
      where ts.table_id = v_table.id and ts.status = 'open'
    ) then
      raise exception 'La mesa aún no está abierta. Pide a tu mesero que la abra.';
    end if;
  end if;

  -- 3) Un solo ticket abierto por mesa: los productos se agregan a ese pedido.
  select * into v_existing from public.orders o
  where o.table_id = v_table.id
    and o.source = 'qr'
    and o.payment_status = 'unpaid'
    and o.status in ('pending','confirmed')
    and o.kitchen_status = 'pending'
    and o.created_at > now() - interval '30 minutes'
  order by o.created_at desc
  limit 1;

  if v_existing.id is not null then
    v_result := public.append_qr_order_items(v_existing.id, p_items);
    update public.orders
    set client_ip = coalesce(client_ip, v_ip), client_agent = coalesce(client_agent, v_agent)
    where id = v_existing.id;
    return v_result;
  end if;

  v_result := public.create_order_internal(
    v_restaurant.id, v_table.id, p_items,
    coalesce(nullif(left(coalesce(p_customer_name, ''), 120), ''), 'Cliente ' || v_table.name),
    nullif(left(coalesce(p_notes, ''), 1000), ''), 'qr', null
  );
  v_order_id := (v_result->>'order_id')::uuid;
  update public.orders set client_ip = v_ip, client_agent = v_agent where id = v_order_id;
  return v_result;
end;
$$;

-- 2) resolve_table: el pedido activo solo se entrega al dispositivo que ya
--    conoce su public_token (evita que una foto del QR vea la cuenta ajena).
drop function if exists public.resolve_table(text, uuid);
create or replace function public.resolve_table(p_slug text, p_token uuid, p_public_token uuid default null)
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

  if p_public_token is not null then
    select jsonb_build_object('id', o.id, 'public_token', o.public_token)
    into v_active_order
    from public.orders o
    where o.table_id = v_table.id
      and o.public_token = p_public_token
      and (
        o.status not in ('completed','cancelled')
        or (o.payment_status = 'paid' and o.paid_at > now() - interval '15 seconds' and o.paid_at <= now())
      )
    order by case when o.status not in ('completed','cancelled') then 0 else 1 end,
      o.created_at desc, o.id desc
    limit 1;
  end if;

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
grant execute on function public.resolve_table(text, uuid, uuid) to anon, authenticated;

-- 1) Aceptar / rechazar un pedido QR desde el panel. Solo sala/administración:
--    cocina no puede confirmar pedidos que no ha visto el mesero.
create or replace function public.confirm_qr_order(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if not public.has_role(v_order.restaurant_id, array['owner','admin','cashier','waiter']) then
    raise exception 'No autorizado';
  end if;
  if v_order.source <> 'qr' then raise exception 'Este pedido no es de la carta QR'; end if;
  if v_order.status <> 'pending' then raise exception 'El pedido ya fue procesado'; end if;

  update public.orders set status = 'confirmed' where id = p_order_id returning * into v_order;
  perform public.log_security_event('qr_order_confirmed', v_order.restaurant_id, auth.uid(),
    jsonb_build_object('order_id', p_order_id, 'client_ip', v_order.client_ip));
  return jsonb_build_object('id', v_order.id, 'status', v_order.status);
end;
$$;
grant execute on function public.confirm_qr_order(uuid) to authenticated;

create or replace function public.reject_qr_order(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_token uuid;
  v_ip text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if not public.has_role(v_order.restaurant_id, array['owner','admin','cashier','waiter']) then
    raise exception 'No autorizado';
  end if;
  if v_order.source <> 'qr' then raise exception 'Este pedido no es de la carta QR'; end if;
  if v_order.status in ('completed','cancelled') then raise exception 'El pedido ya fue procesado'; end if;

  update public.orders set status = 'cancelled', kitchen_status = 'served'
  where id = p_order_id returning * into v_order;

  v_ip := coalesce(v_order.client_ip, 'anon');
  if v_order.table_id is not null then
    select qr_token into v_token from public.restaurant_tables where id = v_order.table_id;
  end if;
  if v_token is not null then
    insert into public.rate_limits (key, window_start, count)
    values ('qr_block:' || v_token::text || ':' || v_ip, date_trunc('minute', now()), 1000000)
    on conflict (key, window_start) do update set count = 1000000;
  end if;

  perform public.log_security_event('qr_order_rejected', v_order.restaurant_id, auth.uid(),
    jsonb_build_object('order_id', p_order_id, 'client_ip', v_ip));
  return jsonb_build_object('id', v_order.id, 'blocked_ip', v_ip);
end;
$$;
grant execute on function public.reject_qr_order(uuid) to authenticated;

-- 4) Abrir mesa desde el panel (requerido si qrRequireOpenTable está activo).
create or replace function public.open_table(p_table_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_table public.restaurant_tables;
  v_session uuid;
begin
  select * into v_table from public.restaurant_tables where id = p_table_id;
  if not found then raise exception 'Mesa no encontrada'; end if;
  if not public.is_member(v_table.restaurant_id) then raise exception 'No autorizado'; end if;

  select id into v_session from public.table_sessions
  where table_id = p_table_id and status = 'open'
  order by opened_at desc limit 1;

  if v_session is null then
    insert into public.table_sessions (restaurant_id, table_id)
    values (v_table.restaurant_id, p_table_id)
    returning id into v_session;
  end if;

  update public.restaurant_tables
  set status = 'occupied', occupied_since = coalesce(occupied_since, now())
  where id = p_table_id;

  perform public.log_security_event('table_opened', v_table.restaurant_id, auth.uid(),
    jsonb_build_object('table_id', p_table_id, 'session_id', v_session));
  return jsonb_build_object('session_id', v_session);
end;
$$;
grant execute on function public.open_table(uuid) to authenticated;

-- Cierra una mesa abierta por el personal cuando ya no tiene pedidos abiertos.
create or replace function public.close_table(p_table_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_table public.restaurant_tables;
begin
  select * into v_table from public.restaurant_tables where id = p_table_id;
  if not found then raise exception 'Mesa no encontrada'; end if;
  if not public.is_member(v_table.restaurant_id) then raise exception 'No autorizado'; end if;
  if exists (
    select 1 from public.orders o
    where o.table_id = p_table_id and o.status not in ('completed','cancelled')
  ) then
    raise exception 'La mesa tiene pedidos abiertos. Cóbralos o cancélalos primero.';
  end if;

  update public.table_sessions
  set status = 'closed', closed_at = coalesce(closed_at, now())
  where table_id = p_table_id and status = 'open';
  update public.restaurant_tables
  set status = 'available', current_order_id = null, occupied_since = null
  where id = p_table_id;

  perform public.log_security_event('table_closed', v_table.restaurant_id, auth.uid(),
    jsonb_build_object('table_id', p_table_id));
  return jsonb_build_object('table_id', p_table_id, 'status', 'available');
end;
$$;
grant execute on function public.close_table(uuid) to authenticated;

-- 3) Llamados: bloqueo y límite más estricto, con IP real.
create or replace function public.call_waiter(p_slug text, p_table_token uuid, p_reason text default 'Asistencia')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_restaurant public.restaurants;
  v_table public.restaurant_tables;
  v_existing uuid;
  v_id uuid;
  v_payment_status text;
  v_ip text := public.request_client_ip();
begin
  if public.qr_is_blocked(p_table_token, v_ip) then
    raise exception 'Esta mesa está bloqueada temporalmente. Pide ayuda al mesero.';
  end if;
  if not public.check_rate_limit('call_waiter:' || p_table_token::text || ':' || v_ip, 4, 300) then
    raise exception 'Demasiadas solicitudes. Intenta más tarde.';
  end if;

  select * into v_restaurant from public.restaurants where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  select * into v_table from public.restaurant_tables
  where qr_token = p_table_token and restaurant_id = v_restaurant.id and active;
  if not found then raise exception 'Mesa no válida'; end if;

  select o.payment_status into v_payment_status
  from public.orders o
  where o.table_id = v_table.id
    and o.status not in ('completed','cancelled')
  order by o.created_at desc, o.id desc
  limit 1;

  if found and v_payment_status = 'paid' then
    raise exception 'El pago ya fue confirmado. No se pueden enviar llamados ni pedir la cuenta.';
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

notify pgrst, 'reload schema';
