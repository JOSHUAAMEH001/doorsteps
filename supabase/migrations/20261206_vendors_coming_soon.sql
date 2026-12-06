-- APPLIED 2026-12-06 (owner: only Chika best is live; other real stores show "Coming soon")
-- Adds vendors.coming_soon (default false), sets it for every active store except Chika best,
-- and place_order() refuses coming-soon stores for everyone except admins (admins can still test).
-- To open a store: update public.vendors set coming_soon = false where name = '<store>';
-- The full place_order() body is the version applied in production (see the migration history).
alter table public.vendors add column if not exists coming_soon boolean not null default false;
update public.vendors set coming_soon = true where is_active = true and name <> 'Chika best';
