-- ============================================================
-- Superadministrador de plataforma
-- Ejecutar una vez en Supabase -> SQL Editor (después de
-- restore-multilocal-owner.sql).
--
-- Capas:
--   1. Propietario/administrador de un local: gestiona su local,
--      puede tener varios locales y cambiar su plan.
--   2. Superadministrador de plataforma (platform_admin_emails):
--      ve y gestiona todos los locales.
--
-- La tabla solo se puede modificar desde SQL Editor o desde las
-- funciones de gestión incluidas aquí. El navegador no escribe
-- directamente en ella.
-- ============================================================

-- 1) Lista de superadministradores por correo.
create table if not exists public.platform_admin_emails (
  email text primary key,
  created_at timestamptz not null default now(),
  constraint platform_admin_emails_normalized check (email = lower(trim(email)))
);

alter table public.platform_admin_emails enable row level security;
revoke all on public.platform_admin_emails from anon, authenticated;

-- 2) Detección del superadministrador de la sesión actual.
create or replace function public.is_platform_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.platform_admin_emails a
      where a.email = lower(coalesce(
        nullif(trim(auth.jwt() ->> 'email'), ''),
        (select u.email from auth.users u where u.id = auth.uid()),
        ''
      ))
    );
$$;

create or replace function public.is_platform_admin_user(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from auth.users u
    join public.platform_admin_emails a on a.email = lower(u.email)
    where u.id = p_user_id
  );
$$;

revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;
revoke all on function public.is_platform_admin_user(uuid) from public, anon, authenticated;

-- 3) Superadministrador inicial.
insert into public.platform_admin_emails (email)
values ('vladimir.garcia87@gmail.com')
on conflict (email) do nothing;

-- 4) El superadministrador cuenta como miembro y como owner de todo local.
--    Los propietarios/administradores de cada local conservan su acceso.
create or replace function public.is_member(p_restaurant_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_platform_admin()
    or exists (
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
  select public.is_platform_admin()
    or exists (
      select 1 from public.memberships m
      where m.restaurant_id = p_restaurant_id
        and m.user_id = auth.uid()
        and m.active = true
        and m.role = any(p_roles)
    );
$$;

-- 5) Perfiles visibles para el superadministrador (para listar equipos).
drop policy if exists "profiles_select_platform_admin" on public.profiles;
create policy "profiles_select_platform_admin" on public.profiles
for select using (public.is_platform_admin());

-- 6) Crear locales: superadministrador o propietario/administrador.
create or replace function public.create_restaurant(p_name text, p_slug text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_slug text;
  v_name text;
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

-- 7) Plan y comisión: superadministrador o propietario/administrador del local.
create or replace function public.protect_restaurant_plan_fields()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if (new.plan is distinct from old.plan or new.commission_rate is distinct from old.commission_rate)
     and not (public.is_platform_admin() or public.has_role(new.id, array['owner', 'admin'])) then
    raise exception 'Solo un propietario, administrador o superadministrador puede cambiar el plan';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_restaurants_protect_plan on public.restaurants;
create trigger trg_restaurants_protect_plan
before update on public.restaurants
for each row execute function public.protect_restaurant_plan_fields();

-- 8) Un administrador de local no puede tocar el acceso del superadministrador.
create or replace function public.protect_platform_admin_membership()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_target_user uuid;
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  v_target_user := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  if public.is_platform_admin_user(v_target_user) and not public.is_platform_admin() then
    raise exception 'Solo el superadministrador puede modificar su propio acceso';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists trg_protect_platform_admin_membership on public.memberships;
create trigger trg_protect_platform_admin_membership
before update or delete on public.memberships
for each row execute function public.protect_platform_admin_membership();

-- 9) Membresías: superadministrador ilimitado; propietarios multi-local;
--    el personal sigue limitado a un solo local.
create or replace function public.prevent_cross_restaurant_membership()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.active
     and not public.is_platform_admin_user(new.user_id)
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

