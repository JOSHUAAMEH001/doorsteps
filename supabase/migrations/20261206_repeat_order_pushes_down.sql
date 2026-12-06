-- =============================================================================
-- ROLLBACK for 20261206_repeat_order_pushes.sql
-- STATUS: NOT APPLIED (only needed if the migration is applied and must be undone).
-- Contains DROP statements, which the editor's database connection refuses: the owner runs
-- this file in the Supabase SQL editor.
-- =============================================================================

-- Stop the scheduler first (repeats stop immediately).
select cron.unschedule('doors-push-repeats') where exists (select 1 from cron.job where jobname = 'doors-push-repeats');
select cron.unschedule('doors-cron-log-cleanup') where exists (select 1 from cron.job where jobname = 'doors-cron-log-cleanup');

-- Restore push_claim exactly as it is live today (prosrc md5 0712dd28a9a887a437dd87d469af0900).
create or replace function public.push_claim(p_limit integer default 50)
 returns table(id uuid, user_id uuid, title text, body text, link text, order_id uuid)
 language sql
 security definer
 set search_path to 'public'
as $function$
  update public.notifications n
     set pushed_at = now(), push_attempts = n.push_attempts + 1
   where n.id in (
     select q.id from public.notifications q
      where q.push and q.pushed_at is null and q.push_attempts < 3
        and q.created_at > now() - interval '1 day'
      order by q.created_at
      limit greatest(1, least(coalesce(p_limit, 50), 200))
      for update skip locked)
  returning n.id, n.user_id, n.title, n.body, n.link, n.order_id
$function$;

drop trigger if exists notifications_schedule_repeat on public.notifications;
drop function if exists public.notifications_schedule_repeat();
drop function if exists public.push_repeat_tick();
drop function if exists public.push_repeat_wanted(uuid);
drop index if exists public.notifications_repeat_due;
alter table public.notifications drop constraint if exists notifications_repeat_count_range;
alter table public.notifications drop column if exists next_push_at, drop column if exists repeat_count;
-- pg_cron can stay installed; with no jobs it does nothing. To remove it: drop extension pg_cron;
