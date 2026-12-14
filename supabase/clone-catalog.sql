-- ============================================================
-- Clonar la configuración de un local: carta e inventario
-- Ejecutar después de security-hardening-rpc.sql.
--
-- Plantilla = el local activo más antiguo (Restaurant Pro).
-- Se aplica a los locales nuevos y sirve para rellenar los existentes.
-- Las compras no se clonan: son gastos y duplicarían la contabilidad.
-- ============================================================

create or replace function public.template_restaurant_id()
returns uuid
language sql stable security definer set search_path = public
as $$
  select id from public.restaurants where active order by created_at limit 1;
$$;
revoke all on function public.template_restaurant_id() from public, anon, authenticated;

-- Copia carta (categorías + productos) e inventario sin duplicar.
-- Las compras NO se copian: son registros de gastos y duplicarían la contabilidad.
create or replace function public.copy_restaurant_setup(p_source uuid, p_target uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_cat record;
  v_new_cat uuid;
  v_map jsonb := '{}'::jsonb;
  v_cats int := 0;
  v_prods int := 0;
  v_inv int := 0;
begin
  if p_source is null or p_target is null or p_source = p_target then
    raise exception 'Locales inválidos';
  end if;
  if not exists (select 1 from public.restaurants where id = p_source)
     or not exists (select 1 from public.restaurants where id = p_target) then
    raise exception 'El local no existe';
  end if;

  -- Categorías (se reutiliza por nombre).
  for v_cat in select * from public.categories where restaurant_id = p_source order by sort_order
  loop
    select id into v_new_cat from public.categories
    where restaurant_id = p_target and lower(name) = lower(v_cat.name) limit 1;
    if v_new_cat is null then
      insert into public.categories (restaurant_id, name, icon, sort_order, active)
      values (p_target, v_cat.name, v_cat.icon, v_cat.sort_order, v_cat.active)
      returning id into v_new_cat;
      v_cats := v_cats + 1;
    end if;
    v_map := v_map || jsonb_build_object(v_cat.id::text, v_new_cat::text);
  end loop;

  -- Productos (se omite si ya existe uno con el mismo nombre).
  insert into public.products (restaurant_id, category_id, name, description, price, cost,
      image_url, model_url, video_url, ingredients, allergens, is_available, is_featured,
      prep_time, tags, sort_order)
  select p_target,
         (v_map->>pr.category_id::text)::uuid,
         pr.name, pr.description, pr.price, pr.cost, pr.image_url, pr.model_url, pr.video_url,
         pr.ingredients, pr.allergens, pr.is_available, pr.is_featured, pr.prep_time, pr.tags, pr.sort_order
  from public.products pr
  where pr.restaurant_id = p_source
    and not exists (select 1 from public.products x where x.restaurant_id = p_target and lower(x.name) = lower(pr.name));
  get diagnostics v_prods = row_count;

  -- Inventario (status es columna generada).
  insert into public.inventory_items (restaurant_id, name, stock, min_stock, unit, cost)
  select p_target, i.name, i.stock, i.min_stock, i.unit, i.cost
  from public.inventory_items i
  where i.restaurant_id = p_source
    and not exists (select 1 from public.inventory_items x where x.restaurant_id = p_target and lower(x.name) = lower(i.name));
  get diagnostics v_inv = row_count;

  -- Limpia categorías vacías del destino que no existen en la plantilla.
  delete from public.categories c
  where c.restaurant_id = p_target
    and not exists (select 1 from public.products p where p.category_id = c.id)
    and not exists (select 1 from public.categories s where s.restaurant_id = p_source and lower(s.name) = lower(c.name));

  return jsonb_build_object('categorias', v_cats, 'productos', v_prods, 'inventario', v_inv);
end;
$$;
revoke all on function public.copy_restaurant_setup(uuid, uuid) from public, anon, authenticated;

-- Los locales nuevos clonan la plantilla al crearse.
create or replace function public.create_restaurant(p_name text, p_slug text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_slug text;
  v_name text;
  v_limit int;
  v_count int;
  v_template uuid;
  v_settings jsonb;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  if not (
    public.is_platform_admin()
    or exists (
      select 1 from public.memberships m
      where m.user_id = auth.uid() and m.active and m.role in ('owner', 'admin')
    )
  ) then
    raise exception 'Solo un propietario o administrador puede crear locales';
  end if;
  if not public.check_rate_limit('create_restaurant:' || auth.uid()::text, 5, 3600) then
    raise exception 'Demasiadas solicitudes. Intenta más tarde.';
  end if;

  if not public.is_platform_admin() then
    v_limit := public.account_locale_limit(auth.uid());
    select count(*) into v_count
    from public.memberships
    where user_id = auth.uid() and active and role in ('owner', 'admin');
    if v_limit < 2147483647 and v_count >= v_limit then
      raise exception 'Tu plan permite % locales. Mejora el plan para crear otro.', v_limit;
    end if;
  end if;

  v_name := trim(coalesce(p_name, ''));
  if length(v_name) < 2 or length(v_name) > 120 then raise exception 'Nombre inválido'; end if;
  v_slug := lower(regexp_replace(coalesce(nullif(trim(p_slug), ''), v_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  if length(v_slug) < 2 or length(v_slug) > 60 then raise exception 'Slug inválido'; end if;
  if exists (select 1 from public.restaurants where slug = v_slug) then
    v_slug := v_slug || '-' || substr(gen_random_uuid()::text, 1, 4);
  end if;

  -- La configuración del local (pago móvil, abrir mesa, tasa…) viene de la plantilla.
  v_template := public.template_restaurant_id();
  v_settings := jsonb_build_object('tip_options', jsonb_build_array(0,10,15,20));
  if v_template is not null then
    select coalesce(settings, '{}'::jsonb) into v_settings from public.restaurants where id = v_template;
    v_settings := v_settings || jsonb_build_object('tip_options', jsonb_build_array(0,10,15,20));
  end if;

  insert into public.restaurants (name, slug, settings)
  values (v_name, v_slug, v_settings)
  returning id into v_id;
  insert into public.memberships (restaurant_id, user_id, role) values (v_id, auth.uid(), 'owner');
  -- El plan de prueba inicial lo asigna la propia función, no el cliente.
  perform set_config('app.plan_change_allowed', '1', true);
  insert into public.subscriptions (restaurant_id, plan_id, status) values (v_id, 'pro', 'trialing');
  perform set_config('app.plan_change_allowed', '', true);

  -- Misma carta e inventario que la plantilla (si existe).
  if v_template is not null and v_template <> v_id then
    perform public.copy_restaurant_setup(v_template, v_id);
  else
    insert into public.categories (restaurant_id, name, sort_order)
    values (v_id, 'Entradas', 1), (v_id, 'Principales', 2), (v_id, 'Bebidas', 3), (v_id, 'Postres', 4);
  end if;

  insert into public.restaurant_tables (restaurant_id, number, name, seats)
  select v_id, n, 'Mesa ' || n, 4 from generate_series(1, 6) n;
  perform public.log_security_event('restaurant_created', v_id, auth.uid(), jsonb_build_object('slug', v_slug));
  return jsonb_build_object('id', v_id, 'slug', v_slug, 'name', v_name);
end;
$$;

grant execute on function public.create_restaurant(text, text) to authenticated;

-- Relleno de los locales existentes (idempotente).
do $$
declare
  v_src uuid;
  v_dst record;
  v_res jsonb;
begin
  v_src := public.template_restaurant_id();
  if v_src is null then return; end if;
  for v_dst in select id, name from public.restaurants where id <> v_src order by created_at
  loop
    v_res := public.copy_restaurant_setup(v_src, v_dst.id);
    raise notice 'Local %: %', v_dst.name, v_res;
  end loop;
end $$;

-- Quita compras que se habían duplicado en locales que no son la plantilla.
delete from public.purchases pu
where pu.restaurant_id <> public.template_restaurant_id()
  and exists (
    select 1 from public.purchases s
    where s.restaurant_id = public.template_restaurant_id()
      and s.supplier is not distinct from pu.supplier
      and s.total = pu.total and s.date = pu.date
  );

notify pgrst, 'reload schema';
