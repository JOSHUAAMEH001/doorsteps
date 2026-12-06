-- APPLIED 2026-12-06 (owner instruction: no rider is blocked for now)
-- Default OFF: riders can go online and accept orders without the two photos.
-- To require them again:  update public.site_settings set rider_photos_required = true;
alter table public.site_settings add column if not exists rider_photos_required boolean not null default false;

create or replace function public.rider_profile_complete(p_rider uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select case
    when p_rider is distinct from auth.uid() and not public.is_admin() then null
    when not coalesce((select s.rider_photos_required from public.site_settings s limit 1), false) then true
    else exists (select 1 from public.profiles p where p.id = p_rider and p.avatar_url is not null)
     and exists (select 1 from public.rider_documents d where d.rider_id = p_rider)
  end;
$function$;
