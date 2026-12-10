-- ============================================================
-- Restaurant Pro V2 - Esquema PostgreSQL para Supabase
-- Ejecutar en: Supabase Dashboard > SQL Editor
-- ============================================================

create extension if not exists pgcrypto;
create extension if not exists pg_net with schema extensions;

-- ============================================================
-- 1. NEGOCIO / MULTI-LOCAL
-- ============================================================
create table if not exists public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  address text,
  phone text,
  email text,
  currency text not null default 'USD',
  tax_rate numeric(5,2) not null default 12.00 check (tax_rate >= 0),
  service_charge numeric(5,2) not null default 0 check (service_charge >= 0),
  logo_url text,
  cover_url text,
  plan text not null default 'pro' check (plan in ('free','pro','business')),
  commission_rate numeric(5,2) not null default 0 check (commission_rate >= 0),
  active boolean not null default true,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  phone text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'waiter' check (role in ('owner','admin','waiter','cashier','kitchen')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, user_id)
);

create table if not exists public.plans (
  id text primary key,
  name text not null,
  price_monthly numeric(12,2) not null default 0,
  commission_rate numeric(5,2) not null default 0,
  features jsonb not null default '[]'::jsonb,
  active boolean not null default true
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null unique references public.restaurants(id) on delete cascade,
  plan_id text not null references public.plans(id),
  status text not null default 'active' check (status in ('trialing','active','past_due','cancelled')),
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================
-- 2. SALÓN / MESAS
-- ============================================================
create table if not exists public.restaurant_tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  number integer not null,
  name text not null,
  seats integer not null default 4 check (seats > 0),
  status text not null default 'available' check (status in ('available','occupied','reserved','cleaning')),
  qr_token uuid not null default gen_random_uuid() unique,
  current_order_id uuid,
  occupied_since timestamptz,
  position_x integer default 0,
  position_y integer default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, number)
);

create table if not exists public.table_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid not null references public.restaurant_tables(id) on delete cascade,
  status text not null default 'open' check (status in ('open','closed')),
  guest_count integer not null default 1,
  customer_name text,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.profiles(id)
);

-- ============================================================
-- 3. CARTA
-- ============================================================
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  icon text,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, name)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  name text not null,
  description text,
  price numeric(12,2) not null default 0 check (price >= 0),
  cost numeric(12,2) not null default 0 check (cost >= 0),
  image_url text,
  model_url text,
  video_url text,
  ingredients jsonb not null default '[]'::jsonb,
  allergens text[] not null default '{}',
  is_available boolean not null default true,
  is_featured boolean not null default false,
  prep_time integer not null default 15 check (prep_time >= 0),
  tags text[] not null default '{}',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================
-- 4. PEDIDOS / PAGOS
-- ============================================================
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number bigserial unique,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid references public.restaurant_tables(id) on delete set null,
  session_id uuid references public.table_sessions(id) on delete set null,
  customer_name text,
  customer_phone text,
  status text not null default 'pending' check (status in ('pending','confirmed','preparing','ready','served','completed','cancelled')),
  kitchen_status text not null default 'pending' check (kitchen_status in ('pending','preparing','ready','served')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','partial','paid','refunded')),
  subtotal numeric(12,2) not null default 0,
  tax numeric(12,2) not null default 0,
  service_charge numeric(12,2) not null default 0,
  tip numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  payment_method text,
  source text not null default 'pos' check (source in ('qr','pos','waiter')),
  public_token uuid not null default gen_random_uuid(),
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ready_at timestamptz,
  paid_at timestamptz
);

alter table public.restaurant_tables
  drop constraint if exists restaurant_tables_current_order_fk;
alter table public.restaurant_tables
  add constraint restaurant_tables_current_order_fk
  foreign key (current_order_id) references public.orders(id) on delete set null;

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  unit_price numeric(12,2) not null default 0,
  quantity integer not null default 1 check (quantity > 0),
  notes text,
  status text not null default 'pending' check (status in ('pending','preparing','ready','served','cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  method text not null default 'cash' check (method in ('cash','card','transfer','qr','online')),
  status text not null default 'completed' check (status in ('pending','completed','failed','refunded')),
  provider text,
  provider_ref text unique,
  split_label text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- ============================================================
-- 5. LLAMADOS / RESEÑAS
-- ============================================================
create table if not exists public.waiter_calls (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid references public.restaurant_tables(id) on delete set null,
  order_id uuid references public.orders(id) on delete set null,
  reason text not null default 'Asistencia',
  status text not null default 'pending' check (status in ('pending','attending','resolved')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id)
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  role text not null check (role in ('waiter','kitchen')),
  endpoint text not null,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, restaurant_id, endpoint)
);

create table if not exists public.push_notification_events (
  event_key text primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  event_type text not null check (event_type in ('order','call','bill')),
  record_id uuid not null,
  created_at timestamptz not null default now()
);

create table if not exists public.push_notification_deliveries (
  event_key text primary key references public.push_notification_events(event_key) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_restaurant_role
  on public.push_subscriptions(restaurant_id, role);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_id uuid unique references public.orders(id) on delete set null,
  table_id uuid references public.restaurant_tables(id) on delete set null,
  rating integer not null check (rating between 1 and 5),
  comment text,
  customer_name text,
  created_at timestamptz not null default now()
);

-- ============================================================
-- 6. INVENTARIO / COMPRAS
-- ============================================================
create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  stock numeric(12,3) not null default 0,
  min_stock numeric(12,3) not null default 0,
  unit text not null default 'unidad',
  cost numeric(12,2) not null default 0,
  status text generated always as (
    case when stock <= 0 then 'out' when stock <= min_stock then 'low' else 'normal' end
  ) stored,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (restaurant_id, name)
);

create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  delta numeric(12,3) not null,
  reason text not null default 'Ajuste manual',
  order_id uuid references public.orders(id) on delete set null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  supplier text not null,
  total numeric(12,2) not null default 0 check (total >= 0),
  date date not null default current_date,
  status text not null default 'pending' check (status in ('pending','received','cancelled')),
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- ============================================================
-- 7. ÍNDICES
-- ============================================================
create index if not exists idx_memberships_user on public.memberships(user_id) where active;
create index if not exists idx_tables_restaurant on public.restaurant_tables(restaurant_id, number);
create index if not exists idx_products_restaurant on public.products(restaurant_id, category_id);
create index if not exists idx_orders_restaurant_created on public.orders(restaurant_id, created_at desc);
create index if not exists idx_orders_status on public.orders(restaurant_id, status);
create index if not exists idx_orders_table on public.orders(table_id, status);
create index if not exists idx_order_items_order on public.order_items(order_id);
create index if not exists idx_payments_order on public.payments(order_id);
create index if not exists idx_calls_restaurant on public.waiter_calls(restaurant_id, status, created_at desc);
create index if not exists idx_reviews_restaurant on public.reviews(restaurant_id, created_at desc);
create index if not exists idx_inventory_restaurant on public.inventory_items(restaurant_id);
create index if not exists idx_purchases_restaurant on public.purchases(restaurant_id, date desc);