-- 10) Gestión de superadministradores (solo desde la propia plataforma).
create or replace function public.platform_admin_list()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_platform_admin() then raise exception 'No autorizado'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('email', a.email, 'createdAt', a.created_at) order by a.created_at)
    from public.platform_admin_emails a
  ), '[]'::jsonb);
end;
$$;

create or replace function public.platform_admin_add(p_email text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_email text;
begin
  if not public.is_platform_admin() then raise exception 'No autorizado'; end if;
  v_email := lower(trim(coalesce(p_email, '')));
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Correo inválido';
  end if;
  if not exists (select 1 from auth.users u where lower(u.email) = v_email) then
    raise exception 'Ese correo no tiene una cuenta registrada';
  end if;
  insert into public.platform_admin_emails (email) values (v_email)
  on conflict (email) do nothing;
  perform public.log_security_event('platform_admin_added', null, auth.uid(), jsonb_build_object('email', v_email));
  return jsonb_build_object('email', v_email);
end;
$$;

create or replace function public.platform_admin_remove(p_email text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_email text;
  v_self text;
begin
  if not public.is_platform_admin() then raise exception 'No autorizado'; end if;
  v_email := lower(trim(coalesce(p_email, '')));
  select lower(u.email) into v_self from auth.users u where u.id = auth.uid();
  if v_email = v_self then raise exception 'No puedes quitarte a ti mismo el acceso de superadministrador'; end if;
  if (select count(*) from public.platform_admin_emails) <= 1 then
    raise exception 'Debe quedar al menos un superadministrador';
  end if;
  delete from public.platform_admin_emails where email = v_email;
  perform public.log_security_event('platform_admin_removed', null, auth.uid(), jsonb_build_object('email', v_email));
  return jsonb_build_object('email', v_email);
end;
$$;

grant execute on function public.platform_admin_list() to authenticated;
grant execute on function public.platform_admin_add(text) to authenticated;
grant execute on function public.platform_admin_remove(text) to authenticated;

-- 11) Eliminación de locales (solo superadministrador).
--     Borra en cascada carta, mesas, pedidos, equipo y suscripción.
drop policy if exists "restaurants_delete_platform_admin" on public.restaurants;
create policy "restaurants_delete_platform_admin" on public.restaurants
for delete using (public.is_platform_admin());

-- Permite el borrado en cascada de membresías durante la eliminación
-- de un local, sin abrir la puerta a borrar al último propietario.
create or replace function public.protect_membership_delete()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return old; end if;
  if coalesce(current_setting('app.deleting_restaurant', true), '') = old.restaurant_id::text then
    return old;
  end if;
  if old.role = 'owner' then
    if not exists (
      select 1 from public.memberships m
      where m.restaurant_id = old.restaurant_id and m.role = 'owner' and m.active = true and m.id <> old.id
    ) then raise exception 'Debe quedar al menos un propietario activo'; end if;
  end if;
  return old;
end;
$$;

create or replace function public.delete_restaurant(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_name text;
  v_total int;
begin
  if not public.is_platform_admin() then
    raise exception 'Solo el superadministrador puede eliminar locales';
  end if;
  if not public.check_rate_limit('delete_restaurant:' || auth.uid()::text, 10, 3600) then
    raise exception 'Demasiadas solicitudes. Intenta más tarde.';
  end if;
  select name into v_name from public.restaurants where id = p_id;
  if v_name is null then raise exception 'El local no existe'; end if;
  select count(*) into v_total from public.restaurants;
  if v_total <= 1 then
    raise exception 'No puedes eliminar el último local de la plataforma';
  end if;

  perform set_config('app.deleting_restaurant', p_id::text, true);
  delete from public.restaurants where id = p_id;
  perform set_config('app.deleting_restaurant', '', true);

  perform public.log_security_event(
    'restaurant_deleted', null, auth.uid(),
    jsonb_build_object('restaurant_id', p_id, 'name', v_name)
  );
  return jsonb_build_object('id', p_id, 'name', v_name);
end;
$$;

grant execute on function public.delete_restaurant(uuid) to authenticated;

notify pgrst, 'reload schema';
