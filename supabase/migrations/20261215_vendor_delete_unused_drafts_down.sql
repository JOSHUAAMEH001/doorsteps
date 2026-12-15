-- Rollback for 20261215_vendor_delete_unused_drafts.sql
-- STATUS: NOT APPLIED (only run if the forward migration was applied and must be undone).
-- The owner runs this; the Supabase connector refuses DROP statements.
-- Deleted drafts are not restored (they were hidden, unpriced and never ordered).
drop function if exists public.vendor_delete_unused_drafts(uuid[]);
