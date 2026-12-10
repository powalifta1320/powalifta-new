-- =====================================================================
-- migration-leaderboard-truth-2026-12-09.sql — POWALIFTA. The public DOTS board shows only what the lifter's own
-- log backs up (audit 9 Dec, TRUTH-03).
--
-- Before: the app worked out the row and the database checked only that it was yours (user_id = auth.uid()) and
-- inside wide bounds (dots <= 1000, total <= 2000). A brand-new account with no sets posted
-- { display_name: 'Ray Williams', total_kg: 1150, dots: 700, basis: 'meet' } straight to the API and sat at #1.
--
-- Now a trigger re-derives every row as it is written, from the account's own data:
--   display_name   the account's profile name (as the app sends it); a name change on the profile follows onto the
--                  board. Nobody can publish under a name that isn't theirs.
--   total_kg       may not be more than the best estimate of each COMPETITION squat, bench and deadlift in their log
--                  under today's rules (powa_e1rm_v2, = app.js calcE1RM; app.js boardTotal reads the same sets), with
--                  0.5 kg for rounding. All three lifts need a set, or there is no total. A lower total stands (the
--                  app keeps an estimate stored at the time when it is lower, and refreshMyBoardEntry lowers rows).
--   bodyweight_kg  their latest weigh-in (public.bodyweight), never a typed number. No weigh-in: no row.
--   dots           worked out here from that total, that bodyweight and the sex on the row (= app.js dotsScore).
--   basis          'gym'. A 'meet' result needs proof the app doesn't collect; the app only ever sends 'gym'.
--   country_code   two letters or nothing.
-- Rows already on the board when this runs get the same rules once: a total above the log comes down to it, a row
-- with nothing logged behind it is removed (production had 0 rows on 9 Dec).
-- What it can't check: sex (a device preference with no profile column) and the sets themselves (a lifter can still
-- log a set they didn't lift). Both are listed for the owner in the audit notes.
--
-- What changes for real users: nothing for anyone publishing from the app (the app's own row passes unchanged, give
-- or take rounding of the DOTS). A row written any other way is corrected or refused. Production has 0 rows today.
-- The app copes before this runs (nothing in the app reads anything new).
--
-- Needs: migration-leaderboard.sql (row 17). Idempotent: safe to run twice. Tested: test/leaderboard-truth-sql.test.mjs.
-- =====================================================================
begin;

-- The estimate under today's rules (identical to migration-e1rm-v2-2026-11-20.sql; repeated so this file stands alone).
create or replace function public.powa_e1rm_v2(p_weight numeric, p_reps integer, p_rpe numeric)
returns numeric language sql immutable set search_path = '' as $$
  select case
    when p_weight is null or p_weight <= 0 or p_reps is null or p_reps <= 0 or p_rpe is null or p_rpe < 1 or p_rpe > 10 then 0
    else (
      select case when adj <= 0 then p_weight else p_weight / (1 - adj * 0.0333) end
      from (select least(10,
                     (case when p_reps <= 10 then p_reps::numeric else least(12, 10 + (p_reps - 10) / 2.0) end - 1)
                     + (10 - least(10, greatest(6, p_rpe)))) as adj) a
    )
  end
$$;
revoke all on function public.powa_e1rm_v2(numeric, integer, numeric) from public, anon;

-- DOTS, as app.js dotsScore: bodyweight held to 40..210 (men) / 40..150 (women), rounded to 2 places.
create or replace function public.powa_dots(p_total numeric, p_bw numeric, p_sex text)
returns numeric language sql immutable set search_path = '' as $$
  select case when p_total is null or p_total <= 0 or p_bw is null or p_bw <= 0 then 0 else (
    select case when d = 0 then 0 else round(500 / d * p_total, 2) end
      from (select case when p_sex = 'female'
                     then -0.0000010706 * b^4 + 0.0005158568 * b^3 - 0.1126655495 * b^2 + 13.6175032 * b - 57.96288
                     else -0.000001093 * b^4 + 0.0007391293 * b^3 - 0.1918759221 * b^2 + 24.0900756 * b - 307.75076 end as d
              from (select least(greatest(p_bw, 40), case when p_sex = 'female' then 150 else 210 end)::numeric as b) x) y
  ) end
$$;
revoke all on function public.powa_dots(numeric, numeric, text) from public, anon;

