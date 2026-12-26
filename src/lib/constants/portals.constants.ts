/** خريطة الأدوار → البوابات — mirror لـ docs/portals.md */
export const PORTALS = {
  PUBLIC: 'public',
  EMPLOYEE: 'employee',
  HR: 'hr',
  MANAGER: 'manager',
  FINANCE: 'finance',
  IT: 'it',
  ADMIN: 'admin',
  FIELD_OPS: 'field-ops',
  ADMIN_OPS: 'admin-ops',
  MAINTENANCE: 'maintenance',
  TRANSFER_STATION: 'transfer-station',
  EXECUTIVE: 'executive',
  DEPUTY: 'deputy',
  OPS_ROOM: 'ops-room',
  OPS_ROOM_MANAGER: 'ops-room-manager',
  COMPLAINTS: 'complaints',
  MEDIA: 'media',
  CENTRAL_GARAGE: 'central-garage',
  FOLLOW_UP: 'follow-up',
  BAGHDAD_AMANAH: 'baghdad-amanah',
} as const

export type PortalId = (typeof PORTALS)[keyof typeof PORTALS]

export interface PortalDefinition {
  id: PortalId
  path: string
  /** الأدوار المخوّلة بدخول هذه البوابة */
  allowedRoles: readonly string[]
  /** لون البوابة (متغير CSS في styles/portals.css) */
  colorVar: string
}

export const PORTAL_DEFINITIONS: readonly PortalDefinition[] = [
  { id: PORTALS.EMPLOYEE, path: '/employee', allowedRoles: ['employee'], colorVar: '--portal-employee' },
  { id: PORTALS.HR,       path: '/hr',       allowedRoles: ['hr_officer'], colorVar: '--portal-hr' },
  { id: PORTALS.MANAGER,  path: '/manager',  allowedRoles: ['department_manager'], colorVar: '--portal-manager' },
  { id: PORTALS.FINANCE,  path: '/finance',  allowedRoles: ['finance_officer'], colorVar: '--portal-finance' },
  { id: PORTALS.IT,       path: '/it',       allowedRoles: ['it_admin'], colorVar: '--portal-it' },
  { id: PORTALS.ADMIN,    path: '/admin',    allowedRoles: ['super_admin'], colorVar: '--portal-admin' },
  // ── البوابات السبع الجديدة (هيكل جاهز — الوحدات تُبنى لاحقاً) ──
  { id: PORTALS.FIELD_OPS,       path: '/field-ops',       allowedRoles: ['field_ops'], colorVar: '--portal-field-ops' },
  { id: PORTALS.ADMIN_OPS,       path: '/admin-ops',       allowedRoles: ['admin_ops'], colorVar: '--portal-admin-ops' },
  { id: PORTALS.MAINTENANCE,     path: '/maintenance',     allowedRoles: ['maintenance'], colorVar: '--portal-maintenance' },
  { id: PORTALS.TRANSFER_STATION, path: '/transfer-station', allowedRoles: ['transfer_station'], colorVar: '--portal-transfer-station' },
  { id: PORTALS.EXECUTIVE,       path: '/executive',       allowedRoles: ['executive_director'], colorVar: '--portal-executive' },
  { id: PORTALS.DEPUTY,          path: '/deputy',          allowedRoles: ['deputy_director'], colorVar: '--portal-deputy' },
  { id: PORTALS.OPS_ROOM,        path: '/ops-room',        allowedRoles: ['ops_room'], colorVar: '--portal-ops-room' },
  // 00400: بوابة مدير غرفة العمليات — الموافقات (إجازات/سلف/كشوفات) + تقارير الوقود (قراءة)
  { id: PORTALS.OPS_ROOM_MANAGER, path: '/ops-room-manager', allowedRoles: ['ops_room_manager'], colorVar: '--portal-ops-room-manager' },
  { id: PORTALS.COMPLAINTS, path: '/complaints', allowedRoles: ['complaints_officer'], colorVar: '--portal-complaints' },
  { id: PORTALS.MEDIA, path: '/media', allowedRoles: ['media_officer'], colorVar: '--portal-media' },
  { id: PORTALS.CENTRAL_GARAGE, path: '/central-garage', allowedRoles: ['central_garage_officer'], colorVar: '--portal-central-garage' },
  // 00259: بوابة المتابعة (متابعة العمال/الحاويات في نطاق مناطق أو قاطع كامل)
  { id: PORTALS.FOLLOW_UP, path: '/follow-up', allowedRoles: ['follow_up'], colorVar: '--portal-follow-up' },
  { id: PORTALS.BAGHDAD_AMANAH, path: '/baghdad-amanah', allowedRoles: ['baghdad_amanah'], colorVar: '--portal-baghdad-amanah' },
] as const

/**
 * البوابات التي تظهر في مبدّل الحساب — **بأدوار الحساب فقط**.
 * V-32 (قرار المستخدم): أُلغي استثناء `it_admin`؛ كل بوابة تُعرض لصاحب دورها وحده،
 * فلا تداخل ولا أخطاء عرض بين البوابات.
 */
export function portalsVisibleInSwitcher(roles: readonly string[]): PortalDefinition[] {
  return PORTAL_DEFINITIONS.filter((p) => p.allowedRoles.some((r) => roles.includes(r)))
}

/**
 * صلاحية فتح مسارات البوابات للحارس؛ لا تغيّر صلاحيات البيانات التي تقررها قاعدة البيانات.
 * V-32: بلا استثناء — الوصول بالدور الممنوح فقط (منح الدور يجري من /it/user-management).
 */
export function accessiblePortals(roles: readonly string[]): PortalDefinition[] {
  return PORTAL_DEFINITIONS.filter((p) => p.allowedRoles.some((r) => roles.includes(r)))
}
