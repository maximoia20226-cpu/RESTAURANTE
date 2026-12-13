-- ============================================================
-- Funciones por plan (feature gating)
-- Ejecutar después de plan-limits.sql y qr-hardening.sql (última migración).
--
-- free     -> básico
-- pro      -> menu_4d, product_video, split_payments, reviews, reports
-- business -> todo lo de pro (+ priority_support)
-- El superadministrador no tiene restricciones.
-- ============================================================

alter table public.plans add column if not exists feature_keys text[] not null default '{}'::text[];

update public.plans set feature_keys = '{}'::text[] where id = 'free';
update public.plans set feature_keys = array['menu_4d','product_video','split_payments','reviews','reports'] where id = 'pro';
update public.plans set feature_keys = array['menu_4d','product_video','split_payments','reviews','reports','priority_support'] where id = 'business';

-- Etiquetas visibles de cada plan (valores canónicos).
update public.plans set features = '["1 local","3 usuarios","Carta QR","Pedidos","Cocina"]'::jsonb where id = 'free';
update public.plans set features = '["3 locales","15 usuarios","Carta 4D","Video de platos","Pagos divididos","Reseñas","Reportes"]'::jsonb where id = 'pro';
update public.plans set features = '["Locales ilimitados","Usuarios ilimitados","Multi-local sin límite","Soporte prioritario"]'::jsonb where id = 'business';

-- ¿El plan de este local incluye la función? (interno; no se expone a anon)
create or replace function public.plan_has_feature(p_restaurant_id uuid, p_feature text)
returns boolean
language plpgsql stable security definer set search_path = public
as $$
declare
  v_keys text[];
begin
  if p_feature is null then return false; end if;
  if public.is_platform_admin() then return true; end if;
  select coalesce(p.feature_keys, '{}') into v_keys
  from public.plans p
  where p.id = public.restaurant_plan_id(p_restaurant_id);
  return coalesce(p_feature = any(v_keys), false);
end;
$$;
revoke all on function public.plan_has_feature(uuid, text) from public, anon, authenticated;

