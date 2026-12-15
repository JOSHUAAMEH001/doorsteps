-- APPLIED 2026-12-12. A vendor can read their own store row even while it is not public yet.
create policy "vendor reads own vendor" on public.vendors
  for select to authenticated
  using (my_role() = 'vendor' and id = my_vendor_id());
