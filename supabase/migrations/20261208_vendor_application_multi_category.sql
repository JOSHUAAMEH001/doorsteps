-- APPLIED 2026-12-08 (owner: "decide everything else"). Only change: the category text limit in
-- submit_vendor_application goes from 40 to 160 characters, so a vendor can name several business
-- categories ("Food, Groceries, Fashion"). Same function otherwise (signature, security definer,
-- search_path, checks and rate limit unchanged). Reversible: change 160 back to 40.
create or replace function public.submit_vendor_application(p jsonb, p_ip_hash text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_id uuid;
  v_business text := public.recruit_text(p->>'business_name', 80);
  v_category text := public.recruit_text(p->>'category', 160);
  v_owner text := public.recruit_text(p->>'owner_name', 80);
  v_phone text := public.recruit_text(p->>'phone', 20);
  v_norm text := public.recruit_phone(p->>'phone');
  v_whatsapp text := public.recruit_text(p->>'whatsapp', 20);
  v_email text := public.recruit_email(p->>'email');
  v_address text := public.recruit_text(p->>'address', 200);
  v_social text := public.recruit_text(p->>'social_link', 200);
  v_reg text := coalesce(p->>'registration_status', 'not_registered');
  v_contact text := coalesce(p->>'contact_method', 'whatsapp');
  v_products jsonb := '[]'::jsonb;
begin
  if v_business is null or char_length(v_business) < 2 then return jsonb_build_object('ok', false, 'field', 'business_name', 'error', 'Enter your business name.'); end if;
  if v_category is null then return jsonb_build_object('ok', false, 'field', 'category', 'error', 'Choose a business category.'); end if;
  if v_owner is null or char_length(v_owner) < 2 then return jsonb_build_object('ok', false, 'field', 'owner_name', 'error', 'Enter the owner''s full name.'); end if;
  if v_norm is null then return jsonb_build_object('ok', false, 'field', 'phone', 'error', 'Enter a valid Nigerian phone number.'); end if;
  if v_whatsapp is not null and public.recruit_phone(v_whatsapp) is null then return jsonb_build_object('ok', false, 'field', 'whatsapp', 'error', 'Enter a valid WhatsApp number or leave it blank.'); end if;
  if v_email = 'invalid' then return jsonb_build_object('ok', false, 'field', 'email', 'error', 'Check the email address.'); end if;
  if v_address is null then return jsonb_build_object('ok', false, 'field', 'address', 'error', 'Enter your business location.'); end if;
  if v_social is not null and v_social !~* '^(https?://|@)?[\w.@/:?=&%#~+-]+$' then return jsonb_build_object('ok', false, 'field', 'social_link', 'error', 'Check the social media link.'); end if;
  if v_reg not in ('registered', 'in_progress', 'not_registered') then v_reg := 'not_registered'; end if;
  if v_contact not in ('whatsapp', 'call', 'sms', 'email') then v_contact := 'whatsapp'; end if;
  if coalesce((p->>'consent')::boolean, false) is not true then return jsonb_build_object('ok', false, 'field', 'consent', 'error', 'Please agree so we can review your application.'); end if;

  if jsonb_typeof(p->'products') = 'array' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'name', public.recruit_text(x->>'name', 60),
             'price', case when (x->>'price') ~ '^\d{1,7}(\.\d{1,2})?$' then (x->>'price')::numeric else null end)), '[]'::jsonb)
      into v_products
      from (select x from jsonb_array_elements(p->'products') x limit 8) s
     where public.recruit_text(x->>'name', 60) is not null;
  end if;

  if exists (select 1 from public.vendor_applications where phone_norm = v_norm) then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  if public.recruit_rate_limited('vendor_applications', p_ip_hash) then return jsonb_build_object('ok', false, 'error', 'Too many applications from this network. Please try again later.'); end if;

  insert into public.vendor_applications (business_name, category, owner_name, phone, phone_norm, whatsapp, email, address, landmark,
    description, operating_hours, social_link, menu_text, products, registration_status, contact_method, consent, ip_hash)
  values (v_business, v_category, v_owner, v_phone, v_norm, v_whatsapp, v_email, v_address, public.recruit_text(p->>'landmark', 120),
    public.recruit_text(p->>'description', 600), public.recruit_text(p->>'operating_hours', 120), v_social,
    left(btrim(coalesce(p->>'menu_text', '')), 3000), v_products, v_reg, v_contact, true, p_ip_hash)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'duplicate', false, 'id', v_id);
exception when unique_violation then
  return jsonb_build_object('ok', true, 'duplicate', true);
end;
$function$;
