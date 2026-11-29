-- =============================================================================
-- Order price integrity (audit finding DB-01)
-- STATUS: APPLIED to production 2026-11-29 (owner approved: "APPROVE BOTH migration").
--         Rollback-tested before applying, and verified again after applying, each time
--         inside a transaction that was never committed (results in PR #45).
--
-- Problem (audit 2026-11-29):
--   * A signed-in customer can INSERT into public.orders directly through the REST API
--     (policy "Users can place their own orders" only checks user_id = auth.uid()), and
--     orders_guard does not control subtotal, total or delivery_fee on INSERT.
--   * orders.delivery_fee has no ">= 0" check.
--   * order_items can be added to an order at any status (even after it was accepted).
--
-- Change (additive: no policy is changed, RLS is untouched, no data is changed):
--   1. orders_guard, customer INSERT: delivery_fee := current_delivery_fee(), subtotal := 0,
--      total := delivery_fee. The real subtotal/total are then written by order_items_recalc
--      (AFTER INSERT on order_items, runs as the owner) from the items, whose name and price
--      order_items_guard copies from the menu.
--      Trigger order (same event fires alphabetically): orders_guard -> orders_rider_earning,
--      so the rider's 70% is computed from the forced fee.
--   2. order_items_guard, customer insert: the parent order must exist, be 'pending' and have
--      a vendor, and the menu item must belong to that vendor. The parent order row is locked
--      (FOR UPDATE) so a restaurant can't accept it halfway through an item insert.
--   3. CHECK orders.delivery_fee >= 0. Existing rows pass (2026-11-29: 0 negative, 0 null).
--
-- Unchanged on purpose:
--   * Admins and server-side paths (no signed-in user, or not an API role) skip the new
--     rules exactly as they skip orders_guard today.
--   * public.place_order (SECURITY INVOKER) is not modified. It already inserts
--     subtotal 0, delivery_fee = current_delivery_fee(), total = fee, then the items, so it
--     produces exactly the same rows as before.
--   * Vendor and rider status updates (orders_guard UPDATE branch) are byte-for-byte the same.
--
-- Built from the live definitions (md5 of pg_get_functiondef, 2026-11-29):
--   orders_guard       b6f36e4e82564f3615dce1805d59c2cb
--   order_items_guard  abfb771df0cd0217feffba820181a865
-- New lines are marked "NEW (DB-01)".
--
-- Rollback: re-create both functions without the lines marked "NEW (DB-01)" (that is their
-- previous definition) and remove the CHECK constraint orders_delivery_fee_nonnegative.
-- =============================================================================

create or replace function public.orders_guard()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
declare r text;
begin
  if auth.uid() is null or current_user not in ('authenticated', 'anon') or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if not public.can_place_orders() then
      raise exception 'DOORS has not launched yet. Ordering opens soon.';
    end if;
    new.status := 'pending';
    new.rider_id := null;
    new.delivered_at := null;
    new.user_id := auth.uid();
    new.payment_status := 'unpaid';
    new.payment_reference := null;
    new.paid_at := null;
    new.amount_paid := null;
    -- NEW (DB-01): money never comes from the client. The fee is the current DOORS fee, and
    -- subtotal/total start from it; order_items_recalc adds the items as they are inserted.
    new.delivery_fee := public.current_delivery_fee();
    new.subtotal := 0;
    new.total := new.delivery_fee;
    return new;
  end if;

  r := public.my_role();

  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.vendor_id is distinct from old.vendor_id
     or new.order_code is distinct from old.order_code
     or new.created_at is distinct from old.created_at
     or new.customer_name is distinct from old.customer_name
     or new.phone is distinct from old.phone
     or new.pickup_location is distinct from old.pickup_location
     or new.dropoff_location is distinct from old.dropoff_location
     or new.item_description is distinct from old.item_description
     or new.subtotal is distinct from old.subtotal
     or new.delivery_fee is distinct from old.delivery_fee
     or new.total is distinct from old.total
     or new.payment_method is distinct from old.payment_method
     or new.payment_status is distinct from old.payment_status
     or new.payment_reference is distinct from old.payment_reference
     or new.paid_at is distinct from old.paid_at
     or new.amount_paid is distinct from old.amount_paid
     or new.dropoff_lat is distinct from old.dropoff_lat
     or new.dropoff_lng is distinct from old.dropoff_lng
     or new.dropoff_note is distinct from old.dropoff_note then
    raise exception 'You can only change the order status.';
  end if;

  if new.delivered_at is distinct from old.delivered_at and new.status <> 'delivered' then
    raise exception 'Delivery time can only be set when an order is delivered.';
  end if;

  if r = 'vendor' then
    if new.rider_id is distinct from old.rider_id then
      raise exception 'Vendors cannot assign riders.';
    end if;
    if new.status is distinct from old.status and new.status not in ('confirmed', 'cancelled') then
      raise exception 'Vendors can only confirm or cancel orders.';
    end if;
  elsif r = 'rider' then
    if new.rider_id is distinct from old.rider_id
       and not (old.rider_id is null and new.rider_id = auth.uid()) then
      raise exception 'Riders can only accept an order for themselves.';
    end if;
    if new.status is distinct from old.status and new.status not in ('assigned', 'picked_up', 'delivered') then
      raise exception 'Riders can only mark orders assigned, picked up or delivered.';
    end if;
  else
    raise exception 'Not allowed to change this order.';
  end if;

  return new;
end;
$function$;

create or replace function public.order_items_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  m record;
  parent record; -- NEW (DB-01)
begin
  if new.menu_item_id is null then
    raise exception 'Each item must come from the menu.';
  end if;
  if new.quantity > 50 then
    raise exception 'Quantity is too large.';
  end if;

  select name, price, is_available, vendor_id into m from public.menu_items where id = new.menu_item_id;
  if not found or m.is_available is not true then
    raise exception 'This item is no longer available.';
  end if;

  if exists (select 1 from public.orders o where o.id = new.order_id and o.vendor_id is not null and o.vendor_id <> m.vendor_id) then
    raise exception 'This item does not belong to the selected restaurant.';
  end if;

  -- NEW (DB-01): a signed-in customer can only add items while the order is still pending, and
  -- only from the order's own restaurant. Admins and server-side jobs (no signed-in user) are
  -- not affected, the same as orders_guard. The row lock stops a restaurant accepting the
  -- order halfway through an item insert.
  if auth.uid() is not null and not public.is_admin() then
    select status, vendor_id into parent from public.orders where id = new.order_id for update;
    if not found then
      raise exception 'Order not found.';
    end if;
    if parent.status <> 'pending' then
      raise exception 'Items can only be added before the restaurant accepts the order.';
    end if;
    if parent.vendor_id is null or parent.vendor_id <> m.vendor_id then
      raise exception 'This item does not belong to the selected restaurant.';
    end if;
  end if;

  new.item_name := m.name;
  new.unit_price := m.price;
  return new;
end;
$function$;

-- NEW (DB-01): a delivery fee can never be negative.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_delivery_fee_nonnegative' and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders add constraint orders_delivery_fee_nonnegative check (delivery_fee >= 0);
  end if;
end
$$;
