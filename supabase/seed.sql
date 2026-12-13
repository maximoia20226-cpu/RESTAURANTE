-- ============================================================
-- Restaurant Pro V2 - Datos demo
-- Ejecutar después de schema.sql
-- ============================================================

-- Planes
insert into public.plans (id, name, price_monthly, commission_rate, features) values
  ('free', 'Free', 0, 3.0, '["1 local","3 usuarios","Carta QR","Pedidos","Cocina"]'::jsonb),
  ('pro', 'Pro', 49, 1.5, '["3 locales","15 usuarios","Carta 4D","Video de platos","Pagos divididos","Reseñas","Reportes"]'::jsonb),
  ('business', 'Business', 149, 0.5, '["Locales ilimitados","Usuarios ilimitados","Multi-local sin límite","Soporte prioritario"]'::jsonb)
on conflict (id) do update
set name = excluded.name, price_monthly = excluded.price_monthly,
    commission_rate = excluded.commission_rate, features = excluded.features;

-- Restaurante demo
insert into public.restaurants (
  id, name, slug, address, phone, email, currency, tax_rate, service_charge,
  logo_url, plan, commission_rate, active, settings
) values (
  '11111111-1111-1111-1111-111111111111',
  'Restaurant Pro Demo',
  'demo',
  'Av. Principal 123, Ciudad',
  '+1 555 0100',
  'demo@restaurantpro.app',
  'USD',
  12.00,
  0.00,
  '/public/img/logo.svg',
  'pro',
  1.50,
  true,
  '{"tip_options":[0,10,15,20],"payment_methods":["cash","card","transfer","qr","online"],"printer":"none","welcome_message":"Bienvenido a Restaurant Pro"}'::jsonb
)
on conflict (id) do update
set name = excluded.name, address = excluded.address, phone = excluded.phone,
    email = excluded.email, currency = excluded.currency, tax_rate = excluded.tax_rate,
    service_charge = excluded.service_charge, logo_url = excluded.logo_url,
    plan = excluded.plan, settings = excluded.settings, active = true;

insert into public.subscriptions (restaurant_id, plan_id, status, current_period_end)
values ('11111111-1111-1111-1111-111111111111', 'pro', 'active', now() + interval '30 days')
on conflict (restaurant_id) do update
set plan_id = excluded.plan_id, status = excluded.status, current_period_end = excluded.current_period_end;

-- Categorías
insert into public.categories (id, restaurant_id, name, icon, sort_order) values
  ('21111111-1111-1111-1111-111111111001', '11111111-1111-1111-1111-111111111111', 'Entradas', '🥗', 1),
  ('21111111-1111-1111-1111-111111111002', '11111111-1111-1111-1111-111111111111', 'Pizzas', '🍕', 2),
  ('21111111-1111-1111-1111-111111111003', '11111111-1111-1111-1111-111111111111', 'Hamburguesas', '🍔', 3),
  ('21111111-1111-1111-1111-111111111004', '11111111-1111-1111-1111-111111111111', 'Pastas', '🍝', 4),
  ('21111111-1111-1111-1111-111111111005', '11111111-1111-1111-1111-111111111111', 'Carnes', '🥩', 5),
  ('21111111-1111-1111-1111-111111111006', '11111111-1111-1111-1111-111111111111', 'Bebidas', '🥤', 6),
  ('21111111-1111-1111-1111-111111111007', '11111111-1111-1111-1111-111111111111', 'Postres', '🍰', 7)
on conflict (id) do update
set name = excluded.name, icon = excluded.icon, sort_order = excluded.sort_order, active = true;

