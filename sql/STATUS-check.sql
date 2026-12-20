-- STATUS-check.sql — POWALIFTA. NOT a migration: read-only, changes nothing.
-- Paste into the Supabase SQL Editor and run. One row per migration, in the order they must
-- be applied; `applied` is true when the objects that migration creates are in the live
-- database. Run every file that says false, top to bottom, then run this again.
-- (2026-10-22: the live marketplace asked for program_reviews and got a 404, so the older
-- table-creating migrations are listed too.)
-- Rows 74 to 99 are older files that had no row until 9 Dec (audit PROD-23 / TRUTH-35). They belong EARLIER in the
-- apply order (vault Code/SQL migrations.md); they are numbered at the end only so the other rows keep their numbers.
-- Where a policy was merged at row 55 the check looks for what it does on that table, not for its old name.
-- Rows 67 to 73 are the 9 Dec audit's (backend fixes); run them in number order.
with checks(n, migration, applied) as (values
  (1,  'migration-marketplace-reviews.sql',
        to_regclass('public.program_reviews') is not null),
  (2,  'migration-messages.sql',
        to_regclass('public.messages') is not null),
  (3,  'migration-form-checks.sql',
        to_regclass('public.form_checks') is not null),
  (4,  'migration-ai-chat-usage.sql',
        to_regclass('public.ai_chat_usage') is not null),
  (5,  'migration-push-subscriptions.sql',
        to_regclass('public.push_subscriptions') is not null),
  (6,  'migration-push-platform.sql',
        exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'push_subscriptions' and column_name = 'platform')),
  (7,  'migration-referrals.sql',
        to_regclass('public.referrals') is not null),
  (8,  'migration-clubs.sql',
        to_regclass('public.clubs') is not null),
  (9,  'migration-clubs-social.sql',
        to_regclass('public.club_posts') is not null),
  (10, 'migration-clubs-social-2.sql',
        to_regclass('public.club_bans') is not null),
  (11, 'migration-reactions.sql',
        to_regclass('public.message_reactions') is not null),
  (12, 'migration-apple-iap.sql',
        exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles' and column_name = 'apple_original_transaction_id')),
  (13, 'migration-profiles-privacy.sql',
        exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                 where s.nspname = 'public' and p.proname = 'list_public_coaches')),
  (14, 'migration-billing-guard.sql',
        exists (select 1 from pg_trigger where tgname = 'trg_guard_profile_billing_ids')),
  (15, 'migration-boards-tiktok.sql',
        to_regclass('public.club_buddies') is not null),
  (16, 'migration-meets.sql',
        to_regclass('public.meets') is not null),
  (17, 'migration-leaderboard.sql',
        to_regclass('public.leaderboard_entries') is not null),
  (18, 'migration-email-preferences.sql',
        to_regclass('public.email_preferences') is not null),
  (19, 'migration-content-filter.sql',
        exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                 where s.nspname = 'public' and p.proname = 'powa_text_blocked')),
  (20, 'migration-edge-rate-limits.sql',
        to_regclass('public.edge_rate_limits') is not null),
  (21, 'migration-account-deletion.sql',
        exists (select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_namespace s on s.oid = t.relnamespace
                 where s.nspname = 'public' and t.relname = 'program_sales' and c.contype = 'f' and c.confdeltype = 'n')),
  (22, 'migration-rls-hardening-3.sql',
        exists (select 1 from pg_trigger where tgname = 'trg_guard_profile_privileged_cols_insert')),
  (23, 'migration-admin-plan-comp.sql',
        exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles'
                 and policyname in ('profiles_admin_update', 'profiles_update'))),   -- row 55 merges it into profiles_update
  (24, 'migration-rls-hardening-4.sql',
        exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                 where s.nspname = 'public' and p.proname = 'guard_profile_privileged_cols' and p.prosrc like '%powa.link_ok%')),
  (25, 'migration-security-2026-10-20.sql',
        exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                 where s.nspname = 'public' and p.proname = 'get_marketplace_payload')),
  (26, 'migration-limits-2026-10-22.sql',
        exists (select 1 from pg_trigger where tgname = 'trg_guard_avatar_url')),
  (27, 'migration-payments-2026-10-22.sql  (deploy the edge functions FIRST)',
        exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles' and column_name = 'billing_provider')),
  (28, '  ...its realtime part (profiles in supabase_realtime)',
        exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles')),
  (29, 'migration-invite-links-2026-10-22.sql',
        exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                 where s.nspname = 'public' and p.proname = 'invite_preview')),
  (30, 'migration-checkin-questions-2026-10-22.sql',
        to_regclass('public.checkin_answers') is not null),
  (31, 'migration-blocks-2026-10-22.sql',
        to_regclass('public.program_blocks') is not null),
  (32, 'migration-coach-brand-2026-10-22.sql',
        exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                 where s.nspname = 'public' and p.proname = 'my_coach_brand')),
  (33, 'migration-health-2026-10-22.sql  (1.3, Apple Health)',
        to_regclass('public.health_daily') is not null),
  (34, 'migration-history-import-2026-10-22.sql  (Switch kit: history import)',
        exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'workout_logs' and policyname = 'workout_logs_coach_import')),
  (35, 'migration-coach-notes-2026-10-22.sql',
        to_regclass('public.coach_notes') is not null),
  (36, 'migration-program-integrity-2026-10-22.sql  (programs.rev + log_program_set)',
        exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                 where s.nspname = 'public' and p.proname = 'log_program_set')),
  (37, 'migration-pain-reports-2026-10-22.sql',
        to_regclass('public.pain_reports') is not null),
  (38, 'migration-voice-notes-2026-10-22.sql  (voice-notes bucket + messages_voice_meta)',
        exists (select 1 from storage.buckets where id = 'voice-notes')
        and exists (select 1 from pg_constraint where conname = 'messages_voice_meta')),
  (39, 'migration-readiness-cut-2026-10-22.sql  (HRV, nutrition_daily, goal cut targets)',
        to_regclass('public.nutrition_daily') is not null
        and exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'goals' and column_name = 'target_class')),
  (40, 'migration-form-check-annotations-2026-10-22.sql  (video review: drawings on form checks)',
        to_regclass('public.form_check_annotations') is not null
        and to_regprocedure('public.fca_coach_may(uuid)') is not null),
  (41, 'migration-meet-calendar-2026-10-22.sql  (planned meets, programs.starts_on/meet_date)',
        exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'meets' and column_name = 'status')
        and exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'programs' and column_name = 'starts_on')
        and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'meets'
                     and policyname in ('meets_coach_plan_insert', 'meets_insert'))),   -- row 55 merges it into meets_insert
  (42, 'migration-team-programs-2026-10-22.sql  (team programs; needs row 36 first, and row 31 so a replaced block with logged sets is kept)',
        to_regclass('public.program_group_members') is not null
        and to_regprocedure('public.push_group_programs(uuid, bigint, jsonb)') is not null
        and to_regprocedure('public.program_set_logged_on(jsonb)') is not null),
  (43, 'migration-security-2026-10-22.sql  (security pass: former coaches out of programs / clips / pain reports, grid XSS backstop, check-in targets, invite_preview limit; after rows 29-42)',
        exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'programs' and policyname = 'programs_coach_live')
        and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'programs' and policyname = 'programs_coach_all')
        and to_regprocedure('public.my_checkin_questions()') is not null
        and exists (select 1 from pg_trigger where tgname = 'trg_programs_release_on_coach_change')),
  (44, 'migration-meet-day-2026-10-22.sql  (attempt plans + the meet-day board; needs row 41 first)',
        exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'meets' and column_name = 'attempt_plan')
        and to_regclass('public.meet_attempts') is not null
        and to_regprocedure('public.meet_day_sync(uuid, jsonb, jsonb)') is not null
        and to_regprocedure('public.finish_meet_day(uuid)') is not null
        and to_regprocedure('public.meet_day_lifter_patch(uuid, jsonb)') is not null),
  (45, 'migration-live-desk-2026-10-22.sql  (programs, workout_logs, form_checks, checkins, checkin_answers, session_notes in Realtime; needs row 43 first)',
        (select count(*) from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public'
            and tablename in ('programs', 'workout_logs', 'form_checks', 'checkins', 'checkin_answers', 'session_notes')) = 6),
  (46, 'migration-social-sign-in-2026-10-25.sql  (Continue with Apple / Google: finish_social_signup + the guard''s exemption)',
        to_regprocedure('public.finish_social_signup(text, text)') is not null
        and coalesce(position('powa.social_role' in pg_get_functiondef(to_regprocedure('public.guard_profile_privileged_cols()'))) > 0, false)),
  (47, 'migration-clients-2026-10-27.sql  (Clients + payments: the coach''s own record of packages and payments, never the athlete''s; after row 43)',
        to_regclass('public.client_billing') is not null
        and to_regclass('public.client_payments') is not null),
  (48, 'migration-intake-2026-10-27.sql  (the intake questionnaire a lifter fills in on joining a coach; after row 43)',
        to_regclass('public.intake') is not null),
  (49, 'migration-invite-brand-2026-10-27.sql  (the invite page wears the coach''s team name, logo and colour on Pro / Premium)',
        coalesce(position('brand_name' in pg_get_function_result(to_regprocedure('public.invite_preview(text)'))) > 0, false)),
  (50, 'migration-coach-challenges-2026-10-28.sql  (coach challenges: the coach''s own lifters on a board of their own in Club; needs only profiles)',
        to_regclass('public.coach_challenges') is not null
        and to_regclass('public.challenge_entries') is not null
        and to_regprocedure('public.challenge_member_may(uuid, boolean)') is not null
        and to_regprocedure('public.challenge_board(uuid[])') is not null
        and exists (select 1 from pg_trigger where tgname = 'trg_challenge_entries_guard')),
  (51, 'migration-coach-settings-2026-10-28.sql  (a coach''s own settings: progression rules, the capacity check; coach-only)',
        to_regclass('public.coach_settings') is not null
        and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'coach_settings'
              and policyname <> 'powa_mfa_aal2') = 4),   -- row 60 adds its two-factor policy to every table
  (52, 'migration-schedule-requests-2026-10-28.sql  (busy weeks: a lifter''s days for the week and the plan, their coach approves; after row 43)',
        to_regclass('public.schedule_requests') is not null
        and exists (select 1 from pg_trigger where tgname = 'trg_schedule_requests_guard')),
  (53, 'migration-coach-alerts-2026-10-28.sql  (coach alerts: the PRs and missed sessions switch, and the Monday report''s week stats; after migration-email-preferences.sql)',
        exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'email_preferences' and column_name = 'push_alerts')
        and to_regprocedure('public.coach_week_stats(uuid[], date, date)') is not null),
  (54, 'migration-security-tidy-2026-10-28.sql  (trigger functions callable by nobody, a fixed search_path on ten functions, the edge functions'' own tables said to be theirs)',
        coalesce(not has_function_privilege('anon', to_regprocedure('public.handle_new_user()'), 'execute'), false)
        and coalesce(not has_function_privilege('authenticated', to_regprocedure('public.club_members_guard()'), 'execute'), false)
        and exists (select 1 from pg_proc where oid = to_regprocedure('public.touch_email_preferences()') and proconfig is not null)
        and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'edge_rate_limits' and policyname = 'service role only')),
  (55, 'migration-rls-perf-2026-10-28.sql  (speed only, nobody''s access changes: policies work out auth.uid() once per query, 26 merged policies, 7 indexes; after row 53, before or after row 54)',
        to_regclass('public.workout_logs_athlete_date_idx') is not null
        and to_regclass('public.programs_coach_idx') is not null
        and (select count(*) from pg_policies where schemaname = 'public'
              and policyname in ('profiles_select', 'profiles_update', 'meets_insert', 'clubs_select', 'marketplace_programs_select', 'schedule_requests_update')) = 6),
  (56, 'migration-data-scale-2026-10-28.sql  (the Monday report reads each block''s planned sessions, not its JSON: programs_planned; send-weekly-digest only)',
        to_regprocedure('public.program_planned_per_week(jsonb)') is not null
        and to_regprocedure('public.programs_planned(public.programs)') is not null),
  (57, 'migration-email-prefs-on-signup-2026-10-28.sql  (every new account gets its email and push settings row, and the ones without get it now; after migration-email-preferences.sql)',
        exists (select 1 from pg_trigger where tgname = 'trg_profiles_email_prefs')),
  (58, 'migration-account-delete-fk-2026-10-28.sql  (a coach who left session-note feedback can delete their account: session_notes.coach_id on delete set null)',
        exists (select 1 from pg_constraint where conname = 'session_notes_coach_id_fkey' and confdeltype = 'n')),
  (59, 'migration-security-fixes-2026-10-28.sql  (28 Oct sweep: a coach link only through an invite or an accepted request, coach_release_lifter, session-note replies are the coach''s, a former coach is read-only, signed-in-only policies TO authenticated, invite seats, invite_preview''s IP; after row 58)',
        (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
          and p.proname in ('guard_profile_privileged_cols', 'guard_profile_privileged_cols_insert', 'accept_coach_request', 'guard_session_notes_update',
                            'invite_preview', 'coach_release_lifter', 'guard_session_notes_insert', 'guard_invite_seats')
          and position('migration-security-fixes-2026-10-28' in p.prosrc) > 0) = 8
        and (select count(*) from pg_trigger where tgname in ('trg_guard_session_notes_insert', 'trg_guard_invite_seats')) = 2
        and (select count(*) from pg_policies where schemaname = 'public'
              and policyname in ('msg_member_update', 'msg_sender_delete', 'mr_own_insert', 'mr_own_update', 'mr_own_delete')
              and coalesce(qual, '') || coalesce(with_check, '') like '%FROM profiles p%') = 5
        and (select count(*) from pg_policies where schemaname = 'public' and roles = '{authenticated}'
              and policyname in ('checkins_athlete_all', 'checkins_coach_select', 'client_errors_admin_read', 'mp_coach_delete_own',
                                 'mp_coach_insert', 'mp_coach_update_own', 'ps_admin_all', 'ps_buyer_read', 'ps_coach_read',
                                 'session_notes_coach_insert', 'session_notes_coach_select', 'session_notes_coach_update')) = 12),
  (60, 'migration-mfa-aal2-2026-10-28.sql  (two-factor in the database: an account with an authenticator enters its code before it reads or writes anything; run it after every other row, and again after any migration that adds a table)',
        coalesce((select r.rolbypassrls or r.rolsuper from pg_proc p join pg_roles r on r.oid = p.proowner
                   where p.oid = to_regprocedure('public.powa_mfa_ok()') and p.prosecdef), false)
        -- the check fails closed, so false here means it would refuse everyone: its owner must be able to read the factors
        -- (SELECT on auth.mfa_factors) and the table must not force row-level security
        and coalesce((select has_table_privilege(p.proowner, to_regclass('auth.mfa_factors'), 'select') from pg_proc p
                       where p.oid = to_regprocedure('public.powa_mfa_ok()')), false)
        and coalesce((select not c.relforcerowsecurity from pg_class c where c.oid = to_regclass('auth.mfa_factors')), false)
        and exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'powa_mfa_aal2')
        and not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace
                         where s.nspname = 'public' and c.relkind in ('r', 'p')
                           and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
                                            and p.policyname = 'powa_mfa_aal2' and p.permissive = 'RESTRICTIVE'))),
  (61, 'migration-coach-applications-2026-10-30.sql  (applications from a coach''s public profile: the apply-to-coach edge function applies and confirms with the service role, only that coach reads the confirmed ones; any time after deploying the function, it adds its own two-factor policy when row 60 is in)',
        to_regclass('public.coach_applications') is not null
        and to_regprocedure('public.apply_to_coach(uuid, text, text, integer, numeric, numeric, numeric, numeric, date, text, text, text)') is not null
        and to_regprocedure('public.confirm_coach_application(text)') is not null
        and to_regprocedure('public.coach_applications_tidy()') is not null
        and to_regprocedure('public.apply_to_coach(uuid, text, text, integer, numeric, numeric, numeric, text, text)') is null
        and exists (select 1 from pg_trigger where tgname = 'trg_coach_applications_guard')
        and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'coach_applications'
              and policyname <> 'powa_mfa_aal2') = 3
        and coalesce(not has_table_privilege('anon', to_regclass('public.coach_applications'), 'select'), false)
        and coalesce(not has_table_privilege('authenticated', to_regclass('public.coach_applications'), 'insert'), false)
        and coalesce(not has_function_privilege('anon', to_regprocedure('public.apply_to_coach(uuid, text, text, integer, numeric, numeric, numeric, numeric, date, text, text, text)'), 'execute'), false)),
  (62, 'migration-results-optout-2026-10-31.sql  (a lifter keeps their name off their coach''s Results cards: profiles.name_on_results, only the lifter, an admin or the service role changes it)',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles'
                 and column_name = 'name_on_results' and data_type = 'boolean' and is_nullable = 'NO' and column_default = 'true')
        and exists (select 1 from pg_trigger where tgname = 'trg_profiles_results_name_guard')),
  (63, 'migration-coach-report-v2-2026-11-02.sql  (the Monday report, version 2: strength over 4 weeks, effort against what was written, their words waiting, the blocks to write next; draft weeks left out of the planned sessions; send-weekly-digest only; after rows 53 and 56, and again if either is ever run again)',
        to_regprocedure('public.program_weeks_left(jsonb)') is not null
        and to_regprocedure('public.programs_weeks_left(public.programs)') is not null
        and to_regprocedure('public.program_effort_sets(jsonb, date, date)') is not null
        and to_regprocedure('public.coach_week_effort(uuid[], date, date)') is not null
        and to_regprocedure('public.coach_threads_last(uuid[])') is not null
        and position('recent' in coalesce((select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.coach_week_stats(uuid[], date, date)')), '')) > 0
        and position('draft' in coalesce((select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.program_planned_per_week(jsonb)')), '')) > 0
        and coalesce(not has_function_privilege('authenticated', to_regprocedure('public.coach_week_effort(uuid[], date, date)'), 'execute'), false)
        and coalesce(not has_function_privilege('anon', to_regprocedure('public.coach_threads_last(uuid[])'), 'execute'), false)),
  (64, 'migration-coach-report-schedule-2026-11-02.sql  (each coach picks when the weekly report comes: Sunday evening or Monday morning, the hour, their time zone; email_preferences, the owner''s own row; then deploy send-weekly-digest, then sql/cron-coach-report-hourly-2026-11-02.sql)',
        (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'email_preferences'
          and column_name in ('report_day', 'report_hour', 'tz', 'report_sent_week')) = 4
        and exists (select 1 from pg_constraint where conname = 'email_preferences_report_day_check')
        and exists (select 1 from pg_constraint where conname = 'email_preferences_report_hour_check')
        and exists (select 1 from pg_constraint where conname = 'email_preferences_tz_check')
        and exists (select 1 from pg_trigger where tgname = 'trg_guard_email_prefs_report_week')),
  (65, 'migration-feedback-2026-11-03.sql  (the Feedback box: ideas and problem reports from every signed-in coach and lifter; the send-feedback edge function inserts with the service role, admins read them on admin.html; run it before deploying send-feedback; it adds its own two-factor policy when row 60 is in)',
        to_regclass('public.feedback') is not null
        and exists (select 1 from pg_trigger where tgname = 'trg_feedback_guard')
        and exists (select 1 from pg_constraint where conname = 'feedback_body_check')
        and exists (select 1 from pg_constraint where conname = 'feedback_context_check')
        and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'feedback'
              and policyname in ('feedback_insert', 'feedback_select', 'feedback_update', 'feedback_delete')) = 4
        and coalesce(not has_table_privilege('anon', to_regclass('public.feedback'), 'insert'), false)
        and coalesce(not has_table_privilege('anon', to_regclass('public.feedback'), 'select'), false)),
  (66, 'migration-avatars-limits-2026-11-17.sql  (the public avatars bucket takes only jpeg, png and webp pictures up to 2 MB; security audit 16 Nov, M5)',
        exists (select 1 from storage.buckets where id = 'avatars' and file_size_limit = 2097152
                 and allowed_mime_types @> array['image/jpeg', 'image/png', 'image/webp']
                 and allowed_mime_types <@ array['image/jpeg', 'image/png', 'image/webp'])),
  (67, 'migration-leaderboard-truth-2026-12-09.sql  (the public DOTS board takes only what the lifter''s own log backs up: name from the profile, latest weigh-in, total no higher than the best logged competition lifts, DOTS worked out by the database; audit 9 Dec TRUTH-03)',
        exists (select 1 from pg_trigger where tgname = 'trg_guard_leaderboard_entry')
        and exists (select 1 from pg_trigger where tgname = 'trg_sync_leaderboard_name')
        and to_regprocedure('public.powa_board_total(uuid)') is not null
        and to_regprocedure('public.powa_dots(numeric, numeric, text)') is not null),
  (68, 'migration-push-save-2026-12-09.sql  (turning notifications on works on a phone or browser another account used first: save_push_subscription; audit 9 Dec PROD-03)',
        to_regprocedure('public.save_push_subscription(text, text, text, text, text)') is not null
        and coalesce(not has_function_privilege('anon', to_regprocedure('public.save_push_subscription(text, text, text, text, text)'), 'execute'), false)),
  (69, 'migration-clubs-truth-2026-12-09.sql  (club boards and posts hold only lifts the member''s own log backs up; audit 9 Dec TRUTH-04)',
        exists (select 1 from pg_trigger where tgname = 'trg_guard_club_member_stats')
        and exists (select 1 from pg_trigger where tgname = 'trg_guard_club_post_lifts')
        and to_regprocedure('public.powa_club_week_cap(uuid, date)') is not null),
  (70, 'migration-content-filter-names-2026-12-09.sql  (the word filter also covers profile names, bios and handles and club display names, and stars swearing in club text; audit 9 Dec TRUTH-05)',
        exists (select 1 from pg_trigger where tgname = 'profiles_text_guard')
        and exists (select 1 from pg_trigger where tgname = 'club_members_text_guard')
        and exists (select 1 from pg_trigger where tgname = 'club_posts_text_mask')
        and exists (select 1 from pg_trigger where tgname = 'clubs_text_mask')),
  (71, 'migration-owner-alerts-2026-12-09.sql  (what the owner has been told about: new club reports and marketplace submissions are emailed to the admins every hour by send-weekly-digest; run before deploying it; audit 9 Dec TRUTH-06)',
        to_regclass('public.owner_alerts_sent') is not null
        and coalesce(not has_table_privilege('authenticated', to_regclass('public.owner_alerts_sent'), 'select'), false)),
  (72, 'migration-invite-age-2026-12-09.sql  (one rule for how long an invite works: the join page, typing the code and the plan''s seats all use powa_invite_days, 60; audit 9 Dec PROD-06)',
        to_regprocedure('public.powa_invite_days()') is not null
        and position('powa_invite_live' in coalesce((select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.claim_invite(text)')), '')) > 0
        and position('powa_invite_live' in coalesce((select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.invite_preview(text)')), '')) > 0
        and position('powa_invite_live' in coalesce((select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.guard_invite_seats()')), '')) > 0),
  (73, 'migration-db-hygiene-2026-12-09.sql  (every foreign key has an index, and session_notes has one coach read policy; audit 9 Dec PROD-22; false again later only if a new foreign key comes without an index: run it again)',
        not exists (select 1 from pg_constraint c join pg_namespace n on n.oid = c.connamespace
                     where c.contype = 'f' and n.nspname = 'public'
                       and not exists (select 1 from pg_index i where i.indrelid = c.conrelid
                                        and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(c.conkey)] = c.conkey::int2[]))
        and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'session_notes' and policyname = 'notes_coach_read')),
  (74, 'migration-claim-invite-reconnect.sql  (claim_invite links a lifter who left a coach; superseded by rows 22, 24 and 72, which redefine it)',
        to_regprocedure('public.claim_invite(text)') is not null),
  (75, 'migration-client-errors.sql  (the error log the send-client-error function writes)',
        to_regclass('public.client_errors') is not null),
  (76, 'migration-client-errors-admin-read.sql  (admins read the error log)',
        exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'client_errors' and cmd in ('SELECT', 'ALL') and qual like '%is_admin%')),
  (77, 'migration-clubs-admin.sql  (admins read, edit and delete any club)',
        exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'clubs' and cmd = 'DELETE' and qual like '%is_admin%')),
  (78, 'migration-coach-profile.sql  (avatar_url + country_code, and the avatars bucket''s owner policies)',
        -- What this file leaves today: migration-limits-2026-10-22.sql (row 26) replaced its avatars_public_read with
        -- avatars_owner_read (the bucket stopped listing every uploader), so either read policy counts (10 Dec).
        (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'profiles'
          and column_name in ('avatar_url', 'country_code')) = 2
        and (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
          and policyname in ('avatars_owner_insert', 'avatars_owner_update', 'avatars_owner_delete')) = 3
        and exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
          and policyname in ('avatars_public_read', 'avatars_owner_read'))),
  (79, 'migration-coach-requests.sql',
        to_regclass('public.coach_requests') is not null),
  (80, 'migration-directory-hidden.sql',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'directory_hidden')),
  (81, 'migration-e1rm-v2-2026-11-20.sql  (tighter e1RM estimates; the stored ones kept as e1rm_comp_v1)',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'workout_logs' and column_name = 'e1rm_comp_v1')
        and to_regprocedure('public.powa_e1rm_v2(numeric, integer, numeric)') is not null),
  (82, 'migration-email-optin-2026-10-22.sql  (product emails off unless chosen)',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'email_preferences' and column_name = 'product_emails'
                 and column_default = 'false')),
  (83, 'migration-feedback-checkins.sql  (weekly check-ins; the coach writes on session notes)',
        to_regclass('public.checkins') is not null),
  (84, 'migration-form-checks-rls-fix.sql  (the form-checks bucket''s read policy)',
        exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'fc_obj_read')),
  (85, 'migration-instagram.sql',
        (select count(*) from information_schema.columns where table_schema = 'public' and column_name = 'instagram' and table_name in ('profiles', 'club_members')) = 2),
  (86, 'migration-marketplace.sql',
        to_regclass('public.marketplace_programs') is not null),
  (87, 'migration-marketplace-1rm.sql',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'marketplace_programs' and column_name = 'reference_1rms')),
  (88, 'migration-marketplace-taxonomy.sql',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'marketplace_programs' and column_name = 'category')),
  (89, 'migration-messages-realtime.sql  (messages in Realtime)',
        exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages')),
  (90, 'migration-notification-prefs.sql',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'email_preferences' and column_name = 'push_messages')),
  (91, 'migration-profiles-privilege-guard.sql  (a user can''t raise their own plan or make themselves admin)',
        exists (select 1 from pg_trigger where tgname = 'trg_guard_profile_privileged_cols')),
  (92, 'migration-profiles-rls.sql  (who may update a profile)',
        exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and cmd = 'UPDATE')),
  (93, 'migration-referral-rewards.sql',
        to_regclass('public.referral_reward_claims') is not null),
  (94, 'migration-rls-hardening.sql  (a coach can''t publish their own marketplace listing)',
        exists (select 1 from pg_trigger where tgname = 'mp_prevent_self_publish_trig')),
  (95, 'migration-rls-hardening-2.sql  (only a buyer reviews a program)',
        exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'program_reviews' and cmd = 'INSERT' and with_check like '%program_sales%')),
  (96, 'migration-self-coached.sql  (a lifter writes their own program; its policy was later merged under another name, row 55)',
        exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'programs' and cmd in ('ALL', 'INSERT') and coalesce(qual, '') || coalesce(with_check, '') like '%athlete_id%')),
  (97, 'migration-set-fields-2026-10-22.sql',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programs' and column_name = 'set_fields')
        and exists (select 1 from pg_trigger where tgname = 'programs_guard_set_fields')),
  (98, 'migration-subscription-columns.sql',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'ls_subscription_id')),
  (99, 'migration-tier-enforcement.sql  (the athlete limit per plan, in the database)',
        exists (select 1 from pg_trigger where tgname = 'trg_enforce_athlete_limit')),
  (100, 'migration-marketplace-checkout-check-2026-12-09.sql  (a listing sells only through a checked live checkout at its own price: ls_test_mode, ls_price_cents, admin only; 9 Dec audit PAY-08)',
        (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'marketplace_programs'
          and column_name in ('ls_test_mode', 'ls_price_cents')) = 2
        and exists (select 1 from pg_constraint where conname = 'marketplace_programs_ls_price_cents_check')
        and exists (select 1 from pg_trigger where tgname = 'mp_guard_checkout_check_trig')
        -- has_column_privilege, not information_schema.column_privileges: that view shows a role only its own grants, so the
        -- read-only role this file is run as saw 0 of the 4 and the row read false on a database that had them (10 Dec)
        and has_column_privilege('anon', 'public.marketplace_programs', 'ls_test_mode', 'select')
        and has_column_privilege('anon', 'public.marketplace_programs', 'ls_price_cents', 'select')
        and has_column_privilege('authenticated', 'public.marketplace_programs', 'ls_test_mode', 'select')
        and has_column_privilege('authenticated', 'public.marketplace_programs', 'ls_price_cents', 'select')),
  (101, 'migration-train-like-2026-12-10.sql  ("Train like": featured lifters, platform listings and the lifter''s share; the agreement and the share never public; TLX-01)',
        to_regclass('public.featured_lifters') is not null
        and (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'marketplace_programs'
          and column_name in ('seller', 'featured_lifter_id', 'lifter_share_pct')) = 3
        and (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'program_sales'
          and column_name in ('seller', 'featured_lifter_id', 'lifter_payout_cents')) = 3
        and exists (select 1 from pg_trigger where tgname = 'mp_guard_platform_listing_trig')
        and exists (select 1 from pg_trigger where tgname = 'featured_lifter_offsale_trig')
        and exists (select 1 from pg_constraint where conname = 'featured_lifters_published_needs_agreement')
        -- has_column_privilege (see row 100): the public reads the seller and the lifter, never the agreement or the share
        and has_column_privilege('anon', 'public.marketplace_programs', 'seller', 'select')
        and has_column_privilege('anon', 'public.marketplace_programs', 'featured_lifter_id', 'select')
        and has_column_privilege('authenticated', 'public.marketplace_programs', 'seller', 'select')
        and has_column_privilege('authenticated', 'public.marketplace_programs', 'featured_lifter_id', 'select')
        and not has_column_privilege('anon', 'public.marketplace_programs', 'lifter_share_pct', 'select')
        and not has_column_privilege('authenticated', 'public.marketplace_programs', 'lifter_share_pct', 'select')
        and not has_column_privilege('anon', 'public.featured_lifters', 'agreement_on_file', 'select')
        and not has_column_privilege('authenticated', 'public.featured_lifters', 'agreement_on_file', 'select')
        and not has_column_privilege('anon', 'public.featured_lifters', 'agreement_note', 'select')
        and not has_column_privilege('authenticated', 'public.featured_lifters', 'agreement_note', 'select')
        and not has_column_privilege('anon', 'public.featured_lifters', 'share_pct', 'select')
        and not has_column_privilege('authenticated', 'public.featured_lifters', 'share_pct', 'select')
        and (to_regprocedure('public.powa_mfa_ok()') is null
          or exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'featured_lifters' and policyname = 'powa_mfa_aal2'))),
  (102, 'migration-coach-takes-slot-2026-12-10.sql  (a coach can give a program to their lifter who has one of their own: it is kept as a past block first; WALK2-F1)',
        to_regprocedure('public.coach_take_program_slot(uuid)') is not null
        -- has_function_privilege (see row 100): any signed-in caller may run it (it checks the coach itself), anon never
        and has_function_privilege('authenticated', 'public.coach_take_program_slot(uuid)', 'execute')
        and not has_function_privilege('anon', 'public.coach_take_program_slot(uuid)', 'execute')),
  (103, 'migration-review-fixes-2026-12-10.sql  (the 10 Dec review: real names never refused at sign-up, whole-word filter (REV-S03); a lifter''s own program always kept, theirs only, the coach asks first and Undo gives it back (REV-S01, S06); sales private column by column, test sales and refunds after payout marked (REV-S02, S05, S07, S08); after rows 70 and 100-102)',
        exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'powa_name_blocked')
        and exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'powa_profile_text_guard'
          and p.prosrc like '%tg_op = ''UPDATE'' and new.name is distinct from old.name and public.powa_name_blocked%')
        -- REV-S01/S06: the lifter's program is always kept, readable by the lifter only; the coach asks first, Undo gives it back
        and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'program_blocks' and column_name = 'lifter_only')
        and to_regprocedure('public.coach_program_slot(uuid)') is not null
        and has_function_privilege('authenticated', 'public.coach_program_slot(uuid)', 'execute')
        and to_regprocedure('public.coach_give_back_program_slot(uuid)') is not null
        and has_function_privilege('authenticated', 'public.coach_give_back_program_slot(uuid)', 'execute')
        and to_regprocedure('public.lifter_moved_blocks()') is not null
        and not has_column_privilege('authenticated', 'public.program_blocks', 'moved_row', 'insert')
        -- REV-S02/S07/S08: sales read column by column (never the lifter's payout or the fee), the admin through admin_sales();
        -- test sales and refunds after payout marked. CASE so a database without the columns reads false, not an error.
        and case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'program_sales'
                        and column_name in ('test_mode', 'refunded_at', 'lifter_payout_cents', 'platform_fee_cents')) = 4
                 then not has_column_privilege('authenticated', 'public.program_sales', 'lifter_payout_cents', 'select')
                      and not has_column_privilege('authenticated', 'public.program_sales', 'platform_fee_cents', 'select')
                      and has_column_privilege('authenticated', 'public.program_sales', 'test_mode', 'select')
                      and not has_any_column_privilege('anon', 'public.program_sales', 'select')
                 else false end
        and to_regprocedure('public.admin_sales()') is not null
        -- REV-S05: the lifter's share is still not public (re-running migration-security-2026-10-20.sql keeps it so)
        and case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'marketplace_programs' and column_name = 'lifter_share_pct')
                 then not has_column_privilege('anon', 'public.marketplace_programs', 'lifter_share_pct', 'select') else false end
        -- the board: a set without an RPE counts at RPE 10 (review, suspected and confirmed)
        and exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'powa_board_total'
          and p.prosrc like '%between 1 and 10%')),
  (104, 'migration-apple-programs-2026-12-13.sql  (marketplace programs bought in the iPhone app with Apple in-app purchase: a listing''s App Store product id, Apple sales recorded once per transaction with Apple''s cut on the row, refunds voided; after rows 101 and 103)',
        -- CASE so a database without the columns reads false, not an error (has_column_privilege raises on a missing column)
        case when (select count(*) from information_schema.columns where table_schema = 'public'
                    and ((table_name = 'marketplace_programs' and column_name = 'apple_product_id')
                      or (table_name = 'program_sales' and column_name in ('provider', 'apple_transaction_id', 'store_fee_bps', 'store_fee_cents')))) = 5
             then has_column_privilege('anon', 'public.marketplace_programs', 'apple_product_id', 'select')
                  and has_column_privilege('authenticated', 'public.marketplace_programs', 'apple_product_id', 'select')
                  and has_column_privilege('authenticated', 'public.program_sales', 'provider', 'select')
                  and has_column_privilege('authenticated', 'public.program_sales', 'store_fee_cents', 'select')
                  and not has_column_privilege('authenticated', 'public.program_sales', 'apple_transaction_id', 'select')
                  and not has_any_column_privilege('anon', 'public.program_sales', 'select')
             else false end
        and exists (select 1 from pg_constraint where conname = 'program_sales_apple_transaction_id_key')
        and exists (select 1 from pg_constraint where conname = 'marketplace_programs_apple_product_id_key')
        and exists (select 1 from pg_trigger where tgname = 'mp_guard_apple_product_trig' and not tgisinternal)
        and to_regprocedure('public.apple_program_sale_record(jsonb)') is not null
        and not has_function_privilege('authenticated', 'public.apple_program_sale_record(jsonb)', 'execute')
        and not has_function_privilege('anon', 'public.apple_program_sale_record(jsonb)', 'execute')
        and to_regprocedure('public.apple_program_sale_refund(text,boolean)') is not null
        and not has_function_privilege('authenticated', 'public.apple_program_sale_refund(text,boolean)', 'execute')),
  (105, 'migration-invite-program-2026-12-13.sql  (a program written for an invited lifter waits for them and becomes theirs when they join; coach-only drafts; WIDE-C05; after rows 72 and 103, then row 60 again)',
        -- CASE: a database without the table or the functions reads false, not an error
        case when to_regclass('public.invite_programs') is not null and to_regprocedure('public.invite_program_seen(text)') is not null
               and to_regprocedure('public.lifter_invite_programs()') is not null
             then exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'invite_programs' and policyname = 'invite_programs_insert')
                  and exists (select 1 from pg_trigger where tgname = 'invite_program_hand_over' and tgrelid = to_regclass('public.invites'))
                  and exists (select 1 from pg_trigger where tgname = 'invite_programs_on_invite_delete' and tgrelid = to_regclass('public.invites'))
                  -- the coach never writes when or to whom it landed; anon reads nothing
                  and not has_column_privilege('authenticated', 'public.invite_programs', 'landed_at', 'update')
                  and not has_any_column_privilege('anon', 'public.invite_programs', 'select')
                  and has_function_privilege('authenticated', 'public.invite_program_seen(text)', 'execute')
                  and not has_function_privilege('anon', 'public.invite_program_seen(text)', 'execute')
             else false end),
  (106, 'migration-purchase-safety-2026-12-13.sql  (a paid program always reaches an account: checkout tokens, held orders the buyer claims at sign-in or the admin delivers, the purchase email once per sale; after row 104, then row 60 again)',
        -- CASE: a database without the tables or the functions reads false, not an error
        case when to_regclass('public.program_checkouts') is not null and to_regclass('public.program_sale_holds') is not null
               and to_regprocedure('public.program_checkout_start(uuid)') is not null and to_regprocedure('public.claim_held_purchases()') is not null
               and to_regprocedure('public.admin_hold_deliver(uuid,text)') is not null and to_regprocedure('public._program_hold_to_sale(uuid,uuid,text)') is not null
             then exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'program_sales' and column_name = 'purchase_email_at')
                  and has_function_privilege('authenticated', 'public.program_checkout_start(uuid)', 'execute')
                  and not has_function_privilege('anon', 'public.program_checkout_start(uuid)', 'execute')
                  and not has_function_privilege('authenticated', 'public._program_hold_to_sale(uuid,uuid,text)', 'execute')
                  and not has_any_column_privilege('anon', 'public.program_sale_holds', 'select')
                  and not has_column_privilege('authenticated', 'public.program_sales', 'checkout_email', 'select')
                  and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'program_sale_holds' and policyname = 'program_sale_holds_admin')
             else false end),
  (107, 'migration-lifter-decisions-2026-12-13.sql  (Find a coach lists only coaches with a bio who turned on Show me in Find a coach: profiles.directory_listed; D30; after row 15)',
        -- CASE: a database without the column or the function reads false, not an error
        case when exists (select 1 from information_schema.columns
                           where table_schema = 'public' and table_name = 'profiles' and column_name = 'directory_listed')
               and to_regprocedure('public.list_public_coaches()') is not null
             then coalesce(position('directory_listed' in pg_get_function_result(to_regprocedure('public.list_public_coaches()'))) > 0, false)
                  and has_function_privilege('anon', 'public.list_public_coaches()', 'execute')
                  and has_column_privilege('authenticated', 'public.profiles', 'directory_listed', 'update')
             else false end),
  (108, 'migration-referrals-2026-12-13.sql  (D11: the admin checks each referral and approves each reward before any plan is given; the referrer reads first names and states only; after the two referral files and the payments file)',
        case when to_regprocedure('public.admin_referrals()') is not null and to_regprocedure('public.my_referral_status()') is not null
             then exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'referrals' and column_name = 'review_status')
                  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'referral_reward_claims' and column_name = 'prior_plan')
                  and to_regprocedure('public.admin_referral_reward_decide(uuid,text,text)') is not null
                  and to_regprocedure('public.admin_referral_reward_revoke(uuid,text)') is not null
                  and not has_table_privilege('authenticated', 'public.referrals', 'select')
                  and not has_table_privilege('authenticated', 'public.referral_reward_claims', 'select')
                  and not has_function_privilege('anon', 'public.my_referral_status()', 'execute')
                  and not has_function_privilege('authenticated', 'public.powa_referral_facts()', 'execute')
             else false end),
  (109, 'migration-meet-corrections-2026-12-13.sql  (editable meet attempts: a self-coached lifter plans their own attempts; a finished meet''s called attempt corrected through "Edit results"; after row 44)',
        to_regprocedure('public.meet_plan_is_mine(uuid)') is not null
        and to_regprocedure('public.correct_meet_day_attempt(uuid, uuid, text, integer, numeric, text)') is not null
        and has_function_privilege('authenticated', 'public.correct_meet_day_attempt(uuid, uuid, text, integer, numeric, text)', 'execute')
        and not has_function_privilege('anon', 'public.correct_meet_day_attempt(uuid, uuid, text, integer, numeric, text)', 'execute')
        and exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'meets_attempt_plan_guard'
          and p.prosrc like '%meet_plan_is_mine%')),
  (110, 'migration-coach-decisions-2026-12-13.sql  (the coach decides what a leaving lifter keeps: leaver_keeps_program, coach_release_lifter(uuid, boolean); Undo after Approve re-opens the request; an invite''s program lands with a start date; D14, D25, D26; after rows 59, 103 and 105)',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'leaver_keeps_program')
        and to_regprocedure('public.coach_release_lifter(uuid, boolean)') is not null
        and has_function_privilege('authenticated', 'public.coach_release_lifter(uuid, boolean)', 'execute')
        and not has_function_privilege('anon', 'public.coach_release_lifter(uuid, boolean)', 'execute')
        and to_regprocedure('public.my_coach_leaver_keeps()') is not null
        and to_regprocedure('public.reopen_schedule_request(uuid)') is not null
        and not has_function_privilege('anon', 'public.reopen_schedule_request(uuid)', 'execute')
        and exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'programs_release_on_coach_change'
          and p.prosrc like '%powa_logged_only%')
        -- an invite's program lands with a start date, where invites can carry a program (row 105)
        and (to_regclass('public.invite_programs') is null
             or exists (select 1 from pg_trigger where tgname = 'invite_program_landed_start' and tgrelid = to_regclass('public.invite_programs')))),
  (111, 'migration-apple-sandbox-grants-2026-12-13.sql  (D8: which coach plans came from a free Apple test purchase; apple-iap writes it, admins read it; then row 60 again)',
        case when to_regclass('public.apple_sandbox_grants') is not null
             then exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'apple_sandbox_grants' and policyname = 'apple_sandbox_grants_select')
                  and not has_table_privilege('anon', 'public.apple_sandbox_grants', 'select')
                  and not has_table_privilege('authenticated', 'public.apple_sandbox_grants', 'insert')
             else false end),
  (112, 'migration-coach-page-2026-12-14.sql  (a coach''s public page at powalifta.com/@handle: coach_pages, held old handles, the lifter''s own consent and testimonial; coach_page_public() reads only a published page''s public fields; after rows 44 and 107; then row 60 again)',
        case when to_regclass('public.coach_pages') is not null and to_regclass('public.coach_page_lifters') is not null and to_regclass('public.coach_handle_holds') is not null
             then to_regprocedure('public.coach_page_public(text, uuid)') is not null
                  and has_function_privilege('anon', 'public.coach_page_public(text, uuid)', 'execute')
                  and to_regprocedure('public.coach_handle_available(text)') is not null
                  and not has_function_privilege('anon', 'public.coach_handle_available(text)', 'execute')
                  and not has_table_privilege('anon', 'public.coach_pages', 'select')
                  and not has_table_privilege('anon', 'public.coach_page_lifters', 'select')
                  and not has_table_privilege('authenticated', 'public.coach_handle_holds', 'select')
                  and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_page_lifters' and policyname = 'coach_page_lifters_insert')
                  and exists (select 1 from pg_trigger where tgname = 'trg_coach_page_lifters_guard')
                  and exists (select 1 from pg_trigger where tgname = 'trg_coach_pages_guard')
             else false end),
  (113, 'migration-retention-2026-12-14.sql  (cash back for a paying coach''s referral reward, Mark refunded; archive a lifter as a frozen record, invite back; 14 days of grace when a roster is over its plan; after rows 108 and 110; then row 60 again)',
        case when to_regclass('public.coach_archives') is not null
             then exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_archives' and policyname = 'coach_archives_select')
                  and not has_table_privilege('authenticated', 'public.coach_archives', 'insert')
                  and not has_table_privilege('authenticated', 'public.coach_archives', 'update')
                  and to_regprocedure('public.coach_archive_lifter(uuid)') is not null
                  and has_function_privilege('authenticated', 'public.coach_archive_lifter(uuid)', 'execute')
                  and not has_function_privilege('anon', 'public.coach_archive_lifter(uuid)', 'execute')
                  and to_regprocedure('public.coach_roster_state()') is not null
                  and to_regprocedure('public.coach_roster_keep(uuid[])') is not null
                  and to_regprocedure('public.admin_referral_refund_mark(uuid, integer, date, text, text)') is not null
                  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'roster_over_since')
                  and exists (select 1 from pg_trigger where tgname = 'trg_powa_roster_on_plan')
             else false end),
  (114, 'migration-coach-staff-2026-12-19.sql  (BETA assistant coaches: coach_staff + coach_staff_lifters, written only through staff_* RPCs; additive <table>_staff_* read policies, an assistant''s message and program edit; never billing or private notes; then row 60 again)',
        case when to_regclass('public.coach_staff') is not null and to_regclass('public.coach_staff_lifters') is not null
             then to_regprocedure('public.powa_staff_head(uuid, boolean)') is not null
                  and to_regprocedure('public.staff_invite(text, text, boolean, uuid[])') is not null
                  and has_function_privilege('authenticated', 'public.staff_invite(text, text, boolean, uuid[])', 'execute')
                  and not has_function_privilege('anon', 'public.staff_invite(text, text, boolean, uuid[])', 'execute')
                  and to_regprocedure('public.staff_overview()') is not null
                  and to_regprocedure('public.my_coaches()') is not null
                  and to_regprocedure('public.staff_reply_form_check(uuid, text)') is not null
                  and not has_function_privilege('authenticated', 'public.powa_find_coach(text)', 'execute')
                  and not has_table_privilege('authenticated', 'public.coach_staff', 'insert')
                  and not has_table_privilege('authenticated', 'public.coach_staff_lifters', 'insert')
                  and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'workout_logs' and policyname = 'workout_logs_staff_select')
                  and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'messages' and policyname = 'messages_staff_insert')
                  and not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('client_billing', 'client_payments', 'coach_notes', 'intake') and policyname like '%staff%')
                  and not has_table_privilege('authenticated', 'public.coach_staff', 'select')
                  and exists (select 1 from pg_trigger where tgname = 'trg_powa_staff_on_coach_change')
                  and (to_regclass('public.programs') is null or exists (select 1 from pg_trigger where tgname = 'programs_guard_staff'))
                  and (to_regclass('public.messages') is null or exists (select 1 from pg_trigger where tgname = 'messages_guard_staff'))
             else false end),
  (115, 'migration-coach-handover-2026-12-19.sql  (BETA hand a lifter to another coach: coach_handovers, handover_start / accept (a free seat) / confirm (the lifter) / cancel / list; the program moves with the lifter, notes and the ledger stay; after row 114; then row 60 again)',
        case when to_regclass('public.coach_handovers') is not null
             then to_regprocedure('public.handover_start(uuid, text, text)') is not null
                  and to_regprocedure('public.handover_accept(uuid)') is not null
                  and to_regprocedure('public.handover_confirm(uuid)') is not null
                  and to_regprocedure('public.handover_cancel(uuid)') is not null
                  and to_regprocedure('public.handover_list()') is not null
                  and has_function_privilege('authenticated', 'public.handover_accept(uuid)', 'execute')
                  and not has_function_privilege('anon', 'public.handover_accept(uuid)', 'execute')
                  and not has_function_privilege('authenticated', 'public.powa_handover_complete(uuid)', 'execute')
                  and not has_table_privilege('authenticated', 'public.coach_handovers', 'insert')
                  and not has_table_privilege('authenticated', 'public.coach_handovers', 'update')
                  and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'coach_handovers_one_waiting')
                  and not has_table_privilege('authenticated', 'public.coach_handovers', 'select')
                  and exists (select 1 from pg_trigger where tgname = 'trg_powa_handover_on_coach_change')
             else false end),
  (116, 'migration-pay-links-2026-12-19.sql  ("Get paid", beta: the coach''s own payment link and How to pay me, the lifter''s due card, I''ve paid and the coach''s one-tap confirm; after the clients file; then row 60 again)',
        case when to_regclass('public.coach_pay_links') is not null and to_regclass('public.client_payment_claims') is not null
             then exists (select 1 from pg_constraint where conname = 'coach_pay_links_url_https')
                  and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_pay_links' and policyname = 'coach_pay_links_select')
                  and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'client_payment_claims' and policyname = 'client_payment_claims_select')
                  and not has_table_privilege('authenticated', 'public.coach_pay_links', 'insert')
                  and not has_table_privilege('authenticated', 'public.client_payment_claims', 'insert')
                  and not has_table_privilege('authenticated', 'public.client_payment_claims', 'update')
                  and to_regprocedure('public.my_payment_due()') is not null
                  and has_function_privilege('authenticated', 'public.my_payment_due()', 'execute')
                  and not has_function_privilege('anon', 'public.my_payment_due()', 'execute')
                  and to_regprocedure('public.lifter_claim_payment()') is not null
                  and to_regprocedure('public.coach_confirm_payment_claim(uuid, text)') is not null
                  and to_regprocedure('public.coach_save_pay_link(uuid, text, text)') is not null
             else false end)
)
select n, migration, applied from checks order by n;
