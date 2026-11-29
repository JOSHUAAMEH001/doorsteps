-- =============================================================================
-- Push / notification text without customer addresses (audit finding PRIV-01, push part)
-- STATUS: APPLIED to production 2026-11-29 (owner approved: "APPROVE BOTH migration").
--         Rollback-tested before applying and verified after applying (never-committed transactions).
--
-- Problem: notify_order_event put the customer's delivery address into two messages that are
-- sent as Web Push to riders (shown on lock screens):
--   * "New delivery request" broadcast to every rider when a restaurant accepts an order
--   * "New delivery <code>" to a rider an admin assigned
-- CLAUDE.md: no private data in push messages.
--
-- Change: only those two message bodies. They now carry the order code, the restaurant
-- (pickup) name and generic wording; riders open DOORS for the details. Everything else in the
-- function (who is notified, when, the error isolation) is unchanged. No other notification
-- contains an address or personal data (notify_new_order has none).
-- The rider's order view in the app is NOT changed in this stage.
-- Existing notification rows are not rewritten.
--
-- Built from the live definition (md5 of pg_get_functiondef, 2026-11-29):
--   notify_order_event  71b0f50f01eb82f08e1721c983c2ac5f
-- Changed lines are marked "CHANGED (PRIV-01)".
--
-- Rollback: re-create the function with the two previous message bodies
-- ('Pick up from <restaurant> and deliver to <delivery address>...').
-- =============================================================================

create or replace function public.notify_order_event()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  code text := coalesce(new.order_code, 'your order');
  vname text;
  money text := '₦' || to_char(coalesce(new.total, 0), 'FM999,999,990');
  visible_now boolean := new.payment_method = 'cash' or new.payment_status = 'paid';
  visible_before boolean := old.payment_method = 'cash' or old.payment_status = 'paid';
begin
  begin
    select v.name into vname from public.vendors v where v.id = new.vendor_id;
    vname := coalesce(nullif(btrim(vname), ''), 'the restaurant');
    if visible_now and not visible_before and new.status = 'pending' then
      perform public.add_notification(new.user_id, 'Payment confirmed',
        'We''ve received your payment for ' || code || ' and sent your order to ' || vname || '.', new.id, '/?open=orders');
      perform public.add_vendor_notification(new.vendor_id, 'New order ' || code, money || ' · Open DOORS to accept it.', new.id);
    end if;
    if new.status is distinct from old.status then
      if new.status = 'confirmed' then
        perform public.add_notification(new.user_id, vname || ' accepted your order', 'Order ' || code || ' is being prepared.', new.id, '/?open=orders');
        perform public.add_admin_notification(vname || ' accepted ' || code, 'Waiting for a rider.', new.id);
        if new.rider_id is null then
          -- CHANGED (PRIV-01): no delivery address in the message.
          perform public.add_rider_broadcast('New delivery request',
            'Order ' || code || ': pick up from ' || vname || '. Open DOORS to see the details and accept it.', new.id);
        end if;
      elsif new.status = 'assigned' then
        perform public.add_notification(new.user_id, 'A rider is on the way to ' || vname, 'Your rider will pick up ' || code || ' soon.', new.id, '/?open=orders');
      elsif new.status = 'picked_up' then
        perform public.add_notification(new.user_id, 'Your order is on the way', 'Your rider has picked up ' || code || ' from ' || vname || '.', new.id, '/?open=orders');
      elsif new.status = 'delivered' then
        perform public.add_notification(new.user_id, 'Order delivered', code || ' has been delivered. Enjoy!', new.id, '/?open=orders');
      elsif new.status = 'cancelled' then
        perform public.add_notification(new.user_id, 'Order ' || code || ' was cancelled', 'Call or WhatsApp DOORS if you have any questions.', new.id, '/?open=orders');
        perform public.add_admin_notification('Order ' || code || ' cancelled', vname, new.id);
      end if;
    end if;
    -- Given a delivery by someone else (an admin). Riders who accept a request themselves aren't notified.
    if new.rider_id is not null and new.rider_id is distinct from old.rider_id and auth.uid() is distinct from new.rider_id then
      -- CHANGED (PRIV-01): no delivery address in the message.
      perform public.add_notification(new.rider_id, 'New delivery ' || code,
        'Pick up from ' || vname || '. Open DOORS for the delivery details.', new.id, '/');
    end if;
  exception when others then
    raise warning 'notify_order_event failed for order %: %', new.id, sqlerrm;
  end;
  return null;
end;
$function$;
