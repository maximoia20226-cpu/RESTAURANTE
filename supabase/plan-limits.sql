-- ============================================================
-- Límites reales por plan (locales y usuarios)
-- Ejecutar después de platform-admin.sql (última migración).
--
-- Planes:
--   free      -> 1 local,     3 usuarios activos
--   pro       -> 3 locales,  15 usuarios activos
--   business  -> ilimitado
--
-- El superadministrador no tiene límites y NO cuenta como usuario
-- del equipo: no ocupa cupo en ningún local.
-- Solo el superadministrador puede cambiar de plan.
-- Los valores viven en public.plans (max_locales, max_users) y se
-- pueden cambiar sin tocar código. NULL = ilimitado.
--
-- ⚠️ Reejecutar platform-admin.sql DESPUÉS de este archivo revertiría
-- el control de planes y el bypass de create_restaurant. Este va último.
-- ============================================================

alter table public.plans add column if not exists max_locales int;
alter table public.plans add column if not exists max_users int;

update public.plans set
  max_locales = 1,
  max_users = 3,
  features = '["1 local","3 usuarios","Carta QR","Pedidos","Cocina"]'::jsonb
where id = 'free';

update public.plans set
  max_locales = 3,
  max_users = 15,
  features = '["3 locales","15 usuarios","Carta 4D","Video de platos","Pagos divididos","Reseñas","Reportes"]'::jsonb
where id = 'pro';

update public.plans set
  max_locales = null,
  max_users = null,
  features = '["Locales ilimitados","Usuarios ilimitados","Multi-local sin límite","Soporte prioritario"]'::jsonb
where id = 'business';

-- Plan vigente de un local (suscripción primero, luego restaurants.plan).
create or replace function public.restaurant_plan_id(p_restaurant_id uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select s.plan_id from public.subscriptions s where s.restaurant_id = p_restaurant_id limit 1),
    (select r.plan from public.restaurants r where r.id = p_restaurant_id),
    'free'
  );
$$;

-- Máximo de locales que puede administrar una cuenta según sus planes.
-- Si tiene varios locales, aplica el plan más alto. 2147483647 = ilimitado.
create or replace function public.account_locale_limit(p_user uuid)
returns int
language sql stable security definer set search_path = public
as $$
  select coalesce(max(coalesce(p.max_locales, 2147483647)), 1)
  from public.memberships m
  join public.restaurants r on r.id = m.restaurant_id
  left join public.subscriptions s on s.restaurant_id = r.id
  join public.plans p on p.id = coalesce(s.plan_id, r.plan, 'free')
  where m.user_id = p_user
    and m.active
    and m.role in ('owner', 'admin');
$$;

