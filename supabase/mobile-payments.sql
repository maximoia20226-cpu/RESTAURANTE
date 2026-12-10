-- Pago Móvil: datos públicos del comercio, comprobantes privados y revisión administrativa.
alter table public.payments
  add column if not exists proof_path text,
  add column if not exists transfer_reference text;

-- Serializa cobros de caja con aprobaciones de Pago Móvil para evitar sobrepagos concurrentes.
create or replace function public.add_payment(
  p_order_id uuid,
  p_amount numeric,
  p_method text default 'cash',
  p_split_label text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_paid numeric(12,2);
  v_remaining numeric(12,2);
  v_status text;
begin
  if not public.check_rate_limit('add_payment:' || coalesce(auth.uid()::text, 'anon'), 60, 60) then
    raise exception 'Demasiadas solicitudes. Intenta más tarde.';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if not public.has_role(v_order.restaurant_id, array['owner','admin','cashier']) then raise exception 'No autorizado'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> p_amount then raise exception 'Monto inválido'; end if;
  if p_method is null or p_method not in ('cash','card','transfer','qr','online') then raise exception 'Método de pago inválido'; end if;
  if v_order.payment_status = 'paid' then raise exception 'El pedido ya está pagado'; end if;
  if v_order.status = 'cancelled' then raise exception 'El pedido está cancelado'; end if;

  select coalesce(sum(amount), 0) into v_paid
  from public.payments where order_id = p_order_id and status = 'completed';

  v_remaining := round(v_order.total - v_paid, 2);
  if p_amount > v_remaining + 0.009 then raise exception 'El monto supera el saldo pendiente'; end if;

  insert into public.payments (restaurant_id, order_id, amount, method, status, split_label, created_by)
  values (v_order.restaurant_id, p_order_id, round(p_amount, 2), p_method, 'completed', nullif(p_split_label, ''), auth.uid());

  select coalesce(sum(amount), 0) into v_paid
  from public.payments where order_id = p_order_id and status = 'completed';

  v_remaining := greatest(round(v_order.total - v_paid, 2), 0);
  v_status := case when v_paid >= v_order.total then 'paid' when v_paid > 0 then 'partial' else 'unpaid' end;

  perform public.log_security_event('payment_added', v_order.restaurant_id, auth.uid(),
    jsonb_build_object('order_id', p_order_id, 'amount', round(p_amount, 2), 'method', p_method, 'status', v_status));

  return jsonb_build_object('paid', v_paid, 'remaining', v_remaining, 'status', v_status, 'total', v_order.total);
end;
$$;

create unique index if not exists payments_mobile_proof_pending_per_order_idx
  on public.payments(order_id)
  where provider = 'mobile_payment' and status = 'pending';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-proofs', 'payment-proofs', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

create or replace function public.can_upload_mobile_proof(p_name text)
returns boolean
language sql security definer set search_path = public
as $$
  select coalesce((
    select p_name ~ (
      '^' || r.id::text || '/' || o.id::text || '/' || o.public_token::text ||
      '/[0-9a-f-]{36}\.(png|jpg|jpeg|webp)$'
    )
      and o.payment_status <> 'paid'
      and o.status not in ('cancelled', 'completed')
      and r.settings #>> '{mobilePayment,enabled}' = 'true'
      and not exists (
        select 1 from public.payments p
        where p.order_id = o.id and p.provider = 'mobile_payment' and p.status = 'pending'
      )
    from public.orders o
    join public.restaurants r on r.id = o.restaurant_id
    where o.id::text = (storage.foldername(p_name))[2]
      and r.id::text = (storage.foldername(p_name))[1]
      and o.public_token::text = (storage.foldername(p_name))[3]
  ), false);
$$;

create or replace function public.can_cleanup_mobile_proof(p_name text)
returns boolean
language sql security definer set search_path = public
as $$
  select coalesce((
    select not exists (select 1 from public.payments p where p.proof_path = p_name)
    from public.orders o
    where o.id::text = (storage.foldername(p_name))[2]
      and o.restaurant_id::text = (storage.foldername(p_name))[1]
      and o.public_token::text = (storage.foldername(p_name))[3]
  ), false);
$$;

drop policy if exists "payment_proof_upload_by_order_token" on storage.objects;
create policy "payment_proof_upload_by_order_token" on storage.objects
for insert to anon, authenticated with check (
  bucket_id = 'payment-proofs'
  and public.can_upload_mobile_proof(name)
);

drop policy if exists "payment_proof_admin_read" on storage.objects;
create policy "payment_proof_admin_read" on storage.objects
for select to authenticated using (
  bucket_id = 'payment-proofs'
  and exists (
    select 1
    from public.orders o
    where o.id::text = (storage.foldername(name))[2]
      and o.restaurant_id::text = (storage.foldername(name))[1]
      and public.has_role(o.restaurant_id, array['owner','admin'])
  )
);

drop policy if exists "payment_proof_cleanup_by_order_token" on storage.objects;
create policy "payment_proof_cleanup_by_order_token" on storage.objects
for delete to anon, authenticated using (
  bucket_id = 'payment-proofs'
  and public.can_cleanup_mobile_proof(name)
);

create or replace function public.get_mobile_payment_config(p_slug text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_settings jsonb;
  v_payment jsonb;
  v_enabled boolean;
begin
  select settings into v_settings
  from public.restaurants
  where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  v_payment := coalesce(v_settings->'mobilePayment', '{}'::jsonb);
  v_enabled := coalesce(v_payment->>'enabled', 'false') = 'true';
  return jsonb_build_object(
    'enabled', v_enabled,
    'bank', case when v_enabled then coalesce(v_payment->>'bank', '') else '' end,
    'phone', case when v_enabled then coalesce(v_payment->>'phone', '') else '' end,
    'id_number', case when v_enabled then coalesce(v_payment->>'idNumber', '') else '' end,
    'account_holder', case when v_enabled then coalesce(v_payment->>'accountHolder', '') else '' end
  );
end;
$$;

create or replace function public.get_mobile_payment_status(p_order_id uuid, p_public_token uuid)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_status text;
begin
  if not exists (
    select 1 from public.orders
    where id = p_order_id and public_token = p_public_token
  ) then raise exception 'Pedido no encontrado'; end if;

  select status into v_status
  from public.payments
  where order_id = p_order_id and provider = 'mobile_payment'
  order by created_at desc
  limit 1;
  return v_status;
end;
$$;

create or replace function public.submit_mobile_payment_proof(
  p_order_id uuid,
  p_public_token uuid,
  p_proof_path text,
  p_transfer_reference text default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_paid numeric(12,2);
  v_remaining numeric(12,2);
  v_file_metadata jsonb;
  v_file_size bigint;
  v_file_type text;
  v_payment_id uuid;
begin
  select * into v_order
  from public.orders
  where id = p_order_id and public_token = p_public_token;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if v_order.payment_status = 'paid' or v_order.status in ('cancelled', 'completed') then
    raise exception 'Este pedido ya no admite pagos';
  end if;
  if not exists (
    select 1 from public.restaurants r
    where r.id = v_order.restaurant_id and r.settings #>> '{mobilePayment,enabled}' = 'true'
  ) then raise exception 'Pago Móvil no está habilitado para este local'; end if;
  if p_proof_path is null or p_proof_path !~ (
    '^' || v_order.restaurant_id::text || '/' || p_order_id::text || '/' ||
    p_public_token::text || '/[0-9a-f-]{36}\.(png|jpg|jpeg|webp)$'
  ) then
    raise exception 'El comprobante no es válido';
  end if;

  select metadata into v_file_metadata
  from storage.objects
  where bucket_id = 'payment-proofs' and name = p_proof_path;
  if not found then raise exception 'No se encontró el comprobante cargado'; end if;

  v_file_type := lower(coalesce(v_file_metadata->>'mimetype', ''));
  v_file_size := nullif(v_file_metadata->>'size', '')::bigint;
  if v_file_type not in ('image/jpeg', 'image/png', 'image/webp')
     or v_file_size is null or v_file_size < 1 or v_file_size > 5242880 then
    raise exception 'El comprobante debe ser una imagen de hasta 5 MB';
  end if;

  if not public.check_rate_limit('mobile-proof:' || p_order_id::text, 5, 3600) then
    raise exception 'Ya se enviaron demasiados comprobantes para este pedido';
  end if;
  if p_transfer_reference is not null and length(trim(p_transfer_reference)) > 80 then
    raise exception 'La referencia no puede superar 80 caracteres';
  end if;
  if exists (
    select 1 from public.payments
    where order_id = p_order_id and provider = 'mobile_payment' and status = 'pending'
  ) then raise exception 'Ya hay un comprobante pendiente de revisión'; end if;

  select coalesce(sum(amount), 0) into v_paid
  from public.payments where order_id = p_order_id and status = 'completed';
  v_remaining := round(v_order.total - v_paid, 2);
  if v_remaining <= 0 then raise exception 'Este pedido ya está pagado'; end if;

  insert into public.payments (
    restaurant_id, order_id, amount, method, status, provider,
    split_label, proof_path, transfer_reference
  ) values (
    v_order.restaurant_id, p_order_id, v_remaining, 'transfer', 'pending', 'mobile_payment',
    'Pago Móvil', p_proof_path, nullif(trim(p_transfer_reference), '')
  ) returning id into v_payment_id;

  return v_payment_id;
end;
$$;

create or replace function public.review_mobile_payment(
  p_payment_id uuid,
  p_approved boolean
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_payment public.payments%rowtype;
  v_order public.orders%rowtype;
  v_paid numeric(12,2);
  v_status text;
begin
  if p_approved is null then raise exception 'La decisión de revisión no es válida'; end if;

  select * into v_payment
  from public.payments
  where id = p_payment_id
  for update;
  if not found then raise exception 'Pago no encontrado'; end if;
  if not public.has_role(v_payment.restaurant_id, array['owner','admin']) then
    raise exception 'Solo el administrador puede verificar pagos';
  end if;
  if v_payment.provider <> 'mobile_payment' or v_payment.status <> 'pending' then
    raise exception 'Este comprobante ya fue revisado';
  end if;

  select * into v_order
  from public.orders
  where id = v_payment.order_id
  for update;
  if not found or v_order.status = 'cancelled' then
    raise exception 'El pedido ya no admite pagos';
  end if;

  if not p_approved then
    update public.payments set status = 'failed' where id = p_payment_id;
    perform public.log_security_event(
      'mobile_payment_rejected', v_payment.restaurant_id, auth.uid(),
      jsonb_build_object('order_id', v_payment.order_id, 'payment_id', p_payment_id)
    );
    return jsonb_build_object('status', 'failed');
  end if;

  select coalesce(sum(amount), 0) into v_paid
  from public.payments
  where order_id = v_payment.order_id and status = 'completed';
  if v_payment.amount > round(v_order.total - v_paid, 2) + 0.009 then
    raise exception 'El monto supera el saldo pendiente del pedido';
  end if;

  update public.payments set status = 'completed' where id = p_payment_id;
  v_paid := v_paid + v_payment.amount;
  v_status := case
    when v_paid >= v_order.total then 'paid'
    when v_paid > 0 then 'partial'
    else 'unpaid'
  end;
  update public.orders
  set payment_status = v_status,
      payment_method = case when v_paid > 0 then coalesce(payment_method, 'transfer') else payment_method end,
      paid_at = case when v_status = 'paid' then coalesce(paid_at, now()) else paid_at end,
      status = case when v_status = 'paid' and status not in ('completed', 'cancelled') then 'completed' else status end,
      kitchen_status = case when v_status = 'paid' then 'served' else kitchen_status end
  where id = v_order.id;

  perform public.log_security_event(
    'mobile_payment_approved', v_payment.restaurant_id, auth.uid(),
    jsonb_build_object('order_id', v_payment.order_id, 'payment_id', p_payment_id, 'amount', v_payment.amount)
  );
  return jsonb_build_object('status', v_status, 'paid', v_paid);
end;
$$;

revoke all on function public.get_mobile_payment_config(text) from public;
revoke all on function public.get_mobile_payment_status(uuid, uuid) from public;
revoke all on function public.submit_mobile_payment_proof(uuid, uuid, text, text) from public;
revoke all on function public.review_mobile_payment(uuid, boolean) from public;
revoke all on function public.can_upload_mobile_proof(text) from public;
revoke all on function public.can_cleanup_mobile_proof(text) from public;
grant execute on function public.get_mobile_payment_config(text) to anon, authenticated;
grant execute on function public.get_mobile_payment_status(uuid, uuid) to anon, authenticated;
grant execute on function public.submit_mobile_payment_proof(uuid, uuid, text, text) to anon, authenticated;
grant execute on function public.review_mobile_payment(uuid, boolean) to authenticated;
grant execute on function public.can_upload_mobile_proof(text) to anon, authenticated;
grant execute on function public.can_cleanup_mobile_proof(text) to anon, authenticated;
