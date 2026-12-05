-- =============================================================================
-- ROLLBACK for 20261205_rider_verification_photos.sql
-- STATUS: NOT APPLIED (only run if the owner asks to undo the rider verification change).
-- Restores the exact previous orders_guard (md5 of prosrc 351f04ab5edd8c5f75e01e4aca1cb53a),
-- then removes the policies, trigger, function and table. The bucket is removed only if empty.
-- Note: the Supabase editor connector here auto-declines DROP statements, so the owner runs this.
-- =============================================================================
create or replace function public.orders_guard()
returns trigger
language plpgsql
set search_path = public
as $$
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
$$;

drop function if exists public.rider_profile_complete(uuid);
drop policy if exists "rider uploads own passport photo" on storage.objects;
drop policy if exists "rider reads own passport photo" on storage.objects;
drop policy if exists "admin reads passport photos" on storage.objects;
drop trigger if exists rider_documents_guard on public.rider_documents;
drop function if exists public.rider_documents_guard();
drop table if exists public.rider_documents;  -- removes the submitted/missing records
delete from storage.buckets where id = 'rider-documents'
  and not exists (select 1 from storage.objects where bucket_id = 'rider-documents');
