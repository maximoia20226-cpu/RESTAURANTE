-- ============================================================
-- Restaura multi-local para propietarios y administradores
-- Ejecutar una vez en Supabase -> SQL Editor.
-- No requiere la capa de superadministrador por email.
-- Mantiene el aislamiento del personal (mesero/cajero/cocina).
--
-- ⚠️ Orden: ejecutar antes de platform-admin.sql. Si se reejecuta
-- después, quita el atajo de superadministrador de estas funciones
-- (is_member/has_role lo conservan, pero conviene no hacerlo).
-- ============================================================

-- 1) Crear locales: permitido a propietarios/administradores del local.
create or replace function public.create_restaurant(p_name text, p_slug text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_slug text;
  v_name text;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  if not exists (
    select 1 from public.memberships m
    where m.user_id = auth.uid() and m.active and m.role in ('owner', 'admin')
  ) then
    raise exception 'Solo un propietario o administrador puede crear locales';
  end if;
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

grant execute on function public.create_restaurant(text, text) to authenticated;

-- 2) Plan/comisión: propietario o administrador del propio local.
create or replace function public.protect_restaurant_plan_fields()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if (new.plan is distinct from old.plan or new.commission_rate is distinct from old.commission_rate)
     and not public.has_role(new.id, array['owner', 'admin']) then
    raise exception 'Solo un propietario o administrador puede cambiar el plan del local';
  end if;
  return new;
end;
$$;

-- 3) Suscripciones: el propietario/administrador puede actualizar su plan.
drop policy if exists "subscriptions_update_admin" on public.subscriptions;
create policy "subscriptions_update_admin" on public.subscriptions
for update using (public.has_role(restaurant_id, array['owner', 'admin']))
with check (public.has_role(restaurant_id, array['owner', 'admin']));

-- 4) Membresías: un propietario puede tener varios locales.
--    El personal sigue limitado a un solo local si se activa el trigger.
create or replace function public.prevent_cross_restaurant_membership()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.active
     and exists (
       select 1 from public.memberships m
       where m.user_id = new.user_id
         and m.active
         and m.restaurant_id <> new.restaurant_id
         and (tg_op = 'INSERT' or m.id <> new.id)
     )
     and not (
       new.role = 'owner'
       and exists (
         select 1 from public.memberships m2
         where m2.user_id = new.user_id
           and m2.active
           and m2.role = 'owner'
           and m2.restaurant_id <> new.restaurant_id
           and (tg_op = 'INSERT' or m2.id <> new.id)
       )
     ) then
    raise exception 'Solo un propietario puede administrar varios locales. El personal debe usar un correo por local.';
  end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
