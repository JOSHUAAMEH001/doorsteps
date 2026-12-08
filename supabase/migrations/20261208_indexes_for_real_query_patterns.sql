-- APPLIED 2026-12-08 (owner: "decide everything else"). Additive, reversible (drop the indexes).
-- Each index serves a query the app really runs: vendor dashboards (orders by vendor, newest first),
-- order items by order, a store's menu, rider order lists, staff lookups. Found by the Supabase
-- performance advisor (unindexed foreign keys). Tables are tiny today; this is for growth.
create index if not exists orders_vendor_created_idx on public.orders (vendor_id, created_at desc);
create index if not exists orders_rider_idx on public.orders (rider_id) where rider_id is not null;
create index if not exists order_items_order_idx on public.order_items (order_id);
create index if not exists order_items_menu_item_idx on public.order_items (menu_item_id);
create index if not exists menu_items_vendor_idx on public.menu_items (vendor_id);
create index if not exists profiles_vendor_idx on public.profiles (vendor_id) where vendor_id is not null;
create index if not exists notifications_order_idx on public.notifications (order_id) where order_id is not null;