-- Capacidades que puede consultar el panel.
create or replace function public.plan_capabilities(p_restaurant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_plan text;
  v_name text;
  v_keys text[];
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if not public.is_member(p_restaurant_id) then raise exception 'No autorizado'; end if;
  v_plan := public.restaurant_plan_id(p_restaurant_id);
  select name, coalesce(feature_keys, '{}') into v_name, v_keys
  from public.plans where id = v_plan;
  if public.is_platform_admin() then
    select array_agg(distinct k) into v_keys
    from (
      select unnest(coalesce(v_keys, '{}')) as k
      union all
      select unnest(array['menu_4d','product_video','split_payments','reviews','reports','priority_support'])
    ) s;
  end if;
  return jsonb_build_object(
    'planId', v_plan,
    'planName', v_name,
    'features', to_jsonb(coalesce(v_keys, '{}'))
  );
end;
$$;
grant execute on function public.plan_capabilities(uuid) to authenticated;

-- Carta 4D y video de platos: solo si el plan los incluye.
create or replace function public.enforce_product_plan_features()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if new.model_url is not null
     and (tg_op = 'INSERT' or new.model_url is distinct from old.model_url)
     and not public.plan_has_feature(new.restaurant_id, 'menu_4d') then
    raise exception 'La carta 4D está disponible en el plan Pro';
  end if;
  if new.video_url is not null
     and (tg_op = 'INSERT' or new.video_url is distinct from old.video_url)
     and not public.plan_has_feature(new.restaurant_id, 'product_video') then
    raise exception 'El video de platos está disponible en el plan Pro';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_product_plan_features on public.products;
create trigger trg_product_plan_features
before insert or update of model_url, video_url on public.products
for each row execute function public.enforce_product_plan_features();

-- Carta pública: no expone modelos 4D ni la opción de dividir cuenta
-- cuando el plan no las incluye.
create or replace function public.get_public_menu(p_slug text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_restaurant public.restaurants%rowtype;
  v_categories jsonb;
  v_products jsonb;
  v_featured jsonb;
  v_4d boolean;
  v_split boolean;
  v_reviews boolean;
  v_video boolean;
begin
  select * into v_restaurant from public.restaurants where slug = p_slug and active;
  if not found then raise exception 'Restaurante no encontrado'; end if;

  v_4d := public.plan_has_feature(v_restaurant.id, 'menu_4d');
  v_split := public.plan_has_feature(v_restaurant.id, 'split_payments');
  v_reviews := public.plan_has_feature(v_restaurant.id, 'reviews');
  v_video := public.plan_has_feature(v_restaurant.id, 'product_video');

  select coalesce(jsonb_agg(to_jsonb(c) order by c.sort_order, c.name), '[]'::jsonb)
  into v_categories
  from public.categories c
  where c.restaurant_id = v_restaurant.id and c.active;

  select coalesce(jsonb_agg(
    (to_jsonb(p) - 'cost')
      || case when v_4d then '{}'::jsonb else jsonb_build_object('model_url', null) end
      || case when v_video then '{}'::jsonb else jsonb_build_object('video_url', null) end
    order by p.sort_order, p.name), '[]'::jsonb)
  into v_products
  from public.products p
  where p.restaurant_id = v_restaurant.id and p.is_available;

  select coalesce(jsonb_agg(
    (to_jsonb(p) - 'cost')
      || case when v_4d then '{}'::jsonb else jsonb_build_object('model_url', null) end
      || case when v_video then '{}'::jsonb else jsonb_build_object('video_url', null) end
    order by p.sort_order), '[]'::jsonb)
  into v_featured
  from public.products p
  where p.restaurant_id = v_restaurant.id and p.is_available and p.is_featured;

  return jsonb_build_object(
    'restaurant', jsonb_build_object(
      'id', v_restaurant.id, 'name', v_restaurant.name, 'slug', v_restaurant.slug,
      'currency', v_restaurant.currency, 'logo_url', v_restaurant.logo_url,
      'tax_rate', v_restaurant.tax_rate, 'service_charge', v_restaurant.service_charge,
      'address', v_restaurant.address, 'phone', v_restaurant.phone,
      'features', jsonb_build_object(
        'menu_4d', v_4d, 'product_video', v_video, 'split_payments', v_split, 'reviews', v_reviews
      )
    ),
    'categories', v_categories,
    'products', v_products,
    'featured', v_featured
  );
end;
$$;

-- Reseñas: solo si el plan las incluye.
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
  if not public.plan_has_feature(v_restaurant.id, 'reviews') then
    raise exception 'Las reseñas están disponibles en el plan Pro';
  end if;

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

-- Pagos divididos: un pago parcial requiere el plan que los incluye.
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
  v_paid_before numeric(12,2);
  v_remaining numeric(12,2);
  v_status text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if not public.has_role(v_order.restaurant_id, array['owner','admin','cashier']) then raise exception 'No autorizado'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Monto inválido'; end if;
  if v_order.payment_status = 'paid' then raise exception 'El pedido ya está pagado'; end if;
  if v_order.status = 'cancelled' then raise exception 'El pedido está cancelado'; end if;

  select coalesce(sum(amount), 0) into v_paid_before
  from public.payments where order_id = p_order_id and status = 'completed';

  if coalesce(auth.role(), '') <> 'service_role'
     and p_amount + 0.009 < greatest(v_order.total - v_paid_before, 0)
     and not public.plan_has_feature(v_order.restaurant_id, 'split_payments') then
    raise exception 'Los pagos divididos están disponibles en el plan Pro';
  end if;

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

-- Almacenamiento para modelos 4D (.glb/.gltf) y videos de platos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('product-models', 'product-models', true, 20971520,
   array['model/gltf-binary','model/gltf+json','application/octet-stream']),
  ('product-videos', 'product-videos', true, 52428800,
   array['video/mp4','video/webm','video/quicktime'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Lectura pública; escritura solo del personal del local (carpeta = restaurant_id).
do $$
declare
  b text;
begin
  foreach b in array array['product-models','product-videos'] loop
    execute format('drop policy if exists %I on storage.objects', b || '_public_read');
    execute format('create policy %I on storage.objects for select using (bucket_id = %L)', b || '_public_read', b);

    execute format('drop policy if exists %I on storage.objects', b || '_member_write');
    execute format('create policy %I on storage.objects for insert to authenticated with check (bucket_id = %L and public.is_member(((storage.foldername(name))[1])::uuid))', b || '_member_write', b);

    execute format('drop policy if exists %I on storage.objects', b || '_member_update');
    execute format('create policy %I on storage.objects for update to authenticated using (bucket_id = %L and public.is_member(((storage.foldername(name))[1])::uuid))', b || '_member_update', b);

    execute format('drop policy if exists %I on storage.objects', b || '_member_delete');
    execute format('create policy %I on storage.objects for delete to authenticated using (bucket_id = %L and public.is_member(((storage.foldername(name))[1])::uuid))', b || '_member_delete', b);
  end loop;
end $$;

notify pgrst, 'reload schema';
