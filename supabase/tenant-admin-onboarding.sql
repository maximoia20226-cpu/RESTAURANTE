-- ⚠️ HISTÓRICO: no aplicar tal cual sobre una base que ya tiene
-- platform-admin.sql. Este archivo restringe multi-local y plan al
-- superadministrador, mientras que la versión vigente también los
-- permite a propietarios/administradores de cada local.
-- Orden correcto en una base nueva:
--   1) schema.sql
--   2) restore-multilocal-owner.sql
--   3) platform-admin.sql
--   4) plan-limits.sql

-- Platform-level administration and isolated owner onboarding.
create table if not exists public.platform_admin_emails (
  email text primary key,
  created_at timestamptz not null default now(),
  constraint platform_admin_emails_normalized check (email = lower(trim(email)))
);

alter table public.platform_admin_emails enable row level security;
revoke all on public.platform_admin_emails from anon, authenticated;

insert into public.platform_admin_emails (email)
values ('vladimir.garcia87@gmail.com')
on conflict (email) do nothing;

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

create table if not exists public.restaurant_access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  restaurant_name text not null,
  requested_slug text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  restaurant_id uuid references public.restaurants(id) on delete set null,
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references public.profiles(id)
);

create unique index if not exists restaurant_access_requests_one_pending_per_user
  on public.restaurant_access_requests(user_id) where status = 'pending';

alter table public.restaurant_access_requests enable row level security;
revoke insert, update, delete on public.restaurant_access_requests from anon, authenticated;
grant select on public.restaurant_access_requests to authenticated;

drop policy if exists "restaurant_requests_select_owner_or_platform" on public.restaurant_access_requests;
create policy "restaurant_requests_select_owner_or_platform"
on public.restaurant_access_requests for select to authenticated
using (user_id = auth.uid() or public.is_platform_admin());

drop policy if exists "restaurants_select_member" on public.restaurants;
create policy "restaurants_select_member" on public.restaurants
for select using (public.is_member(id));

drop policy if exists "profiles_select_self_or_colleague" on public.profiles;
create policy "profiles_select_self_or_colleague" on public.profiles
for select using (
  public.is_platform_admin()
  or id = auth.uid()
  or exists (
    select 1 from public.memberships mine
    join public.memberships theirs on theirs.restaurant_id = mine.restaurant_id
    where mine.user_id = auth.uid() and mine.active and theirs.user_id = profiles.id and theirs.active
  )
);

drop policy if exists "memberships_select" on public.memberships;
create policy "memberships_select" on public.memberships
for select using (
  user_id = auth.uid()
  or public.is_platform_admin()
  or public.has_role(restaurant_id, array['owner','admin'])
);

drop policy if exists "subscriptions_update_admin" on public.subscriptions;
create policy "subscriptions_update_admin" on public.subscriptions
for update using (public.is_platform_admin())
with check (public.is_platform_admin());

-- Solo el superadministrador puede cambiar plan o comisión de un local.
create or replace function public.protect_restaurant_plan_fields()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if (new.plan is distinct from old.plan or new.commission_rate is distinct from old.commission_rate)
     and not public.is_platform_admin() then
    raise exception 'Solo el superadministrador puede cambiar el plan del local';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_restaurants_protect_plan on public.restaurants;
create trigger trg_restaurants_protect_plan
before update on public.restaurants
for each row execute function public.protect_restaurant_plan_fields();

-- Un administrador/propietario de local no puede degradar ni remover al superadministrador.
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
     ) then
    raise exception 'Cada usuario solo puede tener acceso a un local. Usa un correo distinto para cada restaurante.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_cross_restaurant_membership on public.memberships;
create trigger trg_prevent_cross_restaurant_membership
before insert or update of restaurant_id, user_id, active on public.memberships
for each row execute function public.prevent_cross_restaurant_membership();

do $$
begin
  if exists (
    select m.user_id
    from public.memberships m
    where m.active and not public.is_platform_admin_user(m.user_id)
    group by m.user_id
    having count(distinct m.restaurant_id) > 1
  ) then
    raise exception 'Hay cuentas activas asignadas a varios locales. Revise las membresías antes de habilitar el aislamiento.';
  end if;
end;
$$;

