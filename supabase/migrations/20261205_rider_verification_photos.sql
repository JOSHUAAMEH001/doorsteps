-- =============================================================================
-- Rider verification photos: required profile photo + private passport photograph
-- STATUS: APPLIED 2026-12-06. Needs the owner's approval before it is run on production.
--
-- Additive. Nothing is dropped; no existing row is changed.
--   1. New table public.rider_documents: one row per rider recording that a passport
--      photograph was submitted (path of the file, submitted_at).
--   2. New PRIVATE storage bucket "rider-documents" (public = false, 5 MB, JPEG/PNG/WebP).
--      Files live at rider-documents/<rider id>/passport-<uuid>.jpg.
--   3. RLS: a rider can upload into, and read, only their own folder and their own row;
--      admins can read all of them. Nobody can delete through the API (no DELETE policy).
--   4. public.rider_profile_complete(uuid): profile photo (profiles.avatar_url, existing
--      public "avatars" bucket) AND a passport row. Answers only for yourself or an admin.
--   5. orders_guard: a rider without both cannot ACCEPT a delivery (database-enforced).
--      Everything else in orders_guard is byte-for-byte the production body as of
--      2026-12-05 (md5 of prosrc 351f04ab5edd8c5f75e01e4aca1cb53a).
--
-- Side effects:
--   * The 3 current riders have no profile photo, so after this they cannot accept a
--     delivery until they upload both photos. Admins can still assign deliveries to anyone.
--   * The pending commission proposal also edits orders_guard: whichever is applied second
--     must be rebuilt from the live body.
--
-- Rollback: supabase/migrations/20261205_rider_verification_photos_down.sql
-- (restores the exact previous orders_guard body; the bucket is kept if it has files).
-- =============================================================================

-- 1. Who submitted a passport photograph -------------------------------------------
create table if not exists public.rider_documents (
  rider_id uuid primary key references public.profiles (id) on delete cascade,
  passport_path text not null,
  submitted_at timestamptz not null default now(),
  constraint rider_documents_passport_path_own_folder
    check (passport_path ~ '^[0-9a-f-]{36}/passport-[0-9a-f-]{36}\.(jpg|png|webp)$'
           and split_part(passport_path, '/', 1) = rider_id::text)
);
comment on table public.rider_documents is 'Rider verification: passport photograph on file (private bucket rider-documents). One row per rider.';

alter table public.rider_documents enable row level security;

create policy "rider reads own documents" on public.rider_documents
  for select to authenticated using (rider_id = auth.uid());
create policy "admin reads rider documents" on public.rider_documents
  for select to authenticated using (public.is_admin());
create policy "rider submits own documents" on public.rider_documents
  for insert to authenticated with check (rider_id = auth.uid() and public.my_role() = 'rider');
create policy "rider replaces own documents" on public.rider_documents
  for update to authenticated
  using (rider_id = auth.uid() and public.my_role() = 'rider')
  with check (rider_id = auth.uid() and public.my_role() = 'rider');

-- The file must really exist in the rider's own folder, and the time is set by the server.
create or replace function public.rider_documents_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'rider-documents' and o.name = new.passport_path
  ) then
    raise exception 'Upload your passport photograph from the DOORS app.';
  end if;
  new.submitted_at := now();
  return new;
end;
$$;
revoke all on function public.rider_documents_guard() from public, anon, authenticated;

create or replace trigger rider_documents_guard before insert or update on public.rider_documents
  for each row execute function public.rider_documents_guard();

-- 2. Private bucket + storage policies ------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rider-documents', 'rider-documents', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "rider uploads own passport photo" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'rider-documents'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.my_role() = 'rider');
create policy "rider reads own passport photo" on storage.objects
  for select to authenticated
  using (bucket_id = 'rider-documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "admin reads passport photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'rider-documents' and public.is_admin());
-- No UPDATE / DELETE policies: a replacement is a new file (new name) and the row points to it.

-- 3. Is a rider's profile complete? ------------------------------------------------------
create or replace function public.rider_profile_complete(p_rider uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_rider is distinct from auth.uid() and not public.is_admin() then null
    else exists (select 1 from public.profiles p where p.id = p_rider and p.avatar_url is not null)
     and exists (select 1 from public.rider_documents d where d.rider_id = p_rider)
  end;
$$;
revoke all on function public.rider_profile_complete(uuid) from public, anon;
grant execute on function public.rider_profile_complete(uuid) to authenticated;

-- 4. Riders cannot accept a delivery until both photos are on file -----------------------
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
    -- NEW (RIDER-VERIFY): a rider needs a profile photo and a passport photograph on file
    -- before accepting a delivery. Deliveries they already have are not affected.
    if old.rider_id is null and new.rider_id = auth.uid() and not public.rider_profile_complete(auth.uid()) then
      raise exception 'Add your profile photo and passport photograph before accepting deliveries.';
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
