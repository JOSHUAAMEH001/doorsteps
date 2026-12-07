-- APPLIED 2026-12-07 (rollback-tested first). Phone tokens for the Android app's Firebase (FCM) alarms.
-- Additive only. Down: drop function remove_device_token, save_device_token; drop table device_tokens.
create table if not exists public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  platform text not null default 'android' check (platform in ('android')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists device_tokens_user_active_idx on public.device_tokens (user_id) where revoked_at is null;

alter table public.device_tokens enable row level security;
-- No policies: the app only reaches this table through the two functions below, and the
-- send-push Edge Function reads it with the service role.
revoke all on public.device_tokens from anon, authenticated;

-- The signed-in person registers (or re-registers) this phone. A phone belongs to one person at a time.
create or replace function public.save_device_token(p_token text, p_platform text default 'android')
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  if p_token is null or char_length(p_token) < 20 or char_length(p_token) > 4096 then
    raise exception 'Invalid device token.';
  end if;
  insert into public.device_tokens (user_id, token, platform)
  values (auth.uid(), p_token, 'android')
  on conflict (token) do update
    set user_id = excluded.user_id, last_seen_at = now(), revoked_at = null;
end;
$$;
revoke all on function public.save_device_token(text, text) from public, anon;
grant execute on function public.save_device_token(text, text) to authenticated;

-- Sign-out on this phone: stop sending to it (switched off, never deleted).
create or replace function public.remove_device_token(p_token text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.device_tokens set revoked_at = now()
   where token = p_token and user_id = auth.uid() and auth.uid() is not null;
$$;
revoke all on function public.remove_device_token(text) from public, anon;
grant execute on function public.remove_device_token(text) to authenticated;
