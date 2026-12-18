-- 0006: performance only, no behaviour change. Flagged by the Supabase advisor on staging.
-- 1) Policies call auth.uid() once per statement instead of once per row.
-- 2) Every foreign key gets a covering index, so deletes and joins don't scan whole tables.
-- Rollback: drop the indexes named *_fk below and restore the policies from 0002. Safe to re-run.

alter policy own_profile_read on public.profiles using (user_id = (select auth.uid()));
alter policy own_profile_insert on public.profiles with check (user_id = (select auth.uid()));
alter policy own_profile_update on public.profiles
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy self_or_owner_read on public.memberships
  using ((user_id = (select auth.uid())
          and app.membership_id(workspace_id, array['owner', 'client']::public.member_role[]) = id)
         or app.is_owner(workspace_id));

create index if not exists checkin_answers_questionnaire_id_question_key_option_key_fk on public.checkin_answers (questionnaire_id, question_key, option_key);
create index if not exists checkin_answers_workspace_id_checkin_id_fk on public.checkin_answers (workspace_id, checkin_id);
create index if not exists checkin_review_items_template_id_fk on public.checkin_review_items (template_id);
create index if not exists checkin_review_items_workspace_id_checkin_id_fk on public.checkin_review_items (workspace_id, checkin_id);
create index if not exists checkin_reviews_workspace_id_reviewer_id_fk on public.checkin_reviews (workspace_id, reviewer_id);
create index if not exists client_metric_settings_metric_key_fk on public.client_metric_settings (metric_key);
create index if not exists client_profiles_workspace_id_membership_id_fk on public.client_profiles (workspace_id, membership_id);
create index if not exists client_targets_metric_key_fk on public.client_targets (metric_key);
create index if not exists client_targets_workspace_id_client_id_fk on public.client_targets (workspace_id, client_id);
create index if not exists client_targets_workspace_id_set_by_fk on public.client_targets (workspace_id, set_by);
create index if not exists coach_approvals_workspace_id_fk on public.coach_approvals (workspace_id);
create index if not exists invitations_consumed_by_fk on public.invitations (consumed_by);
create index if not exists invitations_workspace_id_invited_by_fk on public.invitations (workspace_id, invited_by);
create index if not exists metric_observations_metric_key_fk on public.metric_observations (metric_key);
create index if not exists notifications_workspace_id_recipient_id_fk on public.notifications (workspace_id, recipient_id);
create index if not exists programme_assignments_workspace_id_client_id_fk on public.programme_assignments (workspace_id, client_id);
create index if not exists programme_assignments_workspace_id_version_id_fk on public.programme_assignments (workspace_id, version_id);
create index if not exists programme_sessions_workspace_id_version_id_fk on public.programme_sessions (workspace_id, version_id);
create index if not exists programme_versions_workspace_id_programme_id_fk on public.programme_versions (workspace_id, programme_id);
create index if not exists session_exercises_exercise_id_fk on public.session_exercises (exercise_id);
create index if not exists session_exercises_workspace_id_session_id_fk on public.session_exercises (workspace_id, session_id);
create index if not exists set_logs_exercise_id_fk on public.set_logs (exercise_id);
create index if not exists set_logs_workspace_id_workout_id_fk on public.set_logs (workspace_id, workout_id);
create index if not exists weekly_checkins_questionnaire_id_fk on public.weekly_checkins (questionnaire_id);
create index if not exists weekly_checkins_workspace_id_client_id_fk on public.weekly_checkins (workspace_id, client_id);
create index if not exists workout_logs_workspace_id_session_id_fk on public.workout_logs (workspace_id, session_id);
create index if not exists workout_logs_workspace_id_version_id_fk on public.workout_logs (workspace_id, version_id);
create index if not exists workspace_subscriptions_plan_fk on public.workspace_subscriptions (plan);
