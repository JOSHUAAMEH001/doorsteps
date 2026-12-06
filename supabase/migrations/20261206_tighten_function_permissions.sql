-- APPLIED 2026-12-06 (owner approved; rollback-tested with a real order first)
-- Trigger-only functions can no longer be called through the public API. Triggers still fire.
-- Undo: grant execute on function public.<name>() to anon, authenticated;  (not recommended)
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.order_items_guard() from public, anon, authenticated;
revoke execute on function public.order_items_recalc() from public, anon, authenticated;
alter function public.set_rider_earning() set search_path = public;
