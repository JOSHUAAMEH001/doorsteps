-- APPLIED 2026-12-08 (owner: "decide everything else"). Additive and reversible: three optional text
-- columns on menu_items (brand, size or variation, SKU) with length checks. Existing rows get NULL.
-- Existing RLS covers them (same row). Used by the vendor product editor and the library import.
alter table public.menu_items
  add column if not exists brand text check (brand is null or length(btrim(brand)) between 1 and 60),
  add column if not exists size text check (size is null or length(btrim(size)) between 1 and 40),
  add column if not exists sku text check (sku is null or length(btrim(sku)) between 1 and 40);