-- Uso actual + permisos, para mostrar en el panel.
create or replace function public.plan_usage(p_restaurant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_plan text;
  v_plan_name text;
  v_max_users int;
  v_max_locales int;
  v_users int;
  v_locales int;
  v_pa boolean;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;

  v_pa := public.is_platform_admin();
  v_plan := public.restaurant_plan_id(p_restaurant_id);

  select name, max_users into v_plan_name, v_max_users
  from public.plans where id = v_plan;

  v_max_locales := public.account_locale_limit(auth.uid());
  -- El superadministrador tiene acceso global: no se cuenta como usuario del equipo.
  select count(*)::int into v_users
  from public.memberships m
  where m.restaurant_id = p_restaurant_id and m.active = true
    and not public.is_platform_admin_user(m.user_id);

  select count(*)::int into v_locales
  from public.memberships
  where user_id = auth.uid() and active = true and role in ('owner', 'admin');

  return jsonb_build_object(
    'planId', v_plan,
    'planName', v_plan_name,
    'maxLocales', case when v_pa then null when v_max_locales >= 2147483647 then null else v_max_locales end,
    'maxUsers', case when v_pa then null else v_max_users end,
    'locales', v_locales,
    'users', v_users,
    'canAddLocale', v_pa or v_max_locales is null or v_locales < v_max_locales,
    'canAddUser', v_pa or v_max_users is null or v_users < v_max_users
  );
end;
$$;

grant execute on function public.plan_usage(uuid) to authenticated;

-- Crear local respetando el plan (superadministrador exento).
create or replace function public.create_restaurant(p_name text, p_slug text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_slug text;
  v_name text;
  v_limit int;
  v_count int;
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

  insert into public.restaurants (name, slug, settings)
  values (v_name, v_slug, jsonb_build_object('tip_options', jsonb_build_array(0,10,15,20)))
  returning id into v_id;
  insert into public.memberships (restaurant_id, user_id, role) values (v_id, auth.uid(), 'owner');
  -- El plan de prueba inicial lo asigna la propia función, no el cliente.
  perform set_config('app.plan_change_allowed', '1', true);
  insert into public.subscriptions (restaurant_id, plan_id, status) values (v_id, 'pro', 'trialing');
  perform set_config('app.plan_change_allowed', '', true);
  insert into public.categories (restaurant_id, name, sort_order)
  values (v_id, 'Entradas', 1), (v_id, 'Principales', 2), (v_id, 'Bebidas', 3), (v_id, 'Postres', 4);
  insert into public.restaurant_tables (restaurant_id, number, name, seats)
  select v_id, n, 'Mesa ' || n, 4 from generate_series(1, 6) n;
  perform public.log_security_event('restaurant_created', v_id, auth.uid(), jsonb_build_object('slug', v_slug));
  return jsonb_build_object('id', v_id, 'slug', v_slug, 'name', v_name);
end;
$$;

grant execute on function public.create_restaurant(text, text) to authenticated;

-- Límite de usuarios activos por local, aplicado a cualquier vía de alta
-- (panel, Edge Function o API directa). Exento: superadministrador.
-- Mantenimiento: set_config('app.bypass_plan_limits','1',true).
create or replace function public.enforce_membership_plan_limit()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_max int;
  v_count int;
begin
  if not new.active then return new; end if;
  if tg_op = 'UPDATE' and old.active and old.restaurant_id = new.restaurant_id then
    return new;
  end if;
  if public.is_platform_admin_user(new.user_id) then return new; end if;
  if coalesce(current_setting('app.bypass_plan_limits', true), '') = '1' then return new; end if;

  select p.max_users into v_max
  from public.plans p
  where p.id = public.restaurant_plan_id(new.restaurant_id);

  if v_max is null then return new; end if;

  select count(*) into v_count
  from public.memberships m
  where m.restaurant_id = new.restaurant_id
    and m.active
    and not public.is_platform_admin_user(m.user_id)
    and (tg_op = 'INSERT' or m.id <> new.id);

  if v_count >= v_max then
    raise exception 'El plan de este local permite hasta % usuarios activos. Mejora el plan para agregar más.', v_max;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_membership_plan_limit on public.memberships;
create trigger trg_membership_plan_limit
before insert or update of active on public.memberships
for each row execute function public.enforce_membership_plan_limit();

-- Estado de usuarios de un local sin depender de la sesión (para la Edge Function).
create or replace function public.plan_add_user_status(p_restaurant_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'maxUsers', p.max_users,
    'users', (select count(*) from public.memberships m where m.restaurant_id = p_restaurant_id and m.active and not public.is_platform_admin_user(m.user_id)),
    'canAdd', p.max_users is null
      or (select count(*) from public.memberships m where m.restaurant_id = p_restaurant_id and m.active and not public.is_platform_admin_user(m.user_id)) < p.max_users
  )
  from public.plans p
  where p.id = public.restaurant_plan_id(p_restaurant_id);
$$;

revoke all on function public.plan_add_user_status(uuid) from public, anon, authenticated;
grant execute on function public.plan_add_user_status(uuid) to service_role;

-- Un cambio de plan solo lo hace el superadministrador y no puede dejar
-- el local por encima de sus límites. El superadministrador no cuenta
-- como usuario del equipo.
create or replace function public.enforce_plan_change_limits()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_max_users int;
  v_max_locales int;
  v_users int;
  v_locales int;
begin
  if tg_op = 'UPDATE' and old.plan_id = new.plan_id then return new; end if;
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if coalesce(current_setting('app.bypass_plan_limits', true), '') = '1' then return new; end if;

  -- Solo el superadministrador cambia planes. create_restaurant asigna el
  -- plan de prueba interno con app.plan_change_allowed.
  if not (
    public.is_platform_admin()
    or coalesce(current_setting('app.plan_change_allowed', true), '') = '1'
  ) then
    raise exception 'Solo el administrador de la plataforma puede cambiar el plan';
  end if;

  select max_users, max_locales into v_max_users, v_max_locales
  from public.plans where id = new.plan_id;
  if not found then return new; end if;

  if v_max_users is not null then
    select count(*) into v_users
    from public.memberships m
    where m.restaurant_id = new.restaurant_id and m.active
      and not public.is_platform_admin_user(m.user_id);
    if v_users > v_max_users then
      raise exception 'El plan % permite hasta % usuarios y este local tiene %. Quita usuarios antes de cambiar de plan.', new.plan_id, v_max_users, v_users;
    end if;
  end if;

  if v_max_locales is not null then
    select max(n) into v_locales from (
      select count(*)::int as n
      from public.memberships m2
      where m2.active and m2.role in ('owner', 'admin')
        and not public.is_platform_admin_user(m2.user_id)
        and m2.user_id in (
          select m3.user_id from public.memberships m3
          where m3.restaurant_id = new.restaurant_id and m3.active and m3.role in ('owner', 'admin')
        )
      group by m2.user_id
    ) s;
    if v_locales is not null and v_locales > v_max_locales then
      raise exception 'El plan % permite hasta % locales y esta cuenta administra %. Elimina locales antes de cambiar de plan.', new.plan_id, v_max_locales, v_locales;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_subscription_plan_limits on public.subscriptions;
create trigger trg_subscription_plan_limits
before insert or update of plan_id on public.subscriptions
for each row execute function public.enforce_plan_change_limits();

-- 12) El plan del local lo controla solo el superadministrador.
--     (Sustituye la versión de platform-admin.sql.)
create or replace function public.protect_restaurant_plan_fields()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if (new.plan is distinct from old.plan or new.commission_rate is distinct from old.commission_rate)
     and not public.is_platform_admin() then
    raise exception 'Solo el administrador de la plataforma puede cambiar el plan';
  end if;
  return new;
end;
$$;

drop policy if exists "subscriptions_update_admin" on public.subscriptions;
create policy "subscriptions_update_admin" on public.subscriptions
for update using (public.is_platform_admin())
with check (public.is_platform_admin());

-- 13) El superadministrador no aparece como usuario del equipo.
--     Devuelve los userId de miembros que son superadministradores del
--     local, solo si quien pregunta pertenece a ese local.
create or replace function public.platform_admin_member_ids(p_restaurant_id uuid)
returns uuid[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(m.user_id), '{}'::uuid[])
  from public.memberships m
  where m.restaurant_id = p_restaurant_id
    and m.active
    and (public.is_platform_admin() or public.is_member(p_restaurant_id))
    and public.is_platform_admin_user(m.user_id);
$$;

grant execute on function public.platform_admin_member_ids(uuid) to authenticated;

notify pgrst, 'reload schema';
