-- APPLIED 2026-12-06 (owner: admin must see riders who are online; rider photos visible to everyone on an order)
-- Additive only. Down: drop the two functions, then the two columns.
alter table public.profiles
  add column if not exists is_online boolean not null default false,
  add column if not exists online_seen_at timestamptz;

-- A rider reports their own status (on change, then about once a minute while online).
create or replace function public.rider_set_online(p_online boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Please sign in.';
  end if;
  update public.profiles
     set is_online = coalesce(p_online, false),
         online_seen_at = now()
   where id = auth.uid() and role = 'rider';
end;
$$;
revoke all on function public.rider_set_online(boolean) from public, anon;
grant execute on function public.rider_set_online(boolean) to authenticated;

-- Name and photo of the rider on each order the caller may see (own order, own store's order, admin, or the rider).
create or replace function public.order_rider_cards(p_orders uuid[])
returns table(order_id uuid, rider_id uuid, full_name text, avatar_url text)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, o.rider_id, nullif(btrim(p.full_name), ''), p.avatar_url
    from public.orders o
    join public.profiles p on p.id = o.rider_id
   where o.id = any(coalesce(p_orders, '{}'::uuid[]))
     and o.rider_id is not null
     and o.status in ('assigned', 'picked_up', 'delivered')
     and auth.uid() is not null
     and (o.user_id = auth.uid()
          or o.rider_id = auth.uid()
          or public.is_admin()
          or exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'vendor' and me.vendor_id is not null and me.vendor_id = o.vendor_id))
   limit 200;
$$;
revoke all on function public.order_rider_cards(uuid[]) from public, anon;
grant execute on function public.order_rider_cards(uuid[]) to authenticated;