-- The board total a lifter's log backs up: the best estimate of each competition lift (no variation), summed; 0
-- until all three have a set with weight and reps. A set with an RPE counts at that RPE; a set without one (sets
-- logged before RPE was asked, before 20 Nov) counts at RPE 10, the lowest estimate its weight and reps allow, and
-- never above the estimate stored with it (CORRECTED 10 Dec after the review, as in migration-review-fixes-2026-12-10.sql: those lifters' publish was refused, because the app
-- counted the stored number and this counted 0). app.js boardTotal reads every set the same way (_boardE1).
create or replace function public.powa_board_total(p_user uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when count(*) = 3 and min(best) > 0 then sum(best) else 0 end
    from (
      select l.lift,
             max(case when l.rpe between 1 and 10 then public.powa_e1rm_v2(l.weight::numeric, l.reps::integer, l.rpe::numeric)
                      when coalesce(l.e1rm_comp, 0) > 0 then least(l.e1rm_comp::numeric, public.powa_e1rm_v2(l.weight::numeric, l.reps::integer, 10))
                      else public.powa_e1rm_v2(l.weight::numeric, l.reps::integer, 10) end) as best
        from public.workout_logs l
       where l.athlete_id = p_user
         and l.lift in ('squat', 'bench', 'deadlift')
         and coalesce(nullif(l.variant, ''), 'Competition') = 'Competition'
       group by l.lift
    ) b
$$;
revoke all on function public.powa_board_total(uuid) from public, anon, authenticated;

create or replace function public.guard_leaderboard_entry()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_name  text;
  v_bw    numeric;
  v_total numeric;
begin
  select left(coalesce(nullif(btrim(p.name), ''), 'Lifter'), 100) into v_name from public.profiles p where p.id = new.user_id;
  new.display_name := coalesce(v_name, 'Lifter');

  select b.weight into v_bw from public.bodyweight b
   where b.athlete_id = new.user_id and b.weight > 0
   order by b.date desc, b.weight desc limit 1;
  if v_bw is null then
    if tg_op = 'INSERT' then
      raise exception 'leaderboard_unbacked: log a weigh-in first' using errcode = 'check_violation',
        hint = 'The board uses your latest weigh-in.';
    end if;
    v_bw := old.bodyweight_kg;
  end if;
  new.bodyweight_kg := round(v_bw::numeric, 1);

  -- The total is checked whenever it goes up; lowering an accepted row (refreshMyBoardEntry) or refreshing the
  -- name keeps it honest without a check.
  if tg_op = 'INSERT' or new.total_kg > old.total_kg then
    v_total := public.powa_board_total(new.user_id);
    if not (v_total > 0) or new.total_kg > v_total + 0.5 then
      raise exception 'leaderboard_unbacked: the total is more than your logged squat, bench and deadlift show'
        using errcode = 'check_violation', hint = 'The board total comes from your best logged competition lifts.';
    end if;
  end if;

  new.dots := public.powa_dots(new.total_kg, new.bodyweight_kg, new.sex);
  new.basis := 'gym';
  new.country_code := case when upper(btrim(coalesce(new.country_code, ''))) ~ '^[A-Z]{2}$' then upper(btrim(new.country_code)) end;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.guard_leaderboard_entry() from public, anon, authenticated;

drop trigger if exists trg_guard_leaderboard_entry on public.leaderboard_entries;
create trigger trg_guard_leaderboard_entry
  before insert or update on public.leaderboard_entries
  for each row execute function public.guard_leaderboard_entry();

-- A new profile name follows onto the board (the trigger above re-derives it; the total is untouched).
create or replace function public.sync_leaderboard_name()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.name is distinct from old.name then
    update public.leaderboard_entries set display_name = display_name where user_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.sync_leaderboard_name() from public, anon, authenticated;

drop trigger if exists trg_sync_leaderboard_name on public.profiles;
create trigger trg_sync_leaderboard_name
  after update of name on public.profiles
  for each row execute function public.sync_leaderboard_name();

-- Rows written before this ran: a total above what the log backs up comes down to it (the trigger re-derives the
-- rest); a row with nothing logged behind it leaves the board.
update public.leaderboard_entries e set total_kg = round(public.powa_board_total(e.user_id), 1)
 where public.powa_board_total(e.user_id) > 0 and e.total_kg > public.powa_board_total(e.user_id) + 0.5;
delete from public.leaderboard_entries e where not (public.powa_board_total(e.user_id) > 0);

commit;

-- Check (expect true):
--   select exists (select 1 from pg_trigger where tgname = 'trg_guard_leaderboard_entry');
-- A row the log can't back up is refused: as a signed-in lifter with no sets,
--   insert into leaderboard_entries (user_id, display_name, total_kg, dots) values (auth.uid(), 'x', 1150, 700);
--   → ERROR leaderboard_unbacked
