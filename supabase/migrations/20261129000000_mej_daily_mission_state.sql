-- My English Journey: server-owned daily mission dates.
-- Review/owner approval required. This file is NOT applied by this PR.
create table if not exists public.mej_daily_mission_state (
  student_ref text primary key,
  completion_days date[] not null default '{}'::date[],
  updated_at timestamptz not null default now()
);

alter table public.mej_daily_mission_state enable row level security;
revoke all on table public.mej_daily_mission_state from public, anon, authenticated;
grant all on table public.mej_daily_mission_state to service_role;

create or replace function public.mej_merge_daily_mission_days(
  p_student_ref text,
  p_completion_days date[]
)
returns date[]
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_days date[];
begin
  if p_student_ref is null or length(trim(p_student_ref)) = 0 or length(p_student_ref) > 160 then
    raise exception 'invalid student reference';
  end if;
  if coalesce(cardinality(p_completion_days), 0) > 5000 then
    raise exception 'too many mission dates';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_completion_days, '{}'::date[])) as d(day_value)
    where d.day_value > (now() at time zone 'Asia/Muscat')::date
  ) then
    raise exception 'future mission date';
  end if;

  insert into public.mej_daily_mission_state as existing (student_ref, completion_days, updated_at)
  values (
    p_student_ref,
    coalesce((
      select array_agg(distinct d.day_value order by d.day_value)
      from unnest(coalesce(p_completion_days, '{}'::date[])) as d(day_value)
    ), '{}'::date[]),
    now()
  )
  on conflict (student_ref) do update
    set completion_days = coalesce((
      select array_agg(distinct d.day_value order by d.day_value)
      from unnest(existing.completion_days || excluded.completion_days) as d(day_value)
    ), '{}'::date[]),
    updated_at = now()
  returning completion_days into v_days;

  return v_days;
end;
$$;

revoke all on function public.mej_merge_daily_mission_days(text, date[]) from public, anon, authenticated;
grant execute on function public.mej_merge_daily_mission_days(text, date[]) to service_role;
