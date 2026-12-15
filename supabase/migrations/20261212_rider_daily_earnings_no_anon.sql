-- APPLIED 2026-12-11 (security audit). Signed-out visitors never need rider earnings.
-- The view already runs with the caller's rights (security_invoker), so this only removes the grant.
revoke select on public.rider_daily_earnings from anon;