create or replace function public.request_restaurant_access(p_name text, p_slug text default null)
returns public.restaurant_access_requests
language plpgsql security definer set search_path = public
as $$
declare
  v_request public.restaurant_access_requests;
  v_name text;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
  if public.is_platform_admin() then raise exception 'El superadministrador no necesita solicitar acceso'; end if;
  if exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.active) then
    raise exception 'Esta cuenta ya pertenece a un local. Usa otro correo para registrar otro restaurante.';
  end if;

  select * into v_request from public.restaurant_access_requests
  where user_id = auth.uid() and status = 'pending'
  order by created_at desc limit 1;
  if found then return v_request; end if;

  v_name := trim(coalesce(p_name, ''));
  if length(v_name) < 2 or length(v_name) > 120 then raise exception 'Nombre del restaurante inválido'; end if;
  if not public.check_rate_limit('restaurant_access_request:' || auth.uid()::text, 3, 86400) then
    raise exception 'Ya se alcanzó el límite de solicitudes. Intenta más tarde.';
  end if;

  insert into public.restaurant_access_requests (user_id, restaurant_name, requested_slug)
  values (
    auth.uid(),
    v_name,
    nullif(left(trim(coalesce(p_slug, '')), 80), '')
  )
  returning * into v_request;

  return v_request;
end;
$$;

create or replace function public.approve_restaurant_access_request(p_request_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_request public.restaurant_access_requests;
  v_restaurant_id uuid;
  v_name text;
  v_slug text;
begin
  if not public.is_platform_admin() then raise exception 'No autorizado'; end if;

  select * into v_request
  from public.restaurant_access_requests
  where id = p_request_id and status = 'pending'
  for update;
  if not found then raise exception 'La solicitud no existe o ya fue procesada'; end if;

  if exists (select 1 from public.memberships m where m.user_id = v_request.user_id and m.active) then
    raise exception 'El solicitante ya tiene acceso a un local';
  end if;

  v_name := trim(v_request.restaurant_name);
  v_slug := lower(regexp_replace(coalesce(nullif(trim(v_request.requested_slug), ''), v_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  if length(v_slug) < 2 or length(v_slug) > 60 then
    v_slug := lower(regexp_replace(v_name, '[^a-zA-Z0-9]+', '-', 'g'));
    v_slug := trim(both '-' from v_slug);
  end if;
  if exists (select 1 from public.restaurants r where r.slug = v_slug) then
    v_slug := v_slug || '-' || substr(gen_random_uuid()::text, 1, 4);
  end if;

  insert into public.restaurants (name, slug, settings)
  values (v_name, v_slug, jsonb_build_object('tip_options', jsonb_build_array(0,10,15,20)))
  returning id into v_restaurant_id;

  insert into public.memberships (restaurant_id, user_id, role)
  values (v_restaurant_id, v_request.user_id, 'owner');
  insert into public.subscriptions (restaurant_id, plan_id, status)
  values (v_restaurant_id, 'pro', 'trialing');
  insert into public.categories (restaurant_id, name, sort_order)
  values (v_restaurant_id, 'Entradas', 1), (v_restaurant_id, 'Principales', 2),
         (v_restaurant_id, 'Bebidas', 3), (v_restaurant_id, 'Postres', 4);
  insert into public.restaurant_tables (restaurant_id, number, name, seats)
  select v_restaurant_id, n, 'Mesa ' || n, 4 from generate_series(1, 6) n;

  update public.restaurant_access_requests
  set status = 'approved', restaurant_id = v_restaurant_id, handled_at = now(), handled_by = auth.uid()
  where id = v_request.id;

  perform public.log_security_event(
    'restaurant_access_approved', v_restaurant_id, auth.uid(),
    jsonb_build_object('request_id', v_request.id, 'owner_user_id', v_request.user_id, 'slug', v_slug)
  );

  return jsonb_build_object('id', v_restaurant_id, 'slug', v_slug, 'name', v_name);
end;
$$;

create or replace function public.reject_restaurant_access_request(p_request_id uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_platform_admin() then raise exception 'No autorizado'; end if;

  update public.restaurant_access_requests
  set status = 'rejected', handled_at = now(), handled_by = auth.uid()
  where id = p_request_id and status = 'pending';
  if not found then raise exception 'La solicitud no existe o ya fue procesada'; end if;

  perform public.log_security_event(
    'restaurant_access_rejected', null, auth.uid(),
    jsonb_build_object('request_id', p_request_id)
  );
  return true;
end;
$$;

create or replace function public.create_restaurant(p_name text, p_slug text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_slug text;
  v_name text;
begin
  if not public.is_platform_admin() then raise exception 'Solo el superadministrador puede crear locales'; end if;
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

grant execute on function public.request_restaurant_access(text, text) to authenticated;
grant execute on function public.approve_restaurant_access_request(uuid) to authenticated;
grant execute on function public.reject_restaurant_access_request(uuid) to authenticated;
grant execute on function public.create_restaurant(text, text) to authenticated;

comment on table public.platform_admin_emails is
  'Emails with global platform-administrator access. Managed only by database administrators.';
