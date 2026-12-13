-- ============================================================
-- Endurecimiento: permisos de funciones internas y políticas RLS
-- Ejecutar después de performance-tuning.sql.
--
-- Hallazgos de Supabase Advisors:
--  - Funciones SECURITY DEFINER internas ejecutables por anon.
--  - Políticas RLS que re-evalúan auth.uid() por fila.
-- ============================================================

-- 1) Funciones internas (triggers, helpers): no invocables desde el cliente.
do $$
declare
  fn regprocedure;
  internos text[] := array[
    'create_order_internal','set_updated_at','handle_new_user',
    'on_order_created','on_order_status_changed','on_payment_created',
    'dispatch_push_notification','rls_auto_enable',
    'protect_membership_delete','protect_membership_fields','protect_platform_admin_membership',
    'protect_restaurant_plan_fields','protect_restaurant_table_fields',
    'prevent_cross_restaurant_membership',
    'enforce_membership_plan_limit','enforce_plan_change_limits','enforce_product_plan_features',
    'log_security_event','check_rate_limit','account_locale_limit'
  ];
begin
  for fn in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any(internos)
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
  end loop;
end $$;

-- La Edge Function las usa con service_role.
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;
grant execute on function public.log_security_event(text, uuid, uuid, jsonb) to service_role;

-- 2) RPC de personal: nunca ejecutables por anon.
do $$
declare
  fn regprocedure;
  staff text[] := array[
    'create_restaurant','delete_restaurant','open_table','close_table',
    'confirm_qr_order','reject_qr_order','update_order_status','add_payment',
    'apply_order_adjustments','cancel_order','review_mobile_payment',
    'regenerate_table_token','create_staff_order','plan_usage','plan_capabilities',
    'restaurant_sales_summary','restaurant_plan_id',
    'platform_admin_add','platform_admin_list','platform_admin_remove','platform_admin_member_ids'
  ];
begin
  for fn in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any(staff)
  loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end $$;

-- 3) Políticas RLS: envolver auth.uid() en subselect para que se evalúe una vez.
drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self" on public.profiles
for insert to authenticated with check (id = (select auth.uid()));

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
for update using (id = (select auth.uid()));

drop policy if exists "profiles_select_self_or_colleague" on public.profiles;
create policy "profiles_select_self_or_colleague" on public.profiles
for select using (
  (id = (select auth.uid()))
  or exists (
    select 1
    from public.memberships mine
    join public.memberships theirs on theirs.restaurant_id = mine.restaurant_id
    where mine.user_id = (select auth.uid()) and mine.active
      and theirs.user_id = profiles.id and theirs.active
  )
);

drop policy if exists "memberships_select" on public.memberships;
create policy "memberships_select" on public.memberships
for select using (
  user_id = (select auth.uid())
  or public.has_role(restaurant_id, array['owner','admin'])
);

drop policy if exists "push_subscriptions_select_self" on public.push_subscriptions;
create policy "push_subscriptions_select_self" on public.push_subscriptions
for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "push_subscriptions_insert_self" on public.push_subscriptions;
create policy "push_subscriptions_insert_self" on public.push_subscriptions
for insert to authenticated with check (
  user_id = (select auth.uid())
  and role in ('waiter','kitchen')
  and public.has_role(restaurant_id, array[role])
);

drop policy if exists "push_subscriptions_update_self" on public.push_subscriptions;
create policy "push_subscriptions_update_self" on public.push_subscriptions
for update to authenticated using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and role in ('waiter','kitchen')
  and public.has_role(restaurant_id, array[role])
);

drop policy if exists "push_subscriptions_delete_self" on public.push_subscriptions;
create policy "push_subscriptions_delete_self" on public.push_subscriptions
for delete to authenticated using (user_id = (select auth.uid()));

notify pgrst, 'reload schema';
