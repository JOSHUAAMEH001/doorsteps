-- =============================================================================
-- Vendors can delete their own unused draft products
-- STATUS: NOT APPLIED. Waiting for the owner's approval.
--         The app already calls it. Until it is applied, the app says "removing drafts
--         isn't switched on yet" and deletes nothing.
--
-- Why
--   A vendor who removes a store category (e.g. a restaurant removing "Groceries") can
--   remove the library drafts they never used. Vendors have no DELETE policy on
--   menu_items, and this change does NOT add one (RLS is not widened). Instead, one narrow
--   function deletes only rows that meet ALL of these:
--     - belong to the caller's own store (profiles.role = 'vendor', vendor_id = my_vendor_id())
--     - are hidden from customers (is_available = false)
--     - have no price (price = 0), i.e. an untouched draft that was never sold
--     - are not referenced by any order_items row (order history is never touched; the
--       check runs as the function owner because vendors can't see every order's items)
--   It is capped at 1000 ids per call and returns how many rows it deleted.
--   Library photos are shared files and are not deleted.
--
-- Rollback (owner runs it; the Supabase connector refuses DROP statements):
--   drop function if exists public.vendor_delete_unused_drafts(uuid[]);
--   (Rows already deleted are not restored. They were unpriced, hidden drafts with no orders.)
--
-- Test plan (in a transaction that is rolled back, as the owner prefers):
--   begin;
--   set local role authenticated;
--   select set_config('request.jwt.claims', '{"sub":"<vendor user id>","role":"authenticated"}', true);
--   select public.vendor_delete_unused_drafts(array['<own draft id>', '<own live id>', '<other vendor draft id>']::uuid[]);
--   -- expect 1 (only the caller's own unpriced hidden draft)
--   rollback;
-- =============================================================================

create or replace function public.vendor_delete_unused_drafts(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vendor uuid;
  v_count integer;
begin
  if auth.uid() is null or public.my_role() is distinct from 'vendor' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_vendor := public.my_vendor_id();
  if v_vendor is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then
    return 0;
  end if;
  if cardinality(p_ids) > 1000 then
    raise exception 'too many items' using errcode = '22023';
  end if;

  with gone as (
    delete from public.menu_items m
    where m.id = any (p_ids)
      and m.vendor_id = v_vendor
      and m.is_available = false
      and m.price = 0
      and not exists (select 1 from public.order_items oi where oi.menu_item_id = m.id)
    returning 1
  )
  select count(*)::integer into v_count from gone;

  return v_count;
end;
$$;

revoke all on function public.vendor_delete_unused_drafts(uuid[]) from public, anon;
grant execute on function public.vendor_delete_unused_drafts(uuid[]) to authenticated;

comment on function public.vendor_delete_unused_drafts(uuid[]) is
  'Vendor deletes own hidden, unpriced, never-ordered menu items. Returns rows deleted.';
