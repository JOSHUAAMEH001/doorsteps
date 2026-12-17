-- Additive product gallery metadata. Existing image_url remains the primary image
-- and existing rows stay in single-image mode without changing customer behavior.
alter table public.menu_items
  add column if not exists image_mode text not null default 'separate'
    check (image_mode in ('collage', 'separate')),
  add column if not exists additional_image_url text;

comment on column public.menu_items.image_mode is
  'Vendor image presentation mode: a generated collage in image_url, or separate images in image_url and additional_image_url.';
comment on column public.menu_items.additional_image_url is
  'Optional second customer-facing product image; null for collage and legacy single-image items.';
