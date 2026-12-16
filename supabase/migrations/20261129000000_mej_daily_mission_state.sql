-- My English Journey: server-owned daily mission dates.
-- Review/owner approval required. This file is NOT applied by this PR.
create table if not exists public.mej_daily_mission_state (
  student_ref text primary key,
  completion_days date[] not null default '{}'::date[],
  legacy_imported_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.mej_daily_mission_state enable row level security;
revoke all on table public.mej_daily_mission_state from public, anon, authenticated;
grant all on table public.mej_daily_mission_state to service_role;

create or replace function public.mej_merge_daily_mission_days(
  p_student_ref text,
  p_legacy_days date[],
  p_completion_day date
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
  if coalesce(cardinality(p_legacy_days), 0) > 5000 then
    raise exception 'too many legacy mission dates';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_legacy_days, '{}'::date[])) as d(day_value)
    where d.day_value > (now() at time zone 'Asia/Muscat')::date
  ) then
    raise exception 'future legacy mission date';
  end if;
  if p_completion_day is not null
     and p_completion_day <> (now() at time zone 'Asia/Muscat')::date then
    raise exception 'completion day must be the current Oman date';
  end if;

  insert into public.mej_daily_mission_state as existing
    (student_ref, completion_days, legacy_imported_at, updated_at)
  values (
    p_student_ref,
    coalesce((
      select array_agg(distinct d.day_value order by d.day_value)
      from unnest(
        coalesce(p_legacy_days, '{}'::date[])
        || case when p_completion_day is null then '{}'::date[] else array[p_completion_day] end
      ) as d(day_value)
    ), '{}'::date[]),
    now(),
    now()
  )
  on conflict (student_ref) do update
    set completion_days = coalesce((
      select array_agg(distinct d.day_value order by d.day_value)
      from unnest(
        existing.completion_days
        || case when existing.legacy_imported_at is null
                then coalesce(p_legacy_days, '{}'::date[])
                else '{}'::date[] end
        || case when p_completion_day is null then '{}'::date[] else array[p_completion_day] end
      ) as d(day_value)
    ), '{}'::date[]),
    legacy_imported_at = coalesce(existing.legacy_imported_at, now()),
    updated_at = now()
  returning completion_days into v_days;

  return v_days;
end;
$$;

revoke all on function public.mej_merge_daily_mission_days(text, date[], date) from public, anon, authenticated;
grant execute on function public.mej_merge_daily_mission_days(text, date[], date) to service_role;
