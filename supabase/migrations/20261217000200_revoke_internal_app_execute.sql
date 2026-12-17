-- Internal app implementations remain callable only through their public SECURITY DEFINER wrappers.
-- 00415 grants every app function to authenticated for RLS, overriding the narrower revokes in 00341/00352/00367.
revoke all on function app.approval_my_tasks_chain_00367() from public, anon, authenticated;
revoke all on function app.disclosure_get_scoped_00367(uuid) from public, anon, authenticated;

-- Direct invocation would bypass the approved HR attendance-edit workflow.
revoke all on function app.attendance_edit_apply(uuid) from public, anon, authenticated;
revoke all on function app.attendance_edit_notify_hr(uuid) from public, anon, authenticated;
revoke all on function app.attendance_edit_apply_day_00351_raw(uuid, date, timestamptz, timestamptz, text, text) from public, anon, authenticated;
revoke all on function app.hr_apply_punch_correction(uuid, date, timestamptz, timestamptz, text, text, boolean) from public, anon, authenticated;
revoke all on function app.attendance_edit_apply_day(uuid, date, timestamptz, timestamptz, text, text) from public, anon, authenticated;
revoke all on function app.hr_missing_punch_context(uuid, date, boolean) from public, anon, authenticated;