-- Productos
insert into public.products (
  id, restaurant_id, category_id, name, description, price, cost, image_url,
  model_url, video_url, ingredients, allergens, is_available, is_featured, prep_time, tags, sort_order
) values
  ('31111111-1111-1111-1111-111111111001', '11111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111002',
   'Pizza Especial', 'Salsa casera, mozzarella fresca y pepperoni artesanal.', 12.00, 4.20, '/public/img/pizza.svg', null, null,
   '["masa artesanal","mozzarella","pepperoni","salsa de tomate"]'::jsonb, '{gluten,lactosa}', true, true, 18, '{popular,italiana}', 1),
  ('31111111-1111-1111-1111-111111111002', '11111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111003',
   'Hamburguesa Clásica', '200g de res premium, cheddar y pan brioche.', 10.00, 3.50, '/public/img/burger.svg', null, null,
   '["res 200g","cheddar","pan brioche","lechuga","tomate"]'::jsonb, '{gluten,lactosa,huevo}', true, true, 15, '{popular,parrilla}', 2),
  ('31111111-1111-1111-1111-111111111003', '11111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111004',
   'Pasta Alfredo', 'Fettuccine en crema de parmesano y hierbas finas.', 11.00, 3.10, '/public/img/pasta.svg', null, null,
   '["fettuccine","crema","parmesano","mantequilla"]'::jsonb, '{gluten,lactosa}', true, false, 16, '{italiana}', 3),
  ('31111111-1111-1111-1111-111111111004', '11111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111001',
   'Ensalada César', 'Lechuga romana, crutones dorados y parmesano.', 8.50, 2.40, '/public/img/ensalada.svg',
   'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Models/master/2.0/Avocado/glTF-Binary/Avocado.glb', null,
   '["lechuga romana","crutones","parmesano","aderezo césar"]'::jsonb, '{gluten,lactosa,huevo}', true, false, 8, '{ligera}', 4),
  ('31111111-1111-1111-1111-111111111005', '11111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111005',
   'Pollo a la Brasa', 'Pollo marinado con especias, papas rústicas y ensalada.', 14.50, 5.00, '/public/img/pollo.svg', null, null,
   '["pollo","papas","especias","limón"]'::jsonb, '{}', true, true, 25, '{parrilla,familiar}', 5),
  ('31111111-1111-1111-1111-111111111006', '11111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111007',
   'Tiramisú', 'Clásico italiano con café, mascarpone y cacao.', 6.00, 1.80, '/public/img/tiramisu.svg', null, null,
   '["mascarpone","café","cacao","bizcocho"]'::jsonb, '{gluten,lactosa,huevo}', true, false, 5, '{dulce}', 6),
  ('31111111-1111-1111-1111-111111111007', '11111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111006',
   'Refresco de la Casa', 'Limón, hierbabuena y soda, servido bien frío.', 3.50, 0.70, '/public/img/refresco.svg', null, null,
   '["limón","hierbabuena","soda"]'::jsonb, '{}', true, false, 3, '{frío}', 7),
  ('31111111-1111-1111-1111-111111111008', '11111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111006',
   'Cerveza Artesanal', 'Lager local de 330 ml.', 5.00, 1.50, '/public/img/cerveza.svg', null, null,
   '["cebada","lúpulo","agua"]'::jsonb, '{gluten}', true, false, 2, '{frío,alcohol}', 8),
  ('31111111-1111-1111-1111-111111111009', '11111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111001',
   'Alitas BBQ', 'Alitas glaseadas con salsa BBQ y dip de la casa.', 9.00, 2.90, '/public/img/pollo.svg', null, null,
   '["alitas","salsa bbq","miel","especias"]'::jsonb, '{}', true, false, 14, '{para compartir}', 9),
  ('31111111-1111-1111-1111-111111111010', '11111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111002',
   'Pizza Margarita', 'Tomate San Marzano, mozzarella y albahaca fresca.', 10.50, 3.00, '/public/img/pizza.svg', null, null,
   '["masa","tomate","mozzarella","albahaca"]'::jsonb, '{gluten,lactosa}', true, false, 16, '{vegetariana}', 10)
on conflict (id) do update
set name = excluded.name, description = excluded.description, price = excluded.price,
    cost = excluded.cost, image_url = excluded.image_url, category_id = excluded.category_id,
    is_available = excluded.is_available, is_featured = excluded.is_featured,
    prep_time = excluded.prep_time, tags = excluded.tags, sort_order = excluded.sort_order;

