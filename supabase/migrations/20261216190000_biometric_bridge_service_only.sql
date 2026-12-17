-- استعادة حصر عمليات الجسر بدور الخدمة بعد منح EXECUTE الشامل للدوال.
-- لا تغيّر بيانات الأجهزة أو تعريف الدوال؛ الأغلفة تبقى متاحة للخدمة.
revoke execute on function app.biometric_bridge_authenticate(text, text),
  app.biometric_bridge_import(uuid, jsonb, jsonb, text)
  from public, anon, authenticated;
revoke execute on function public.biometric_bridge_authenticate_public(text, text),
  public.biometric_bridge_import_public(uuid, jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.biometric_bridge_authenticate_public(text, text),
  public.biometric_bridge_import_public(uuid, jsonb, jsonb, text)
  to service_role;
