-- =============================================================================
-- Repeat order pushes until someone acts on them
-- STATUS: APPLIED 2026-12-06. Waiting for the owner's approval (2026-12-06).
--         Rollback test plan below; run it first, then apply.
--
-- What it does
--   Pushes titled "New order DL-…" (to vendors and admins), "New delivery request" and
--   "New delivery DL-…" (to riders) are sent again every 45 s, up to 8 times in total
--   (the first send + 7 repeats), until:
--     - the recipient reads the notification (read_at), or
--     - the order moves on: "New order" stops once the order is no longer pending
--       (accepted / cancelled); "New delivery request" stops once a rider is assigned or
--       the order is no longer 'confirmed'; "New delivery DL-…" stops once the order is
--       picked up / cancelled / reassigned.
--   Customers never get repeats (checked against profiles.role when the row is created).
--   Every repeat uses the same tag (the order id) and the service worker already sets
--   renotify: true (PR #52), so each repeat sounds and vibrates again.
--
-- How (smallest change; the Edge Function "send-push" and push_config are NOT changed)
--   1. Two new columns on public.notifications: repeat_count, next_push_at.
--   2. A BEFORE INSERT trigger sets next_push_at = now() + 45 s on qualifying rows.
--   3. public.push_claim(), which send-push already calls, also hands back due repeats
--      (still one claim per row per tick, FOR UPDATE SKIP LOCKED, so no double sends).
--   4. pg_cron (available on this project, not yet installed) runs push_repeat_tick()
--      every 10 s. It only calls send-push (via the existing push_kick()/pg_net) when a
--      repeat is actually due, so an idle system makes no HTTP calls.
--   Why pg_cron and not a self-rescheduling Edge Function: an Edge Function can't sleep
--   45 s reliably (wall-clock limits), a chain of self-calls breaks for good on one failed
--   call, and it would need a redeploy. pg_cron is one extension + one job.
--
-- Safety
--   - Additive: no column/table/policy is dropped or changed. RLS unchanged.
--   - Nothing here can block an order: the trigger and the repeat part of push_claim are
--     wrapped in exception blocks (warnings only), and the order triggers that insert
--     notifications already wrap their own work.
--   - 404/410 handling is unchanged: send-push revokes that device and only sends to
--     non-revoked devices, so repeats stop for it.
--   - Failures are logged (raise warning -> Postgres logs; send-push console.error).
--   - The 24 existing notifications get repeat_count 0 / next_push_at null: no repeats.
--   - pg_cron writes a line to cron.job_run_details on every run (~8,640/day). The last
--     statement schedules a nightly clean-up of lines older than 2 days. It contains a
--     DELETE, which the editor's database connection refuses, so the owner runs that one
--     statement in the Supabase SQL editor (or we accept the log growing).
--
-- Rollback: supabase/migrations/20261206_repeat_order_pushes_down.sql
--
-- Rollback test plan (one transaction, ended with ROLLBACK; pg_net calls queued inside a
-- transaction are only sent on COMMIT, so nothing is pushed):
--   1. Apply this file (except the cron.schedule lines, which are checked separately for
--      syntax with cron.schedule inside the same rolled-back transaction).
--   2. Insert a test order for an existing vendor (uses up 1-2 order-code numbers, as before).
--      -> the vendor's and admins' "New order …" rows have next_push_at ≈ now()+45 s;
--         the customer's "Order … placed" row has next_push_at null.
--   3. Set next_push_at to the past and call push_claim(50) -> the repeat rows come back
--      once, repeat_count = 1, next_push_at moved +45 s; a 2nd immediate call returns none.
--   4. Mark one admin row read -> its next tick stops it (next_push_at null).
--   5. Update the order to 'confirmed' -> vendor "New order" repeats stop; the riders'
--      "New delivery request" rows get next_push_at; assign a rider -> they stop.
--   6. Force repeat_count to 6, claim -> repeat_count 7 and next_push_at null (8 sends max).
--   7. Break the trigger on purpose (e.g. a row whose user has no profile) -> insert still
--      succeeds, no error.
--   8. push_claim() first-send behaviour: same rows/columns as before for new rows.
--   9. ROLLBACK; confirm no columns, functions, rows or cron jobs remain.
-- =============================================================================

-- 1. Columns + index ------------------------------------------------------------------------
alter table public.notifications
  add column if not exists repeat_count smallint not null default 0,
  add column if not exists next_push_at timestamptz;
alter table public.notifications
  add constraint notifications_repeat_count_range check (repeat_count between 0 and 7);
create index if not exists notifications_repeat_due on public.notifications (next_push_at) where next_push_at is not null;

-- 2. Which rows repeat ------------------------------------------------------------------------
create or replace function public.notifications_schedule_repeat()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  begin
    if new.push and new.order_id is not null
       and (new.title like 'New order %' or new.title = 'New delivery request' or new.title like 'New delivery DL-%')
       and exists (select 1 from public.profiles p where p.id = new.user_id and p.role in ('vendor', 'admin', 'rider')) then
      new.next_push_at := now() + interval '45 seconds';
    end if;
  exception when others then
    raise warning 'notifications_schedule_repeat failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$function$;
revoke all on function public.notifications_schedule_repeat() from public, anon, authenticated;

create or replace trigger notifications_schedule_repeat
  before insert on public.notifications
  for each row execute function public.notifications_schedule_repeat();

-- Is a repeat still wanted for this notification? (the order hasn't moved on)
create or replace function public.push_repeat_wanted(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1
      from public.notifications n
      join public.orders o on o.id = n.order_id
      join public.profiles p on p.id = n.user_id
     where n.id = p_id
       and n.read_at is null
       and (
            (n.title like 'New order %' and p.role in ('vendor', 'admin') and o.status = 'pending')
         or (n.title = 'New delivery request' and p.role = 'rider' and o.status = 'confirmed' and o.rider_id is null)
         or (n.title like 'New delivery DL-%' and p.role = 'rider' and o.status = 'assigned' and o.rider_id = n.user_id)
       )
  )
$function$;
revoke all on function public.push_repeat_wanted(uuid) from public, anon, authenticated;

-- 3. push_claim: first sends exactly as before, then due repeats -----------------------------
create or replace function public.push_claim(p_limit integer default 50)
returns table(id uuid, user_id uuid, title text, body text, link text, order_id uuid)
language plpgsql
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  lim integer := greatest(1, least(coalesce(p_limit, 50), 200));
begin
  -- First sends (unchanged logic).
  return query
  with sent as (
  update public.notifications n
     set pushed_at = now(), push_attempts = n.push_attempts + 1
   where n.id in (
     select q.id from public.notifications q
      where q.push and q.pushed_at is null and q.push_attempts < 3
        and q.created_at > now() - interval '1 day'
      order by q.created_at
      limit lim
      for update skip locked)
  returning n.id, n.user_id, n.title, n.body, n.link, n.order_id)
  select * from sent;

  -- Repeats. A problem here never affects the first sends above.
  begin
    -- Stop the ones that are done (read, order moved on, or 8 sends reached).
    update public.notifications n
       set next_push_at = null
     where n.next_push_at is not null and n.next_push_at <= now()
       and (n.repeat_count >= 7 or not public.push_repeat_wanted(n.id));

    return query
    with again as (
    update public.notifications n
       set repeat_count = n.repeat_count + 1,
           next_push_at = case when n.repeat_count + 1 >= 7 then null else now() + interval '45 seconds' end
     where n.id in (
       select q.id from public.notifications q
        where q.next_push_at is not null and q.next_push_at <= now()
          and q.pushed_at is not null          -- the first send has gone out
          and q.read_at is null and q.repeat_count < 7
        order by q.next_push_at
        limit lim
        for update skip locked)
    returning n.id, n.user_id, n.title, n.body, n.link, n.order_id)
    select * from again;
  exception when others then
    raise warning 'push_claim repeats failed: %', sqlerrm;
  end;
end;
$function$;
-- (create or replace keeps the existing grants: postgres + service_role only.)

-- 4. Scheduler -------------------------------------------------------------------------------
create or replace function public.push_repeat_tick()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if exists (select 1 from public.notifications where next_push_at is not null and next_push_at <= now() and read_at is null) then
    perform public.push_kick();   -- existing: pg_net POST to send-push with the secret
  end if;
exception when others then
  raise warning 'push_repeat_tick failed: %', sqlerrm;
end;
$function$;
revoke all on function public.push_repeat_tick() from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('doors-push-repeats', '10 seconds', 'select public.push_repeat_tick()');

-- Owner runs this one in the SQL editor (contains DELETE):
-- select cron.schedule('doors-cron-log-cleanup', '17 3 * * *',
--   $$delete from cron.job_run_details where end_time < now() - interval '2 days'$$);