-- Mesas (tokens fijos para probar el QR)
insert into public.restaurant_tables (id, restaurant_id, number, name, seats, status, qr_token) values
  ('41111111-1111-1111-1111-111111111001', '11111111-1111-1111-1111-111111111111', 1, 'Mesa 1', 4, 'available', 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('41111111-1111-1111-1111-111111111002', '11111111-1111-1111-1111-111111111111', 2, 'Mesa 2', 4, 'available', 'aaaaaaaa-0000-0000-0000-000000000002'),
  ('41111111-1111-1111-1111-111111111003', '11111111-1111-1111-1111-111111111111', 3, 'Mesa 3', 2, 'available', 'aaaaaaaa-0000-0000-0000-000000000003'),
  ('41111111-1111-1111-1111-111111111004', '11111111-1111-1111-1111-111111111111', 4, 'Mesa 4', 6, 'available', 'aaaaaaaa-0000-0000-0000-000000000004'),
  ('41111111-1111-1111-1111-111111111005', '11111111-1111-1111-1111-111111111111', 5, 'Mesa 5', 4, 'available', 'aaaaaaaa-0000-0000-0000-000000000005'),
  ('41111111-1111-1111-1111-111111111006', '11111111-1111-1111-1111-111111111111', 6, 'Mesa 6', 2, 'available', 'aaaaaaaa-0000-0000-0000-000000000006'),
  ('41111111-1111-1111-1111-111111111007', '11111111-1111-1111-1111-111111111111', 7, 'Mesa 7', 8, 'available', 'aaaaaaaa-0000-0000-0000-000000000007'),
  ('41111111-1111-1111-1111-111111111008', '11111111-1111-1111-1111-111111111111', 8, 'Mesa 8', 4, 'available', 'aaaaaaaa-0000-0000-0000-000000000008'),
  ('41111111-1111-1111-1111-111111111009', '11111111-1111-1111-1111-111111111111', 9, 'Barra 1', 2, 'available', 'aaaaaaaa-0000-0000-0000-000000000009'),
  ('41111111-1111-1111-1111-111111111010', '11111111-1111-1111-1111-111111111111', 10, 'Terraza 1', 4, 'available', 'aaaaaaaa-0000-0000-0000-000000000010')
on conflict (id) do update
set name = excluded.name, seats = excluded.seats, qr_token = excluded.qr_token, active = true;

-- Inventario
insert into public.inventory_items (id, restaurant_id, name, stock, min_stock, unit, cost) values
  ('91111111-1111-1111-1111-111111111001', '11111111-1111-1111-1111-111111111111', 'Harina', 25, 10, 'kg', 1.20),
  ('91111111-1111-1111-1111-111111111002', '11111111-1111-1111-1111-111111111111', 'Queso mozzarella', 8, 5, 'kg', 7.50),
  ('91111111-1111-1111-1111-111111111003', '11111111-1111-1111-1111-111111111111', 'Carne de res', 12, 8, 'kg', 9.80),
  ('91111111-1111-1111-1111-111111111004', '11111111-1111-1111-1111-111111111111', 'Pollo', 6, 7, 'kg', 5.20),
  ('91111111-1111-1111-1111-111111111005', '11111111-1111-1111-1111-111111111111', 'Tomate', 15, 6, 'kg', 1.80),
  ('91111111-1111-1111-1111-111111111006', '11111111-1111-1111-1111-111111111111', 'Lechuga', 4, 5, 'kg', 1.10),
  ('91111111-1111-1111-1111-111111111007', '11111111-1111-1111-1111-111111111111', 'Café en grano', 3, 2, 'kg', 12.00),
  ('91111111-1111-1111-1111-111111111008', '11111111-1111-1111-1111-111111111111', 'Cerveza artesanal', 24, 12, 'botellas', 1.40)
on conflict (id) do update
set stock = excluded.stock, min_stock = excluded.min_stock, unit = excluded.unit, cost = excluded.cost;

-- Compras
insert into public.purchases (id, restaurant_id, supplier, total, date, status, notes) values
  ('a1111111-1111-1111-1111-111111111001', '11111111-1111-1111-1111-111111111111', 'Distribuidora Central', 245.00, current_date - 2, 'received', 'Reposición semanal'),
  ('a1111111-1111-1111-1111-111111111002', '11111111-1111-1111-1111-111111111111', 'Lácteos del Valle', 120.50, current_date - 1, 'pending', 'Queso y crema'),
  ('a1111111-1111-1111-1111-111111111003', '11111111-1111-1111-1111-111111111111', 'Carnes Premium', 380.00, current_date, 'pending', 'Res y pollo')
on conflict (id) do nothing;

-- Pedidos demo
insert into public.orders (
  id, order_number, restaurant_id, table_id, customer_name, status, kitchen_status,
  payment_status, subtotal, tax, service_charge, total, payment_method, source, public_token, created_at
) values
  ('51111111-1111-1111-1111-111111111001', 1001, '11111111-1111-1111-1111-111111111111', '41111111-1111-1111-1111-111111111001',
   'Ana Torres', 'preparing', 'preparing', 'unpaid', 25.00, 3.00, 0, 28.00, null, 'qr', 'bbbbbbbb-0000-0000-0000-000000000001', now() - interval '12 minutes'),
  ('51111111-1111-1111-1111-111111111002', 1002, '11111111-1111-1111-1111-111111111111', '41111111-1111-1111-1111-111111111002',
   'Carlos Ruiz', 'ready', 'ready', 'unpaid', 14.50, 1.74, 0, 16.24, null, 'pos', 'bbbbbbbb-0000-0000-0000-000000000002', now() - interval '25 minutes')
on conflict (id) do nothing;

insert into public.order_items (id, order_id, product_id, product_name, unit_price, quantity, status) values
  ('61111111-1111-1111-1111-111111111001', '51111111-1111-1111-1111-111111111001', '31111111-1111-1111-1111-111111111001', 'Pizza Especial', 12.00, 1, 'preparing'),
  ('61111111-1111-1111-1111-111111111002', '51111111-1111-1111-1111-111111111001', '31111111-1111-1111-1111-111111111007', 'Refresco de la Casa', 3.50, 2, 'served'),
  ('61111111-1111-1111-1111-111111111003', '51111111-1111-1111-1111-111111111001', '31111111-1111-1111-1111-111111111006', 'Tiramisú', 6.00, 1, 'pending'),
  ('61111111-1111-1111-1111-111111111004', '51111111-1111-1111-1111-111111111002', '31111111-1111-1111-1111-111111111005', 'Pollo a la Brasa', 14.50, 1, 'ready')
on conflict (id) do nothing;

-- Pedido completado y pagado de ayer (para reportes)
insert into public.orders (
  id, order_number, restaurant_id, table_id, customer_name, status, kitchen_status,
  payment_status, subtotal, tax, service_charge, total, payment_method, source, public_token,
  created_at, paid_at
) values (
  '51111111-1111-1111-1111-111111111004', 1004, '11111111-1111-1111-1111-111111111111', '41111111-1111-1111-1111-111111111004',
  'Mesa 4', 'completed', 'served', 'paid', 31.00, 3.72, 0, 34.72, 'card', 'pos',
  'bbbbbbbb-0000-0000-0000-000000000004', now() - interval '1 day', now() - interval '1 day'
)
on conflict (id) do nothing;

insert into public.order_items (id, order_id, product_id, product_name, unit_price, quantity, status) values
  ('61111111-1111-1111-1111-111111111005', '51111111-1111-1111-1111-111111111004', '31111111-1111-1111-1111-111111111002', 'Hamburguesa Clásica', 10.00, 2, 'served'),
  ('61111111-1111-1111-1111-111111111006', '51111111-1111-1111-1111-111111111004', '31111111-1111-1111-1111-111111111003', 'Pasta Alfredo', 11.00, 1, 'served')
on conflict (id) do nothing;

insert into public.payments (id, restaurant_id, order_id, amount, method, status, provider, created_at) values
  ('71111111-1111-1111-1111-111111111001', '11111111-1111-1111-1111-111111111111', '51111111-1111-1111-1111-111111111004', 34.72, 'card', 'completed', 'manual', now() - interval '1 day')
on conflict (id) do nothing;

-- Llamados y reseñas demo
insert into public.waiter_calls (id, restaurant_id, table_id, reason, status, created_at) values
  ('c1111111-1111-1111-1111-111111111001', '11111111-1111-1111-1111-111111111111', '41111111-1111-1111-1111-111111111002', 'Cuenta', 'pending', now() - interval '2 minutes')
on conflict (id) do nothing;

insert into public.reviews (id, restaurant_id, order_id, table_id, rating, comment, customer_name, created_at) values
  ('81111111-1111-1111-1111-111111111001', '11111111-1111-1111-1111-111111111111', '51111111-1111-1111-1111-111111111004', '41111111-1111-1111-1111-111111111004', 5, 'Excelente servicio y la hamburguesa espectacular.', 'Mesa 4', now() - interval '1 day')
on conflict (id) do nothing;

-- Asigna el rol owner al usuario admin si ya existe en Auth.
insert into public.memberships (restaurant_id, user_id, role)
select '11111111-1111-1111-1111-111111111111', p.id, 'owner'
from public.profiles p
where p.email = 'admin@restaurantpro.app'
on conflict (restaurant_id, user_id) do update set role = 'owner', active = true;

-- Restaura el estado de las mesas según los pedidos abiertos.
update public.restaurant_tables t
set status = 'occupied',
    current_order_id = o.id,
    occupied_since = o.created_at
from public.orders o
where o.table_id = t.id
  and o.status not in ('completed','cancelled')
  and o.id = (
    select o2.id from public.orders o2
    where o2.table_id = t.id and o2.status not in ('completed','cancelled')
    order by o2.created_at desc limit 1
  );

update public.restaurant_tables t
set status = 'available', current_order_id = null, occupied_since = null
where not exists (
  select 1 from public.orders o
  where o.table_id = t.id and o.status not in ('completed','cancelled')
);

-- Mantiene la numeración de pedidos por encima de los pedidos demo.
select setval(
  pg_get_serial_sequence('public.orders', 'order_number'),
  greatest((select coalesce(max(order_number), 1000) from public.orders), 1000),
  true
);
