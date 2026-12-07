-- DOORS: category hierarchy, multi-category vendors, product suggestion library.
-- STATUS: APPLIED 2026-12-07 (owner approved "YOURE APPROVED"; rollback-tested first, verified after).
-- Additive only: nothing existing is renamed, rewritten or removed. vendors.category and
-- menu_items.category (free text) keep working exactly as before.

-- 1. Categories: two levels (main category -> subcategory), admin-managed.
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  parent_id   uuid references public.categories(id) on delete restrict,
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name        text not null check (length(btrim(name)) between 1 and 60),
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists categories_parent_name_key on public.categories (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create index if not exists categories_parent_idx on public.categories (parent_id);

-- A subcategory's parent must be a main category (max two levels).
create or replace function public.categories_depth_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.parent_id is not null and exists (select 1 from public.categories c where c.id = new.parent_id and c.parent_id is not null) then
    raise exception 'Categories have only two levels: a subcategory cannot have subcategories.';
  end if;
  if new.parent_id = new.id then raise exception 'A category cannot be its own parent.'; end if;
  return new;
end $$;
create or replace trigger categories_depth_guard before insert or update on public.categories
  for each row execute function public.categories_depth_guard();

alter table public.categories enable row level security;
create policy "anyone reads active categories" on public.categories for select using (is_active = true);
create policy "admin reads all categories" on public.categories for select using (public.is_admin());
create policy "admin manages categories" on public.categories for all using (public.is_admin()) with check (public.is_admin());

-- 2. A vendor can belong to many categories (one vendor record, no duplicates).
create table if not exists public.vendor_categories (
  vendor_id   uuid not null references public.vendors(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete restrict,
  created_at  timestamptz not null default now(),
  primary key (vendor_id, category_id)
);
create index if not exists vendor_categories_category_idx on public.vendor_categories (category_id);

alter table public.vendor_categories enable row level security;
create policy "anyone reads vendor categories" on public.vendor_categories for select using (true);
create policy "admin manages vendor categories" on public.vendor_categories for all using (public.is_admin()) with check (public.is_admin());
create policy "vendor adds own categories" on public.vendor_categories for insert
  with check (public.my_role() = 'vendor' and vendor_id = public.my_vendor_id());
create policy "vendor removes own categories" on public.vendor_categories for delete
  using (public.my_role() = 'vendor' and vendor_id = public.my_vendor_id());

-- 3. Products can point at a (sub)category. Nullable, so existing products are untouched.
alter table public.menu_items add column if not exists category_id uuid references public.categories(id) on delete set null;
create index if not exists menu_items_category_id_idx on public.menu_items (category_id);

-- 4. Product suggestion library: reusable titles for vendors to pick from. No price, no stock:
--    a vendor sets those themselves, and nothing here is ever shown to customers.
create table if not exists public.product_suggestions (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(btrim(title)) between 2 and 120),
  category_id  uuid not null references public.categories(id) on delete restrict,
  description  text,
  brand        text,
  size         text,
  sku          text,
  image_url    text,
  evidence     text not null default 'suggestion' check (evidence in ('reported_bestseller', 'market_listing', 'suggestion')),
  source_note  text,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now()
);
create unique index if not exists product_suggestions_unique on public.product_suggestions (category_id, lower(title), coalesce(lower(size), ''));
create index if not exists product_suggestions_category_idx on public.product_suggestions (category_id) where is_active;

alter table public.product_suggestions enable row level security;
create policy "staff read suggestions" on public.product_suggestions for select
  using (public.is_admin() or public.my_role() = 'vendor');
create policy "admin manages suggestions" on public.product_suggestions for all using (public.is_admin()) with check (public.is_admin());
revoke all on public.product_suggestions from anon;

-- 5. Starting categories (the owner's lists). Admin can edit, add and hide them later.
insert into public.categories (slug, name, sort_order) values
  ('food', 'Food', 1), ('groceries', 'Groceries', 2), ('fashion', 'Fashion', 3), ('quick-bites-snacks', 'Quick Bites & Snacks', 4)
on conflict (slug) do nothing;

insert into public.categories (parent_id, slug, name, sort_order)
select p.id, s.slug, s.name, s.ord
from (values
  ('groceries','rice-grains-cereals','Rice, Grains & Cereals',1), ('groceries','beans-legumes','Beans & Legumes',2),
  ('groceries','pasta-noodles','Pasta & Noodles',3), ('groceries','cooking-oils','Cooking Oils',4),
  ('groceries','spices-seasonings','Spices & Seasonings',5), ('groceries','dairy-milk','Dairy & Milk',6),
  ('groceries','drinks-beverages','Drinks & Beverages',7), ('groceries','water','Water',8),
  ('groceries','snacks-confectionery','Snacks & Confectionery',9), ('groceries','bread-bakery','Bread & Bakery',10),
  ('groceries','fruits','Fruits',11), ('groceries','vegetables','Vegetables',12),
  ('groceries','meat-fish-poultry','Meat, Fish & Poultry',13), ('groceries','frozen-foods','Frozen Foods',14),
  ('groceries','toiletries-personal-care','Toiletries & Personal Care',15), ('groceries','haircare','Haircare',16),
  ('groceries','skincare','Skincare',17), ('groceries','cleaning-household','Cleaning & Household',18),
  ('groceries','baby-essentials','Baby Essentials',19), ('groceries','breakfast-spreads','Breakfast & Spreads',20),
  ('food','nigerian-meals','Nigerian Meals',1), ('food','rice-dishes','Rice Dishes',2),
  ('food','swallow-soups','Swallow & Soups',3), ('food','pasta','Pasta',4), ('food','noodles','Noodles',5),
  ('food','grills','Grills',6), ('food','chicken','Chicken',7), ('food','fish','Fish',8),
  ('food','breakfast','Breakfast',9), ('food','salads','Salads',10),
  ('fashion','mens-clothing','Men''s Clothing',1), ('fashion','womens-clothing','Women''s Clothing',2),
  ('fashion','shoes','Shoes',3), ('fashion','slippers-sandals','Slippers & Sandals',4),
  ('fashion','bags','Bags',5), ('fashion','accessories','Accessories',6), ('fashion','watches','Watches',7),
  ('fashion','jewellery','Jewellery',8), ('fashion','sportswear','Sportswear',9),
  ('fashion','traditional-wear','Traditional Wear',10), ('fashion','beauty-fashion-accessories','Beauty & Fashion Accessories',11),
  -- Quick Bites subcategories are a proposal (the brief listed products, not subcategories).
  ('quick-bites-snacks','shawarma-wraps','Shawarma & Wraps',1), ('quick-bites-snacks','pies-pastries','Pies & Pastries',2),
  ('quick-bites-snacks','burgers-sandwiches','Burgers & Sandwiches',3), ('quick-bites-snacks','small-chops','Small Chops',4),
  ('quick-bites-snacks','cakes-doughnuts','Cakes & Doughnuts',5)
) as s(parent_slug, slug, name, ord)
join public.categories p on p.slug = s.parent_slug and p.parent_id is null
on conflict (slug) do nothing;

-- 6. Chika best: the SAME vendor record, now in all four main categories.
insert into public.vendor_categories (vendor_id, category_id)
select '57c9b3e1-4312-4d1f-b101-8f119b0e5df0'::uuid, c.id
from public.categories c
where c.parent_id is null and c.slug in ('food', 'groceries', 'fashion', 'quick-bites-snacks')
  and exists (select 1 from public.vendors v where v.id = '57c9b3e1-4312-4d1f-b101-8f119b0e5df0')
on conflict do nothing;
