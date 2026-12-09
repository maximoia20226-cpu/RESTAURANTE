create extension if not exists pg_net with schema extensions;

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

alter table public.push_subscriptions enable row level security;
alter table public.push_notification_events enable row level security;
alter table public.push_notification_deliveries enable row level security;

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

revoke all on public.push_notification_events, public.push_notification_deliveries
  from public, anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions, public.push_notification_events, public.push_notification_deliveries
  to service_role;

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