-- ============================================================
-- 8. TRIGGERS GENÉRICOS
-- ============================================================
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_restaurants_updated on public.restaurants;
create trigger trg_restaurants_updated before update on public.restaurants
for each row execute function public.set_updated_at();

drop trigger if exists trg_tables_updated on public.restaurant_tables;
create trigger trg_tables_updated before update on public.restaurant_tables
for each row execute function public.set_updated_at();

drop trigger if exists trg_products_updated on public.products;
create trigger trg_products_updated before update on public.products
for each row execute function public.set_updated_at();

drop trigger if exists trg_orders_updated on public.orders;
create trigger trg_orders_updated before update on public.orders
for each row execute function public.set_updated_at();

drop trigger if exists trg_profiles_updated on public.profiles;
create trigger trg_profiles_updated before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists trg_subscriptions_updated on public.subscriptions;
create trigger trg_subscriptions_updated before update on public.subscriptions
for each row execute function public.set_updated_at();

-- Crea el perfil automáticamente al registrar un usuario en Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.email
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ============================================================
-- 9. FUNCIONES DE AUTORIZACIÓN
-- ============================================================
create or replace function public.is_member(p_restaurant_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.restaurant_id = p_restaurant_id
      and m.user_id = auth.uid()
      and m.active = true
  );
$$;

create or replace function public.has_role(p_restaurant_id uuid, p_roles text[])
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.restaurant_id = p_restaurant_id
      and m.user_id = auth.uid()
      and m.active = true
      and m.role = any(p_roles)
  );
$$;

-- Un local es público si existe y está activo (sin depender de RLS).
create or replace function public.is_public_restaurant(p_restaurant_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.restaurants r
    where r.id = p_restaurant_id and r.active
  );
$$;

-- ============================================================
-- 10. LÓGICA DE PEDIDOS
-- ============================================================
create or replace function public.create_order_internal(
  p_restaurant_id uuid,
  p_table_id uuid,
  p_items jsonb,
  p_customer_name text default null,
  p_notes text default null,
  p_source text default 'pos',
  p_created_by uuid default null
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_restaurant public.restaurants%rowtype;
  v_order_id uuid;
  v_order_number bigint;
  v_public_token uuid;
  v_session_id uuid;
  v_item jsonb;
  v_product_id uuid;
  v_product_name text;
  v_unit_price numeric(12,2);
  v_quantity integer;
  v_subtotal numeric(12,2) := 0;
  v_tax numeric(12,2);
  v_service numeric(12,2);
  v_total numeric(12,2);
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido no tiene productos';
  end if;

  select * into v_restaurant from public.restaurants where id = p_restaurant_id and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  if p_table_id is not null then
    if not exists (select 1 from public.restaurant_tables where id = p_table_id and restaurant_id = p_restaurant_id and active) then
      raise exception 'Mesa no válida';
    end if;

    select id into v_session_id
    from public.table_sessions
    where table_id = p_table_id and status = 'open'
    order by opened_at desc limit 1;

    if v_session_id is null then
      insert into public.table_sessions (restaurant_id, table_id, customer_name)
      values (p_restaurant_id, p_table_id, p_customer_name)
      returning id into v_session_id;
    end if;
  end if;

  insert into public.orders (
    restaurant_id, table_id, session_id, customer_name, status, kitchen_status,
    payment_status, subtotal, tax, service_charge, total, source, notes, created_by
  ) values (
    p_restaurant_id, p_table_id, v_session_id, p_customer_name, 'pending', 'pending',
    'unpaid', 0, 0, 0, 0, p_source, p_notes, p_created_by
  )
  returning id, order_number, public_token into v_order_id, v_order_number, v_public_token;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_product_id := nullif(v_item->>'product_id', '')::uuid;
    v_quantity := greatest(coalesce((v_item->>'quantity')::integer, 1), 1);

    select id, name, price into v_product_id, v_product_name, v_unit_price
    from public.products
    where id = v_product_id and restaurant_id = p_restaurant_id and is_available;

    if not found then
      raise exception 'Producto no disponible o inexistente';
    end if;

    insert into public.order_items (order_id, product_id, product_name, unit_price, quantity, notes)
    values (v_order_id, v_product_id, v_product_name, v_unit_price, v_quantity, nullif(v_item->>'notes', ''));

    v_subtotal := v_subtotal + (v_unit_price * v_quantity);
  end loop;

  v_tax := round(v_subtotal * v_restaurant.tax_rate / 100.0, 2);
  v_service := round(v_subtotal * v_restaurant.service_charge / 100.0, 2);
  v_total := v_subtotal + v_tax + v_service;

  update public.orders
  set subtotal = v_subtotal, tax = v_tax, service_charge = v_service, total = v_total
  where id = v_order_id;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'public_token', v_public_token,
    'subtotal', v_subtotal,
    'tax', v_tax,
    'service_charge', v_service,
    'total', v_total,
    'status', 'pending'
  );
end;
$$;

revoke all on function public.create_order_internal(uuid, uuid, jsonb, text, text, text, uuid) from public;

