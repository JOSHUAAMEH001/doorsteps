-- =============================================================================
-- Online payment: let place_order accept payment_method 'card'.
-- STATUS: APPLIED 2026-12-11 to production as migration `online_payment_card_method`
-- (owner approved: "Yes"; rollback-tested first, verified after).
--
-- 'card' means "pay online" through the active gateway (Monnify, or Squad), which offers
-- card, bank transfer or USSD on its own page.
--
-- What changes: ONE check inside public.place_order. Before, it refused 'card'
-- ("Card payment isn't available yet"). After, it accepts 'cash', 'transfer' or 'card'.
-- No tables, columns, policies, triggers, grants or rows change. The orders.payment_method
-- check constraint already allows 'card'.
--
-- The earlier draft of this file held a full function body from 2026-11-27. The live body
-- had since gained the vendors.coming_soon check, so that draft was NOT used. This version
-- edits only the one check in the live body and refuses to run if the body has changed
-- (md5 of prosrc before: bdcd0de467c06f8a7ec746e87082bf49, after: 1ea6d642d4256dfd6748c5333e842b2b).
--
-- Why it is safe:
--   * A customer's 'card' order is created unpaid (orders_guard forces payment_status = 'unpaid').
--   * Restaurants cannot see it until payment_status = 'paid' (existing prepaid RLS gate).
--   * Only trusted server code marks it paid, after the gateway's verify API confirms the
--     payment and the amount (lib/payments/monnify-confirm.ts, lib/payments/squad-confirm.ts).
--   * The app only offers "Pay online" once a gateway's keys are set in Vercel.
--
-- Rollback: run this same block with oldl and newl swapped and the md5 guard set to
-- 1ea6d642d4256dfd6748c5333e842b2b.
-- =============================================================================

do $m$
declare
  d text;
  oldl text := $q$if v_method not in ('cash', 'transfer') then
    return jsonb_build_object('ok', false, 'code', 'payment_method', 'error', 'Card payment isn''t available yet. Please choose cash on delivery or bank transfer.');$q$;
  newl text := $q$if v_method not in ('cash', 'transfer', 'card') then
    return jsonb_build_object('ok', false, 'code', 'payment_method', 'error', 'Please choose a payment method: pay online, cash on delivery or bank transfer.');$q$;
begin
  if (select md5(prosrc) from pg_proc where oid = 'public.place_order(jsonb)'::regprocedure) <> 'bdcd0de467c06f8a7ec746e87082bf49' then
    raise exception 'place_order changed since this migration was written; not applied';
  end if;
  d := pg_get_functiondef('public.place_order(jsonb)'::regprocedure);
  if (length(d) - length(replace(d, oldl, ''))) / length(oldl) <> 1 then
    raise exception 'payment-method check not found exactly once; not applied';
  end if;
  execute replace(d, oldl, newl);
end $m$;