-- Pedido desde la carta QR (anónimo, valida token de mesa)
create or replace function public.place_qr_order(
  p_slug text,
  p_table_token uuid,
  p_customer_name text,
  p_items jsonb,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_restaurant public.restaurants%rowtype;
  v_table public.restaurant_tables%rowtype;
begin
  select * into v_restaurant from public.restaurants where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  select * into v_table from public.restaurant_tables
  where qr_token = p_table_token and restaurant_id = v_restaurant.id and active;
  if not found then raise exception 'Código QR inválido o mesa inactiva'; end if;

  return public.create_order_internal(
    v_restaurant.id, v_table.id, p_items,
    coalesce(nullif(p_customer_name, ''), 'Cliente ' || v_table.name),
    p_notes, 'qr', null
  );
end;
$$;

-- Pedido creado por personal (POS / mesero)
create or replace function public.create_staff_order(
  p_restaurant_id uuid,
  p_table_id uuid,
  p_items jsonb,
  p_customer_name text default null,
  p_notes text default null,
  p_source text default 'pos'
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
begin
  if not public.is_member(p_restaurant_id) then
    raise exception 'No autorizado';
  end if;
  return public.create_order_internal(
    p_restaurant_id, p_table_id, p_items, p_customer_name, p_notes,
    case when p_source in ('pos','waiter','qr') then p_source else 'pos' end,
    auth.uid()
  );
end;
$$;

-- Registrar un pago (permite pagos divididos)
create or replace function public.add_payment(
  p_order_id uuid,
  p_amount numeric,
  p_method text default 'cash',
  p_split_label text default null
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_paid numeric(12,2);
  v_remaining numeric(12,2);
  v_status text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if not public.has_role(v_order.restaurant_id, array['owner','admin','cashier']) then raise exception 'No autorizado'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Monto inválido'; end if;
  if v_order.payment_status = 'paid' then raise exception 'El pedido ya está pagado'; end if;
  if v_order.status = 'cancelled' then raise exception 'El pedido está cancelado'; end if;

  insert into public.payments (restaurant_id, order_id, amount, method, status, split_label, created_by)
  values (v_order.restaurant_id, p_order_id, p_amount, p_method, 'completed', p_split_label, auth.uid());

  select coalesce(sum(amount), 0) into v_paid
  from public.payments where order_id = p_order_id and status = 'completed';

  v_remaining := greatest(v_order.total - v_paid, 0);
  v_status := case when v_paid >= v_order.total then 'paid' when v_paid > 0 then 'partial' else 'unpaid' end;

  return jsonb_build_object(
    'paid', v_paid, 'remaining', v_remaining, 'status', v_status, 'total', v_order.total
  );
end;
$$;

-- ============================================================
-- 11. TRIGGERS DE PEDIDOS / PAGOS / MESAS
-- ============================================================
create or replace function public.on_order_created()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.table_id is not null then
    update public.restaurant_tables
    set status = 'occupied',
        current_order_id = new.id,
        occupied_since = coalesce(occupied_since, now())
    where id = new.table_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_order_created on public.orders;
create trigger trg_order_created after insert on public.orders
for each row execute function public.on_order_created();

create or replace function public.on_order_status_changed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_next uuid;
begin
  if new.status in ('completed','cancelled') and old.status is distinct from new.status and new.table_id is not null then
    select id into v_next
    from public.orders
    where table_id = new.table_id
      and id <> new.id
      and status not in ('completed','cancelled')
    order by created_at desc limit 1;

    if v_next is not null then
      update public.restaurant_tables
      set status = 'occupied', current_order_id = v_next
      where id = new.table_id;
    else
      update public.restaurant_tables
      set status = 'available', current_order_id = null, occupied_since = null
      where id = new.table_id and current_order_id = new.id;

      update public.table_sessions
      set status = 'closed', closed_at = now()
      where table_id = new.table_id and status = 'open';
    end if;
  end if;

  if new.kitchen_status = 'ready' and old.kitchen_status is distinct from 'ready' then
    new.ready_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_order_status_changed on public.orders;
create trigger trg_order_status_changed before update on public.orders
for each row execute function public.on_order_status_changed();

create or replace function public.on_payment_created()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_paid numeric(12,2);
begin
  if new.status <> 'completed' then return new; end if;

  select * into v_order from public.orders where id = new.order_id;
  if not found then return new; end if;

  select coalesce(sum(amount), 0) into v_paid
  from public.payments where order_id = new.order_id and status = 'completed';

  if v_paid >= v_order.total then
    update public.orders
    set payment_status = 'paid',
        payment_method = coalesce(payment_method, new.method),
        paid_at = coalesce(paid_at, now()),
        status = case when status not in ('completed','cancelled') then 'completed' else status end,
        kitchen_status = case when kitchen_status <> 'served' then 'served' else kitchen_status end
    where id = new.order_id;
  elsif v_paid > 0 then
    update public.orders set payment_status = 'partial' where id = new.order_id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_payment_created on public.payments;
create trigger trg_payment_created after insert on public.payments
for each row execute function public.on_payment_created();

-- ============================================================
-- 12. FUNCIONES PÚBLICAS (QR / CLIENTE)
-- ============================================================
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

create or replace function public.get_public_menu(p_slug text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_restaurant public.restaurants%rowtype;
  v_categories jsonb;
  v_products jsonb;
  v_featured jsonb;
begin
  select * into v_restaurant from public.restaurants where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  select coalesce(jsonb_agg(to_jsonb(c) order by c.sort_order, c.name), '[]'::jsonb)
  into v_categories
  from public.categories c
  where c.restaurant_id = v_restaurant.id and c.active;

  select coalesce(jsonb_agg(to_jsonb(p) - 'cost' order by p.sort_order, p.name), '[]'::jsonb)
  into v_products
  from public.products p
  where p.restaurant_id = v_restaurant.id and p.is_available;

  select coalesce(jsonb_agg(to_jsonb(p) - 'cost' order by p.sort_order), '[]'::jsonb)
  into v_featured
  from public.products p
  where p.restaurant_id = v_restaurant.id and p.is_available and p.is_featured;

  return jsonb_build_object(
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id, 'name', v_restaurant.name, 'slug', v_restaurant.slug,
      'currency', v_restaurant.currency, 'logo_url', v_restaurant.logo_url,
      'tax_rate', v_restaurant.tax_rate, 'service_charge', v_restaurant.service_charge,
      'address', v_restaurant.address, 'phone', v_restaurant.phone
    ),
    'categories', v_categories,
    'products', v_products,
    'featured', v_featured
  );
end;
$$;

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
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_restaurant public.restaurants%rowtype;
  v_table public.restaurant_tables%rowtype;
  v_existing uuid;
  v_id uuid;
begin
  select * into v_restaurant from public.restaurants where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  select * into v_table from public.restaurant_tables
  where qr_token = p_table_token and restaurant_id = v_restaurant.id and active;
  if not found then raise exception 'Mesa no válida'; end if;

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
  values (v_restaurant.id, v_table.id, coalesce(nullif(p_reason, ''), 'Asistencia'))
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.request_bill(p_slug text, p_table_token uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
begin
  return public.call_waiter(p_slug, p_table_token, 'Cuenta');
end;
$$;

create or replace function public.submit_review(
  p_slug text,
  p_order_id uuid,
  p_public_token uuid,
  p_rating integer,
  p_comment text default null,
  p_customer_name text default null
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_restaurant public.restaurants%rowtype;
  v_id uuid;
begin
  if p_rating < 1 or p_rating > 5 then raise exception 'Calificación inválida'; end if;

  select * into v_restaurant from public.restaurants where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  select * into v_order from public.orders
  where id = p_order_id and public_token = p_public_token and restaurant_id = v_restaurant.id;
  if not found then raise exception 'Pedido no encontrado'; end if;

  insert into public.reviews (restaurant_id, order_id, table_id, rating, comment, customer_name)
  values (v_restaurant.id, v_order.id, v_order.table_id, p_rating, p_comment, coalesce(p_customer_name, v_order.customer_name))
  on conflict (order_id) do update
  set rating = excluded.rating, comment = excluded.comment, customer_name = excluded.customer_name
  returning id into v_id;

  return v_id;
end;
$$;

-- ============================================================
-- 13. FUNCIONES DE ADMINISTRACIÓN
-- ============================================================
create or replace function public.regenerate_table_token(p_table_id uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_table public.restaurant_tables%rowtype;
  v_token uuid;
begin
  select * into v_table from public.restaurant_tables where id = p_table_id;
  if not found then raise exception 'Mesa no encontrada'; end if;
  if not public.has_role(v_table.restaurant_id, array['owner','admin']) then raise exception 'No autorizado'; end if;

  update public.restaurant_tables set qr_token = gen_random_uuid()
  where id = p_table_id returning qr_token into v_token;

  return v_token;
end;
$$;

create or replace function public.create_restaurant(p_name text, p_slug text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_slug text;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;

  v_slug := lower(regexp_replace(coalesce(nullif(p_slug, ''), p_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  if length(v_slug) < 2 then raise exception 'Slug inválido'; end if;
  if exists (select 1 from public.restaurants where slug = v_slug) then
    v_slug := v_slug || '-' || substr(gen_random_uuid()::text, 1, 4);
  end if;

  insert into public.restaurants (name, slug, settings)
  values (p_name, v_slug, jsonb_build_object('tip_options', jsonb_build_array(0,10,15,20)))
  returning id into v_id;

  insert into public.memberships (restaurant_id, user_id, role)
  values (v_id, auth.uid(), 'owner');

  insert into public.subscriptions (restaurant_id, plan_id, status)
  values (v_id, 'pro', 'trialing');

  insert into public.categories (restaurant_id, name, sort_order)
  values (v_id, 'Entradas', 1), (v_id, 'Principales', 2), (v_id, 'Bebidas', 3), (v_id, 'Postres', 4);

  insert into public.restaurant_tables (restaurant_id, number, name, seats)
  select v_id, n, 'Mesa ' || n, 4 from generate_series(1, 6) n;

  return jsonb_build_object('id', v_id, 'slug', v_slug, 'name', p_name);
end;
$$;

-- ============================================================
-- 14. RLS
-- ============================================================
alter table public.restaurants enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.restaurant_tables enable row level security;
alter table public.table_sessions enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.waiter_calls enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_notification_events enable row level security;
alter table public.push_notification_deliveries enable row level security;
alter table public.reviews enable row level security;
alter table public.inventory_items enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.purchases enable row level security;

-- Limpieza de políticas (idempotente)
do $$
declare r record;
begin
  for r in select schemaname, tablename, policyname from pg_policies where schemaname='public'
    and tablename in ('restaurants','profiles','memberships','plans','subscriptions','restaurant_tables','table_sessions','categories','products','orders','order_items','payments','waiter_calls','reviews','inventory_items','inventory_movements','purchases')
  loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- Restaurantes
create policy "restaurants_select_member" on public.restaurants
for select using (public.is_member(id));
create policy "restaurants_update_admin" on public.restaurants
for update using (public.has_role(id, array['owner','admin']));

-- Perfiles
create policy "profiles_select_self_or_colleague" on public.profiles
for select using (
  id = auth.uid()
  or exists (
    select 1 from public.memberships mine
    join public.memberships theirs on theirs.restaurant_id = mine.restaurant_id
    where mine.user_id = auth.uid() and mine.active and theirs.user_id = profiles.id and theirs.active
  )
);
create policy "profiles_update_self" on public.profiles
for update using (id = auth.uid());
create policy "profiles_insert_self" on public.profiles
for insert to authenticated with check (id = auth.uid());

-- Membresías
create policy "memberships_select" on public.memberships
for select using (user_id = auth.uid() or public.has_role(restaurant_id, array['owner','admin']));
create policy "memberships_insert_admin" on public.memberships
for insert to authenticated with check (public.has_role(restaurant_id, array['owner','admin']));
create policy "memberships_update_admin" on public.memberships
for update using (public.has_role(restaurant_id, array['owner','admin']));
create policy "memberships_delete_admin" on public.memberships
for delete using (public.has_role(restaurant_id, array['owner']));

-- Planes
create policy "plans_select_all" on public.plans for select using (true);

-- Suscripciones
create policy "subscriptions_select_member" on public.subscriptions
for select using (public.is_member(restaurant_id));
create policy "subscriptions_update_admin" on public.subscriptions
for update using (public.has_role(restaurant_id, array['owner','admin']));

-- Mesas
create policy "tables_select_member" on public.restaurant_tables
for select using (public.is_member(restaurant_id));
create policy "tables_insert_admin" on public.restaurant_tables
for insert to authenticated with check (public.has_role(restaurant_id, array['owner','admin']));
create policy "tables_update_member" on public.restaurant_tables
for update using (public.is_member(restaurant_id));
create policy "tables_delete_admin" on public.restaurant_tables
for delete using (public.has_role(restaurant_id, array['owner','admin']));

-- Sesiones
create policy "sessions_select_member" on public.table_sessions
for select using (public.is_member(restaurant_id));
create policy "sessions_insert_member" on public.table_sessions
for insert to authenticated with check (public.is_member(restaurant_id));
create policy "sessions_update_member" on public.table_sessions
for update using (public.is_member(restaurant_id));

-- Categorías
create policy "categories_select_public" on public.categories
for select using (public.is_public_restaurant(restaurant_id));
create policy "categories_write_admin" on public.categories
for all to authenticated using (public.has_role(restaurant_id, array['owner','admin']))
with check (public.has_role(restaurant_id, array['owner','admin']));

-- Productos
create policy "products_select_public" on public.products
for select using (
  is_available and public.is_public_restaurant(restaurant_id)
);
create policy "products_select_member" on public.products
for select using (public.is_member(restaurant_id));
create policy "products_write_admin" on public.products
for all to authenticated using (public.has_role(restaurant_id, array['owner','admin']))
with check (public.has_role(restaurant_id, array['owner','admin']));

-- Pedidos
create policy "orders_select_member" on public.orders
for select using (public.is_member(restaurant_id));
create policy "orders_insert_member" on public.orders
for insert to authenticated with check (public.is_member(restaurant_id));
create policy "orders_update_member" on public.orders
for update using (public.is_member(restaurant_id));
create policy "orders_delete_admin" on public.orders
for delete using (public.has_role(restaurant_id, array['owner','admin']));

-- Items
create policy "order_items_select_member" on public.order_items
for select using (exists (select 1 from public.orders o where o.id = order_items.order_id and public.is_member(o.restaurant_id)));
create policy "order_items_insert_member" on public.order_items
for insert to authenticated with check (exists (select 1 from public.orders o where o.id = order_items.order_id and public.is_member(o.restaurant_id)));
create policy "order_items_update_member" on public.order_items
for update using (exists (select 1 from public.orders o where o.id = order_items.order_id and public.is_member(o.restaurant_id)));

-- Pagos
create policy "payments_select_member" on public.payments
for select using (public.is_member(restaurant_id));
create policy "payments_insert_cashier" on public.payments
for insert to authenticated with check (public.has_role(restaurant_id, array['owner','admin','cashier','waiter']));

-- Llamados
create policy "calls_select_member" on public.waiter_calls
for select using (public.is_member(restaurant_id));
create policy "calls_update_member" on public.waiter_calls
for update using (public.is_member(restaurant_id));

-- Suscripciones push: cada empleado administra solo sus propios dispositivos y rol.
drop policy if exists "push_subscriptions_select_self" on public.push_subscriptions;
create policy "push_subscriptions_select_self" on public.push_subscriptions
for select to authenticated using (user_id = auth.uid());
drop policy if exists "push_subscriptions_insert_self" on public.push_subscriptions;
create policy "push_subscriptions_insert_self" on public.push_subscriptions
for insert to authenticated with check (
  user_id = auth.uid()
  and role in ('waiter','kitchen')
  and public.has_role(restaurant_id, array[role])
);
drop policy if exists "push_subscriptions_update_self" on public.push_subscriptions;
create policy "push_subscriptions_update_self" on public.push_subscriptions
for update to authenticated using (user_id = auth.uid())
with check (
  user_id = auth.uid()
  and role in ('waiter','kitchen')
  and public.has_role(restaurant_id, array[role])
);
drop policy if exists "push_subscriptions_delete_self" on public.push_subscriptions;
create policy "push_subscriptions_delete_self" on public.push_subscriptions
for delete to authenticated using (user_id = auth.uid());

revoke all on public.push_notification_events, public.push_notification_deliveries from public, anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions, public.push_notification_events, public.push_notification_deliveries to service_role;

-- Reseñas
create policy "reviews_select_member" on public.reviews
for select using (public.is_member(restaurant_id));
create policy "reviews_delete_admin" on public.reviews
for delete using (public.has_role(restaurant_id, array['owner','admin']));

-- Inventario
create policy "inventory_select_member" on public.inventory_items
for select using (public.is_member(restaurant_id));
create policy "inventory_write_ops" on public.inventory_items
for all to authenticated using (public.has_role(restaurant_id, array['owner','admin','cashier','kitchen']))
with check (public.has_role(restaurant_id, array['owner','admin','cashier','kitchen']));

create policy "movements_select_member" on public.inventory_movements
for select using (public.is_member(restaurant_id));
create policy "movements_insert_ops" on public.inventory_movements
for insert to authenticated with check (public.has_role(restaurant_id, array['owner','admin','cashier','kitchen']));

-- Compras
create policy "purchases_select_member" on public.purchases
for select using (public.is_member(restaurant_id));
create policy "purchases_write_ops" on public.purchases
for all to authenticated using (public.has_role(restaurant_id, array['owner','admin','cashier']))
with check (public.has_role(restaurant_id, array['owner','admin','cashier']));

-- ============================================================
-- 15. PERMISOS DE FUNCIONES
-- ============================================================
grant execute on function public.is_member(uuid) to authenticated, anon;
grant execute on function public.has_role(uuid, text[]) to authenticated, anon;
grant execute on function public.is_public_restaurant(uuid) to authenticated, anon;
grant execute on function public.place_qr_order(text, uuid, text, jsonb, text) to anon, authenticated;
grant execute on function public.create_staff_order(uuid, uuid, jsonb, text, text, text) to authenticated;
grant execute on function public.add_payment(uuid, numeric, text, text) to authenticated;
grant execute on function public.resolve_table(text, uuid) to anon, authenticated;
grant execute on function public.get_public_menu(text) to anon, authenticated;
grant execute on function public.get_order_tracking(uuid, uuid) to anon, authenticated;
grant execute on function public.call_waiter(text, uuid, text) to anon, authenticated;
grant execute on function public.request_bill(text, uuid) to anon, authenticated;
grant execute on function public.submit_review(text, uuid, uuid, integer, text, text) to anon, authenticated;
grant execute on function public.regenerate_table_token(uuid) to authenticated;
grant execute on function public.create_restaurant(text, text) to authenticated;

-- ============================================================
-- 16. STORAGE
-- ============================================================
insert into storage.buckets (id, name, public)
values ('product-media', 'product-media', true)
on conflict (id) do update set public = true;

drop policy if exists "product_media_public_read" on storage.objects;
create policy "product_media_public_read" on storage.objects
for select using (bucket_id = 'product-media');

drop policy if exists "product_media_member_write" on storage.objects;
create policy "product_media_member_write" on storage.objects
for insert to authenticated with check (
  bucket_id = 'product-media'
  and public.is_member(((storage.foldername(name))[1])::uuid)
);

drop policy if exists "product_media_member_update" on storage.objects;
create policy "product_media_member_update" on storage.objects
for update to authenticated using (
  bucket_id = 'product-media'
  and public.is_member(((storage.foldername(name))[1])::uuid)
);

drop policy if exists "product_media_member_delete" on storage.objects;
create policy "product_media_member_delete" on storage.objects
for delete to authenticated using (
  bucket_id = 'product-media'
  and public.is_member(((storage.foldername(name))[1])::uuid)
);

-- ============================================================
-- 17. REALTIME
-- ============================================================
do $$
declare
  t text;
begin
  foreach t in array array['orders','order_items','restaurant_tables','waiter_calls','reviews','payments','inventory_items']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ============================================================
-- 18. HARDENING DE SEGURIDAD (RATE LIMIT + AUDITORÍA + AUTORIZACIÓN)
-- ============================================================

-- Auditoría de seguridad (sin secretos/PII innecesaria).
create table if not exists public.security_audit_log (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurants(id) on delete set null,
  actor uuid references public.profiles(id) on delete set null,
  event text not null check (length(event) between 1 and 120),
  detail jsonb not null default '{}'::jsonb,
  ip inet,
  created_at timestamptz not null default now()
);
alter table public.security_audit_log enable row level security;
create index if not exists idx_security_audit_restaurant on public.security_audit_log(restaurant_id, created_at desc);
create index if not exists idx_security_audit_event on public.security_audit_log(event, created_at desc);
drop policy if exists "security_audit_select_admin" on public.security_audit_log;
create policy "security_audit_select_admin" on public.security_audit_log
for select using (public.has_role(restaurant_id, array['owner','admin']));

create or replace function public.log_security_event(
  p_event text,
  p_restaurant_id uuid default null,
  p_actor uuid default null,
  p_detail jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.security_audit_log (restaurant_id, actor, event, detail, ip)
  values (p_restaurant_id, coalesce(p_actor, auth.uid()), p_event, coalesce(p_detail, '{}'::jsonb), inet_client_addr());
end;
$$;

-- Rate limiting persistente en Postgres. Sin exponer contenido a clientes.
create table if not exists public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count integer not null default 1,
  primary key (key, window_start)
);
alter table public.rate_limits enable row level security;

create or replace function public.check_rate_limit(
  p_key text,
  p_max integer,
  p_window_seconds integer
) returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  if p_key is null or length(p_key) = 0 then return false; end if;
  if p_max is null or p_max <= 0 then return false; end if;
  if p_window_seconds is null or p_window_seconds <= 0 then return false; end if;

  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limits (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set count = public.rate_limits.count + 1
  returning count into v_count;

  return v_count <= p_max;
end;
$$;

-- Restringir updates directos. No permitir cambiar totales/pagos/restaurante/public_token.
drop policy if exists "orders_insert_member" on public.orders;
drop policy if exists "orders_update_member" on public.orders;
drop policy if exists "payments_insert_cashier" on public.payments;
drop policy if exists "order_items_insert_member" on public.order_items;
drop policy if exists "order_items_update_member" on public.order_items;

-- `orders` solo se crea por create_order_internal/place_qr_order; `payments` por add_payment/service_role/webhook.

-- Integridad numérica a nivel de DB (no confiar en formularios).
do $$
declare
  item record;
begin
  for item in select * from (values
    ('products', 'products_price_nonneg', 'price >= 0'),
    ('products', 'products_cost_nonneg', 'cost >= 0'),
    ('products', 'products_name_nonempty', 'length(trim(name)) > 0'),
    ('products', 'products_prep_time_nonneg', 'prep_time >= 0'),
    ('order_items', 'order_items_unit_price_nonneg', 'unit_price >= 0'),
    ('order_items', 'order_items_qty_positive', 'quantity > 0'),
    ('orders', 'orders_subtotal_nonneg', 'subtotal >= 0'),
    ('orders', 'orders_tax_nonneg', 'tax >= 0'),
    ('orders', 'orders_service_nonneg', 'service_charge >= 0'),
    ('orders', 'orders_tip_nonneg', 'tip >= 0'),
    ('orders', 'orders_discount_nonneg', 'discount >= 0'),
    ('orders', 'orders_total_nonneg', 'total >= 0'),
    ('payments', 'payments_amount_positive', 'amount > 0'),
    ('reviews', 'reviews_rating_1_5', 'rating between 1 and 5'),
    ('restaurants', 'restaurants_tax_rate_nonneg', 'tax_rate >= 0'),
    ('restaurants', 'restaurants_service_nonneg', 'service_charge >= 0'),
    ('restaurants', 'restaurants_name_nonempty', 'length(trim(name)) > 0'),
    ('categories', 'categories_name_nonempty', 'length(trim(name)) > 0'),
    ('restaurant_tables', 'tables_number_positive', 'number > 0'),
    ('restaurant_tables', 'tables_seats_positive', 'seats > 0'),
    ('inventory_items', 'inventory_min_nonneg', 'min_stock >= 0'),
    ('purchases', 'purchases_total_nonneg', 'total >= 0')
  ) as t(tbl, con, expr)
  loop
    if not exists (
      select 1 from pg_constraint
      where conname = item.con
        and conrelid = format('public.%I', item.tbl)::regclass
    ) then
      execute format('alter table public.%I add constraint %I check (%s)', item.tbl, item.con, item.expr);
    end if;
  end loop;
end $$;

-- No permitir tocar restaurant_id ni qr_token por update directo. QR solo vía regenerate_table_token.
create or replace function public.protect_restaurant_table_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.restaurant_id is distinct from old.restaurant_id then
    raise exception 'No puedes cambiar el local de una mesa';
  end if;
  if new.qr_token is distinct from old.qr_token
     and current_setting('app.allow_qr_token_change', true) <> 'on' then
    raise exception 'Regenera el QR con regenerate_table_token';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_tables_protect_fields on public.restaurant_tables;
create trigger trg_tables_protect_fields before update on public.restaurant_tables
for each row execute function public.protect_restaurant_table_fields();

create or replace function public.regenerate_table_token(p_table_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_table public.restaurant_tables%rowtype;
  v_token uuid;
begin
  select * into v_table from public.restaurant_tables where id = p_table_id;
  if not found then raise exception 'Mesa no encontrada'; end if;
  if not public.has_role(v_table.restaurant_id, array['owner','admin']) then raise exception 'No autorizado'; end if;

  perform set_config('app.allow_qr_token_change', 'on', true);
  update public.restaurant_tables set qr_token = gen_random_uuid()
  where id = p_table_id returning qr_token into v_token;
  perform set_config('app.allow_qr_token_change', 'off', true);

  perform public.log_security_event('qr_token_regenerated', v_table.restaurant_id, auth.uid(), jsonb_build_object('table_id', p_table_id));
  return v_token;
end;
$$;

-- Membresías: no autopromoción; no cambiar restaurant_id/user_id; no quitar último owner.
create or replace function public.protect_membership_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;

  if not public.has_role(old.restaurant_id, array['owner','admin']) then
    raise exception 'No autorizado';
  end if;
  if new.id is distinct from old.id
     or new.restaurant_id is distinct from old.restaurant_id
     or new.user_id is distinct from old.user_id then
    raise exception 'No puedes cambiar identidad ni local de la membresía';
  end if;

  if new.role is distinct from old.role then
    if not public.has_role(old.restaurant_id, array['owner']) then
      raise exception 'Solo un propietario puede cambiar roles';
    end if;
    if new.user_id = auth.uid() then
      raise exception 'No puedes cambiar tu propio rol';
    end if;
  end if;

  if old.role = 'owner' and (new.role is distinct from old.role or new.active is distinct from old.active) then
    if not public.has_role(old.restaurant_id, array['owner']) then
      raise exception 'Solo un propietario puede modificar propietarios';
    end if;
    if not exists (
      select 1 from public.memberships m
      where m.restaurant_id = old.restaurant_id and m.role = 'owner' and m.active = true and m.id <> old.id
    ) then
      raise exception 'Debe quedar al menos un propietario activo';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_membership_protect on public.memberships;
create trigger trg_membership_protect before update on public.memberships
for each row execute function public.protect_membership_fields();

drop policy if exists "memberships_insert_admin" on public.memberships;
create policy "memberships_insert_admin" on public.memberships
for insert to authenticated with check (
  public.has_role(restaurant_id, array['owner','admin'])
  and (
    public.has_role(restaurant_id, array['owner'])
    or role in ('waiter','cashier','kitchen')
  )
  and not (role = 'owner' and not public.has_role(restaurant_id, array['owner']))
);

drop policy if exists "memberships_update_admin" on public.memberships;
create policy "memberships_update_admin" on public.memberships
for update using (public.has_role(restaurant_id, array['owner','admin']))
with check (public.has_role(restaurant_id, array['owner','admin']));

-- Antes `orders_update_member` permitía modificar total/payment_status. Ahora solo RPC con allowlist.
create or replace function public.update_order_status(
  p_order_id uuid,
  p_status text default null,
  p_kitchen_status text default null
) returns public.orders language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if not public.is_member(v_order.restaurant_id) then raise exception 'No autorizado'; end if;

  if p_status is not null and p_status not in ('pending','confirmed','preparing','ready','served','completed','cancelled') then
    raise exception 'Estado inválido';
  end if;
  if p_kitchen_status is not null and p_kitchen_status not in ('pending','preparing','ready','served') then
    raise exception 'Estado de cocina inválido';
  end if;
  if p_status = 'cancelled' and not public.has_role(v_order.restaurant_id, array['owner','admin','cashier','waiter']) then
    raise exception 'No autorizado para cancelar';
  end if;

  update public.orders set
    status = coalesce(p_status, status),
    kitchen_status = coalesce(p_kitchen_status, kitchen_status)
  where id = p_order_id
  returning * into v_order;

  perform public.log_security_event('order_status_updated', v_order.restaurant_id, auth.uid(),
    jsonb_build_object('order_id', p_order_id, 'status', p_status, 'kitchen_status', p_kitchen_status));

  return v_order;
end;
$$;

create or replace function public.cancel_order(p_order_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if not public.has_role(v_order.restaurant_id, array['owner','admin','cashier','waiter']) then raise exception 'No autorizado'; end if;

  update public.orders set status = 'cancelled', kitchen_status = 'served' where id = p_order_id returning * into v_order;
  perform public.log_security_event('order_cancelled', v_order.restaurant_id, auth.uid(), jsonb_build_object('order_id', p_order_id));
  return v_order;
end;
$$;

-- Propina/descuento/propina calculadas en servidor desde order_items + restaurante. Nunca total del cliente.
create or replace function public.apply_order_adjustments(
  p_order_id uuid,
  p_tip numeric default 0,
  p_discount numeric default 0
) returns public.orders language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_restaurant public.restaurants;
  v_subtotal numeric(12,2);
  v_tax numeric(12,2);
  v_service numeric(12,2);
  v_tip numeric(12,2);
  v_discount numeric(12,2);
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if not public.has_role(v_order.restaurant_id, array['owner','admin','cashier','waiter']) then raise exception 'No autorizado'; end if;
  if v_order.payment_status = 'paid' then raise exception 'No se puede modificar un pedido pagado'; end if;

  v_tip := round(coalesce(p_tip, 0), 2);
  v_discount := round(coalesce(p_discount, 0), 2);
  if v_tip < 0 or v_discount < 0 then raise exception 'Propina y descuento no pueden ser negativos'; end if;
  if v_tip <> v_tip or v_discount <> v_discount then raise exception 'Valores numéricos inválidos'; end if;

  select * into v_restaurant from public.restaurants where id = v_order.restaurant_id;
  v_subtotal := round(coalesce((select sum(unit_price * quantity) from public.order_items where order_id = p_order_id), 0), 2);
  v_tax := round(v_subtotal * v_restaurant.tax_rate / 100.0, 2);
  v_service := round(v_subtotal * v_restaurant.service_charge / 100.0, 2);

  if v_discount > v_subtotal + v_tax + v_service + v_tip + 0.009 then raise exception 'Descuento excede el total'; end if;

  update public.orders set
    subtotal = v_subtotal,
    tax = v_tax,
    service_charge = v_service,
    tip = v_tip,
    discount = v_discount,
    total = round(v_subtotal + v_tax + v_service + v_tip - v_discount, 2)
  where id = p_order_id returning * into v_order;

  perform public.log_security_event('order_adjustments_applied', v_order.restaurant_id, auth.uid(),
    jsonb_build_object('order_id', p_order_id, 'tip', v_tip, 'discount', v_discount, 'total', v_order.total));
  return v_order;
end;
$$;

-- Pagos: solo cashier/owner/admin; no pagar de más; método allowlist; rate limit.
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

-- Crear pedido staff: roles + rate limit. Precio/total server-side. No member kitchen-only para crear.
create or replace function public.create_staff_order(
  p_restaurant_id uuid,
  p_table_id uuid,
  p_items jsonb,
  p_customer_name text default null,
  p_notes text default null,
  p_source text default 'pos'
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(p_restaurant_id, array['owner','admin','waiter','cashier']) then
    raise exception 'No autorizado';
  end if;
  if not public.check_rate_limit('create_staff_order:' || coalesce(auth.uid()::text, 'anon'), 120, 60) then
    raise exception 'Demasiadas solicitudes. Intenta más tarde.';
  end if;
  return public.create_order_internal(
    p_restaurant_id, p_table_id, p_items, p_customer_name, p_notes,
    case when p_source in ('pos','waiter','qr') then p_source else 'pos' end,
    auth.uid()
  );
end;
$$;

-- QR anónimo: rate limit por token+IP; no revela detalles extra; servidor recalcula todo.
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
begin
  if not public.check_rate_limit('qr_order:' || p_table_token::text || ':' || coalesce(inet_client_addr()::text, 'anon'), 10, 60) then
    raise exception 'Demasiadas solicitudes. Intenta más tarde.';
  end if;

  select * into v_restaurant from public.restaurants where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  select * into v_table from public.restaurant_tables
  where qr_token = p_table_token and restaurant_id = v_restaurant.id and active;
  if not found then raise exception 'Código QR inválido o mesa inactiva'; end if;

  return public.create_order_internal(
    v_restaurant.id, v_table.id, p_items,
    coalesce(nullif(left(coalesce(p_customer_name, ''), 120), ''), 'Cliente ' || v_table.name),
    nullif(left(coalesce(p_notes, ''), 1000), ''), 'qr', null
  );
end;
$$;

-- Llamados: rate limit.
create or replace function public.call_waiter(p_slug text, p_table_token uuid, p_reason text default 'Asistencia')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_restaurant public.restaurants;
  v_table public.restaurant_tables;
  v_existing uuid;
  v_id uuid;
  v_payment_status text;
begin
  if not public.check_rate_limit('call_waiter:' || p_table_token::text || ':' || coalesce(inet_client_addr()::text, 'anon'), 12, 60) then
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

-- Reseñas: rate limit; rating 1..5; no pedido ajeno.
create or replace function public.submit_review(
  p_slug text,
  p_order_id uuid,
  p_public_token uuid,
  p_rating integer,
  p_comment text default null,
  p_customer_name text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_restaurant public.restaurants;
  v_id uuid;
begin
  if not public.check_rate_limit('review:' || p_order_id::text, 5, 3600) then
    raise exception 'Demasiadas solicitudes. Intenta más tarde.';
  end if;
  if p_rating < 1 or p_rating > 5 then raise exception 'Calificación inválida'; end if;

  select * into v_restaurant from public.restaurants where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  select * into v_order from public.orders
  where id = p_order_id and public_token = p_public_token and restaurant_id = v_restaurant.id;
  if not found then raise exception 'Pedido no encontrado'; end if;

  insert into public.reviews (restaurant_id, order_id, table_id, rating, comment, customer_name)
  values (v_restaurant.id, v_order.id, v_order.table_id, p_rating, nullif(left(coalesce(p_comment, ''), 2000), ''), coalesce(nullif(left(coalesce(p_customer_name, ''), 120), ''), v_order.customer_name))
  on conflict (order_id) do update
  set rating = excluded.rating, comment = excluded.comment, customer_name = excluded.customer_name
  returning id into v_id;

  return v_id;
end;
$$;

-- Crear local: rate limit + validación.
create or replace function public.create_restaurant(p_name text, p_slug text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_slug text;
  v_name text;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  if not public.check_rate_limit('create_restaurant:' || auth.uid()::text, 5, 3600) then
    raise exception 'Demasiadas solicitudes. Intenta más tarde.';
  end if;

  v_name := trim(coalesce(p_name, ''));
  if length(v_name) < 2 or length(v_name) > 120 then raise exception 'Nombre inválido'; end if;

  v_slug := lower(regexp_replace(coalesce(nullif(trim(p_slug), ''), v_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  if length(v_slug) < 2 or length(v_slug) > 60 then raise exception 'Slug inválido'; end if;
  if exists (select 1 from public.restaurants where slug = v_slug) then
    v_slug := v_slug || '-' || substr(gen_random_uuid()::text, 1, 4);
  end if;

  insert into public.restaurants (name, slug, settings)
  values (v_name, v_slug, jsonb_build_object('tip_options', jsonb_build_array(0,10,15,20)))
  returning id into v_id;

  insert into public.memberships (restaurant_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into public.subscriptions (restaurant_id, plan_id, status) values (v_id, 'pro', 'trialing');
  insert into public.categories (restaurant_id, name, sort_order)
  values (v_id, 'Entradas', 1), (v_id, 'Principales', 2), (v_id, 'Bebidas', 3), (v_id, 'Postres', 4);
  insert into public.restaurant_tables (restaurant_id, number, name, seats)
  select v_id, n, 'Mesa ' || n, 4 from generate_series(1, 6) n;

  perform public.log_security_event('restaurant_created', v_id, auth.uid(), jsonb_build_object('slug', v_slug));
  return jsonb_build_object('id', v_id, 'slug', v_slug, 'name', v_name);
end;
$$;

-- Storage: límite de tamaño y tipos permitidos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-media', 'product-media', true, 5242880, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/png','image/jpeg','image/webp'];

-- Permisos de funciones.
revoke all on function public.log_security_event(text, uuid, uuid, jsonb) from public;
revoke all on function public.check_rate_limit(text, integer, integer) from public;
grant execute on function public.log_security_event(text, uuid, uuid, jsonb) to service_role;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;
grant execute on function public.update_order_status(uuid, text, text) to authenticated;
grant execute on function public.cancel_order(uuid) to authenticated;
grant execute on function public.apply_order_adjustments(uuid, numeric, numeric) to authenticated;
grant execute on function public.add_payment(uuid, numeric, text, text) to authenticated;
grant execute on function public.create_staff_order(uuid, uuid, jsonb, text, text, text) to authenticated;
grant execute on function public.place_qr_order(text, uuid, text, jsonb, text) to anon, authenticated;
grant execute on function public.call_waiter(text, uuid, text) to anon, authenticated;
grant execute on function public.submit_review(text, uuid, uuid, integer, text, text) to anon, authenticated;
grant execute on function public.create_restaurant(text, text) to authenticated;
grant execute on function public.regenerate_table_token(uuid) to authenticated;


-- Membership insert protegido por RLS `memberships_insert_admin` + no autopromoción. No trigger extra para no romper `create_restaurant`.

-- Membership delete: no borrar último owner; owner only. (removeMembership usa active=false).
create or replace function public.protect_membership_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return old; end if;
  if old.role = 'owner' then
    if not exists (
      select 1 from public.memberships m
      where m.restaurant_id = old.restaurant_id and m.role='owner' and m.active=true and m.id <> old.id
    ) then raise exception 'Debe quedar al menos un propietario activo'; end if;
  end if;
  return old;
end;
$$;

drop trigger if exists trg_membership_protect_delete on public.memberships;
create trigger trg_membership_protect_delete before delete on public.memberships
for each row execute function public.protect_membership_delete();

-- restaurants update con with check.
drop policy if exists "restaurants_update_admin" on public.restaurants;
create policy "restaurants_update_admin" on public.restaurants
for update using (public.has_role(id, array['owner','admin']))
with check (public.has_role(id, array['owner','admin']));

drop policy if exists "subscriptions_update_admin" on public.subscriptions;
create policy "subscriptions_update_admin" on public.subscriptions
for update using (public.has_role(restaurant_id, array['owner','admin']))
with check (public.has_role(restaurant_id, array['owner','admin']));

create or replace function public.dispatch_push_notification()
returns trigger
language plpgsql
security definer
set search_path = public, net
as $$
declare
  v_event_type text;
  v_event_key text;
  v_record_id uuid;
  v_restaurant_id uuid;
begin
  if tg_table_name = 'orders' then
    if tg_op <> 'INSERT' then return new; end if;
    v_event_type := 'order';
    v_record_id := new.id;
    v_restaurant_id := new.restaurant_id;
  elsif tg_table_name = 'waiter_calls' then
    v_record_id := new.id;
    v_restaurant_id := new.restaurant_id;
    if tg_op = 'INSERT' then
      v_event_type := case when lower(coalesce(new.reason, '')) = 'cuenta' then 'bill' else 'call' end;
    elsif tg_op = 'UPDATE'
      and lower(coalesce(new.reason, '')) = 'cuenta'
      and lower(coalesce(old.reason, '')) <> 'cuenta' then
      v_event_type := 'bill';
    else
      return new;
    end if;
  else
    return new;
  end if;

  v_event_key := v_event_type || ':' || v_record_id::text;
  insert into public.push_notification_events (event_key, restaurant_id, event_type, record_id)
  values (v_event_key, v_restaurant_id, v_event_type, v_record_id)
  on conflict (event_key) do nothing;
  if not found then return new; end if;

  perform net.http_post(
    url := 'https://eeswqbrjbihbulpkzwjk.supabase.co/functions/v1/push-notify',
    body := jsonb_build_object(
      'event_key', v_event_key,
      'event_type', v_event_type,
      'record_id', v_record_id
    ),
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 5000
  );
  return new;
end;
$$;

drop trigger if exists trg_push_notify_order on public.orders;
create trigger trg_push_notify_order
after insert on public.orders
for each row execute function public.dispatch_push_notification();

drop trigger if exists trg_push_notify_waiter_call_insert on public.waiter_calls;
create trigger trg_push_notify_waiter_call_insert
after insert on public.waiter_calls
for each row execute function public.dispatch_push_notification();

drop trigger if exists trg_push_notify_waiter_call_update on public.waiter_calls;
create trigger trg_push_notify_waiter_call_update
after update of reason on public.waiter_calls
for each row execute function public.dispatch_push_notification();

