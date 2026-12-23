/** تغطية SDK خطط الشركة: تحويل صفوف RPC إلى عقود الواجهة وتمرير وسائط الكتابة. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  type RpcError = { message: string; code?: string }
  type RpcResponse = { data: unknown; error: RpcError | null }
  const state = {
    response: { data: undefined as unknown, error: null as RpcError | null },
    calls: [] as Array<{ fn: string; args: unknown }>,
  }
  const rpc = vi.fn((fn: string, args: unknown): Promise<RpcResponse> => {
    state.calls.push({ fn, args })
    return Promise.resolve({ ...state.response })
  })
  const sdkGuard = vi.fn(async (operation: PromiseLike<RpcResponse>) => {
    const result = await operation
    if (result.error) throw new Error(result.error.message)
    return result.data
  })
  const sdkVoid = vi.fn(async (operation: PromiseLike<RpcResponse>) => {
    const result = await operation
    if (result.error) throw new Error(result.error.message)
  })
  return { state, rpc, sdkGuard, sdkVoid }
})

vi.mock('@sdk/client', () => ({
  supabase: { rpc: h.rpc },
  sdkGuard: h.sdkGuard,
  sdkVoid: h.sdkVoid,
}))

const { mapPlansSdk } = await import('@sdk/map-plans.sdk')

const respond = (data: unknown, error: { message: string; code?: string } | null = null) => {
  h.state.response = { data, error }
}
const lastCall = () => h.state.calls.at(-1)!

beforeEach(() => {
  h.state.response = { data: undefined, error: null }
  h.state.calls = []
  vi.clearAllMocks()
})

describe('قوالب الخطط', () => {
  it('يسرد القوالب ويطبّع الحقول الاختيارية', async () => {
    respond([
      {
        template_id: 'template-1',
        name: 'خطة المركز',
        description: 'وصف',
        current_version: 3,
        version_id: 'version-1',
        plan_count: 2,
        item_count: 4,
        zone_count: 2,
        updated_at: '2026-12-01T12:00:00Z',
      },
      {
        template_id: 'template-2',
        name: null,
        description: null,
        current_version: null,
        version_id: 'version-2',
        plan_count: null,
        item_count: null,
        zone_count: null,
        updated_at: null,
      },
    ])

    await expect(mapPlansSdk.templates()).resolves.toEqual([
      {
        templateId: 'template-1',
        name: 'خطة المركز',
        description: 'وصف',
        currentVersion: 3,
        versionId: 'version-1',
        planCount: 2,
        itemCount: 4,
        zoneCount: 2,
        updatedAt: '2026-12-01T12:00:00Z',
      },
      {
        templateId: 'template-2',
        name: '',
        description: null,
        currentVersion: 0,
        versionId: 'version-2',
        planCount: 0,
        itemCount: 0,
        zoneCount: 0,
        updatedAt: '',
      },
    ])
    expect(lastCall()).toEqual({ fn: 'map_plan_templates_list_v2', args: {} })
  })

  it('يعيد مصفوفة فارغة إذا لم تُعد القائمة صفوفاً', async () => {
    respond(null)
    await expect(mapPlansSdk.templates()).resolves.toEqual([])
  })

  it('يقرأ إصدار القالب وبنوده ويحسب العدد عند غياب item_count', async () => {
    respond([
      {
        template_id: 'template-1',
        name: 'خطة الأزقة',
        description: 'أسبوعية',
        version_id: 'version-1',
        version_no: 5,
        item_count: null,
        plans: [
          {
            plan_id: 'plan-1',
            name: 'الخطة الأساسية',
            plan_order: 1,
            item_count: 2,
            zone_count: 2,
            items: [
              {
                zone_id: 'zone-1',
                zone_code: 'Z1',
                zone_name: 'الكرادة',
                place_kind: 'alley',
                place_id: 'alley-1',
                place_code: 'A1',
                place_name: 'زقاق النخيل',
                mahalla_id: 'mahalla-1',
                mahalla_code: '901',
                street_kind: 'local',
              },
              {
                zone_id: 'zone-2',
                zone_code: null,
                zone_name: null,
                place_kind: 'street',
                place_id: 'street-1',
                place_code: null,
                place_name: null,
                mahalla_id: null,
                mahalla_code: null,
                street_kind: null,
              },
            ],
          },
        ],
      },
    ])

    await expect(mapPlansSdk.template('template-1')).resolves.toMatchObject({
      templateId: 'template-1',
      name: 'خطة الأزقة',
      description: 'أسبوعية',
      versionId: 'version-1',
      versionNo: 5,
      itemCount: 2,
      plans: [
        {
          planId: 'plan-1',
          name: 'الخطة الأساسية',
          planOrder: 1,
          itemCount: 2,
          zoneCount: 2,
          items: [
            {
              zone_id: 'zone-1',
              zone_code: 'Z1',
              zone_name: 'الكرادة',
              place_kind: 'alley',
              place_id: 'alley-1',
              place_code: 'A1',
              place_name: 'زقاق النخيل',
              mahalla_id: 'mahalla-1',
              mahalla_code: '901',
              street_kind: 'local',
            },
            {
              zone_id: 'zone-2',
              zone_code: '',
              zone_name: '',
              place_kind: 'street',
              place_id: 'street-1',
              place_code: '',
              place_name: null,
              mahalla_id: null,
              mahalla_code: null,
              street_kind: null,
            },
          ],
        },
      ],
    })
    expect(lastCall()).toEqual({
      fn: 'map_plan_template_get_v2',
      args: { p_template_id: 'template-1' },
    })
  })

  it('يعيد null للقالب الغائب ويتحمّل items غير المصفوفة', async () => {
    respond(null)
    await expect(mapPlansSdk.template('missing')).resolves.toBeNull()

    respond([
      {
        template_id: 'template-2',
        name: null,
        description: undefined,
        version_id: 'version-2',
        version_no: null,
        item_count: 7,
        plans: 'invalid',
      },
    ])
    await expect(mapPlansSdk.template('template-2')).resolves.toMatchObject({
      templateId: 'template-2',
      name: '',
      description: null,
      versionNo: 0,
      plans: [],
      itemCount: 7,
    })
  })

  it('ينشئ قالباً ويربط الوصف الفارغ بـ null', async () => {
    respond([{ template_id: 'template-1', version_id: 'version-1', version_no: null }])
    const plans = [
      {
        name: 'الخطة الأولى',
        items: [{ zone_id: 'zone-1', place_kind: 'street' as const, place_id: 'street-1' }],
      },
    ]
    await expect(
      mapPlansSdk.createTemplate({ name: 'قالب', description: '', plans }),
    ).resolves.toEqual({ templateId: 'template-1', versionId: 'version-1', versionNo: 0 })
    expect(lastCall()).toEqual({
      fn: 'map_plan_template_create',
      args: { p_name: 'قالب', p_description: null, p_items: plans },
    })
  })

  it('يمرّر خطط القالب مستقلة ويبلغ عن استجابة إنشاء فارغة', async () => {
    const plans = [
      {
        name: 'الخطة الأولى',
        items: [{ zone_id: 'zone-1', place_kind: 'street' as const, place_id: 'street-1' }],
      },
      {
        name: 'الخطة الثانية',
        items: [{ zone_id: 'zone-2', place_kind: 'alley' as const, place_id: 'alley-1' }],
      },
    ]
    respond([{ template_id: 'template-2', version_id: 'version-2', version_no: 2 }])
    await expect(
      mapPlansSdk.createTemplate({ name: 'قالب ثاني', description: 'وصف', plans }),
    ).resolves.toEqual({ templateId: 'template-2', versionId: 'version-2', versionNo: 2 })
    expect(lastCall()).toEqual({
      fn: 'map_plan_template_create',
      args: { p_name: 'قالب ثاني', p_description: 'وصف', p_items: plans },
    })

    respond([])
    await expect(
      mapPlansSdk.createTemplate({ name: 'قالب', description: '', plans }),
    ).rejects.toThrow('MAP_PLAN_SAVE_EMPTY')
  })

  it('ينشئ إصداراً جديداً عند التعديل ويمرّر خطط القالب والوصف الاختياري', async () => {
    const plans = [
      {
        name: 'الخطة الأولى',
        items: [{ zone_id: 'zone-1', place_kind: 'street' as const, place_id: 'street-1' }],
      },
      {
        name: 'الخطة الثانية',
        items: [{ zone_id: 'zone-2', place_kind: 'alley' as const, place_id: 'alley-1' }],
      },
    ]
    respond([{ template_id: 'template-1', version_id: 'version-2', version_no: 2 }])
    await expect(
      mapPlansSdk.updateTemplate({
        templateId: 'template-1',
        name: 'قالب معدّل',
        description: 'ملاحظة',
        plans,
      }),
    ).resolves.toEqual({ templateId: 'template-1', versionId: 'version-2', versionNo: 2 })
    expect(lastCall()).toEqual({
      fn: 'map_plan_template_update',
      args: {
        p_template_id: 'template-1',
        p_name: 'قالب معدّل',
        p_description: 'ملاحظة',
        p_items: plans,
      },
    })

    respond([{ template_id: 'template-1', version_id: 'version-3', version_no: null }])
    await expect(
      mapPlansSdk.updateTemplate({
        templateId: 'template-1',
        name: 'قالب معدّل',
        description: '',
        plans,
      }),
    ).resolves.toEqual({ templateId: 'template-1', versionId: 'version-3', versionNo: 0 })
    expect(lastCall().args).toMatchObject({ p_description: null, p_items: plans })

    respond([])
    await expect(
      mapPlansSdk.updateTemplate({
        templateId: 'template-1',
        name: 'قالب معدّل',
        description: '',
        plans,
      }),
    ).rejects.toThrow('MAP_PLAN_SAVE_EMPTY')
  })

  it('يؤرشف القالب باستدعاء RPC مستقل دون حذف نسخه', async () => {
    respond(null)
    await expect(mapPlansSdk.archiveTemplate('template-1')).resolves.toBeUndefined()
    expect(lastCall()).toEqual({
      fn: 'map_plan_template_archive',
      args: { p_template_id: 'template-1' },
    })

    respond(null, { message: 'MAP_PLAN_TEMPLATE_HAS_ACTIVE_ASSIGNMENTS' })
    await expect(mapPlansSdk.archiveTemplate('template-1')).rejects.toThrow(
      'MAP_PLAN_TEMPLATE_HAS_ACTIVE_ASSIGNMENTS',
    )
  })
})

describe('إسنادات الخطط', () => {
  it('يسرد الإسنادات ويحوّل الحقول الاختيارية', async () => {
    respond([
      {
        assignment_id: 'assignment-1',
        version_id: 'version-1',
        plan_id: 'plan-1',
        plan_name: 'الخطة اليومية',
        template_id: 'template-1',
        template_name: 'خطة المركز',
        version_no: 4,
        starts_on: '2026-12-01',
        ends_on: '2026-12-31',
        assignee_type: 'vehicle',
        assignee_id: 'vehicle-1',
        assignee_name: 'آلية 1',
        assignee_number: 'رقم 1',
        vehicle_id: 'vehicle-1',
        vehicle_name: 'ضاغطة',
        vehicle_db: 'DB-1',
        driver_employee_id: 'employee-1',
        driver_external_id: 'external-1',
        status: 'active',
        cancelled_on: '2026-12-05',
        cancel_reason: 'سبب',
        created_at: '2026-12-01T10:00:00Z',
        item_count: 8,
      },
      {
        assignment_id: 'assignment-2',
        version_id: 'version-2',
        plan_id: null,
        plan_name: null,
        template_id: 'template-2',
        template_name: null,
        version_no: null,
        starts_on: '2026-12-01',
        ends_on: '2026-12-31',
        assignee_type: 'external_driver',
        assignee_id: 'driver-2',
        assignee_name: null,
        assignee_number: null,
        vehicle_id: null,
        vehicle_name: null,
        vehicle_db: null,
        driver_employee_id: null,
        driver_external_id: null,
        status: 'cancelled',
        cancelled_on: null,
        cancel_reason: null,
        created_at: '2026-12-02T10:00:00Z',
        item_count: null,
      },
    ])

    const assignments = await mapPlansSdk.assignments()
    expect(assignments).toHaveLength(2)
    expect(assignments[0]).toMatchObject({
      assignmentId: 'assignment-1',
      planId: 'plan-1',
      planName: 'الخطة اليومية',
      templateName: 'خطة المركز',
      versionNo: 4,
      assigneeName: 'آلية 1',
      vehicleDb: 'DB-1',
      driverEmployeeId: 'employee-1',
      cancelReason: 'سبب',
      itemCount: 8,
    })
    expect(assignments[1]).toMatchObject({
      assignmentId: 'assignment-2',
      planId: '',
      planName: '',
      templateName: '',
      versionNo: 0,
      assigneeName: '',
      assigneeNumber: null,
      vehicleId: null,
      driverExternalId: null,
      cancelledOn: null,
      cancelReason: null,
      itemCount: 0,
    })
    expect(lastCall()).toEqual({ fn: 'map_plan_assignments_list_v2', args: {} })
  })

  it('يعيد قائمة فارغة إذا لم تُعد الإسنادات', async () => {
    respond(null)
    await expect(mapPlansSdk.assignments()).resolves.toEqual([])
  })

  it('يرسل معرّف الخطة عبر وسيط RPC القديم p_version_id دون اعتباره version_id', async () => {
    respond('assignment-1')
    await expect(
      mapPlansSdk.createAssignment({
        planId: 'selected-plan-id',
        assigneeType: 'employee_driver',
        assigneeId: 'driver-1',
        startsOn: '2026-12-01',
        endsOn: '2026-12-31',
      }),
    ).resolves.toBe('assignment-1')
    expect(lastCall()).toEqual({
      fn: 'map_plan_assignment_create',
      args: {
        p_version_id: 'selected-plan-id',
        p_assignee_type: 'employee_driver',
        p_assignee_id: 'driver-1',
        p_starts_on: '2026-12-01',
        p_ends_on: '2026-12-31',
      },
    })
  })

  it('يلغي الإسناد عبر sdkVoid ويحافظ على خطأ الخادم', async () => {
    await expect(
      mapPlansSdk.cancelAssignment('assignment-1', 'تغيير المسؤول'),
    ).resolves.toBeUndefined()
    expect(lastCall()).toEqual({
      fn: 'map_plan_assignment_cancel',
      args: { p_assignment_id: 'assignment-1', p_reason: 'تغيير المسؤول' },
    })

    respond(null, { message: 'MAP_PLAN_CANCEL_DENIED' })
    await expect(mapPlansSdk.cancelAssignment('assignment-1', 'سبب')).rejects.toThrow(
      'MAP_PLAN_CANCEL_DENIED',
    )
  })
})

describe('النتائج اليومية والتفاصيل', () => {
  it('يقرأ مخزون الأماكن غير المدرجة بنطاق التفعيل والفترة', async () => {
    respond([
      {
        zone_id: 'zone-1',
        zone_code: 'Z1',
        zone_name: 'الكرادة',
        place_kind: 'alley',
        place_id: 'alley-1',
        place_code: 'A1',
        place_name: 'زقاق النخيل',
        mahalla_code: '901',
        street_kind: null,
      },
    ])

    await expect(
      mapPlansSdk.unplannedPlaces('assignment-1', '2026-12-01', '2026-12-31'),
    ).resolves.toEqual([
      {
        zoneId: 'zone-1',
        zoneCode: 'Z1',
        zoneName: 'الكرادة',
        placeKind: 'alley',
        placeId: 'alley-1',
        placeCode: 'A1',
        placeName: 'زقاق النخيل',
        mahallaCode: '901',
        streetKind: null,
      },
    ])
    expect(lastCall()).toEqual({
      fn: 'map_plan_unplanned_places_get',
      args: { p_assignment_id: 'assignment-1', p_from: '2026-12-01', p_to: '2026-12-31' },
    })

    respond(null)
    await expect(
      mapPlansSdk.unplannedPlaces('assignment-1', '2026-12-01', '2026-12-31'),
    ).resolves.toEqual([])
  })

  it('يثبّت نتيجة اليوم بالـ assignment واليوم المحددين', async () => {
    respond('result-1')
    await expect(mapPlansSdk.evaluateDay('assignment-1', '2026-12-03')).resolves.toBe('result-1')
    expect(lastCall()).toEqual({
      fn: 'map_plan_day_evaluate',
      args: { p_assignment_id: 'assignment-1', p_day: '2026-12-03' },
    })
  })

  it('يسرد النتائج ويحوّل قيم اللقطة والسائقين الاختيارية', async () => {
    respond([
      {
        result_id: 'result-1',
        target_day: '2026-12-03',
        state: 'complete',
        incomplete_reason: 'مكتملة',
        planned_items: 6,
        confirmed_items: 4,
        uncertain_items: 1,
        missed_items: 1,
        visited_items: 5,
        compliance_pct: 66.7,
        any_visit_pct: 83.3,
        evaluated_at: '2026-12-04T01:00:00Z',
        assignee_name_snapshot: 'آلية 1',
        vehicle_name_snapshot: 'ضاغطة',
        vehicle_db_snapshot: 'DB-1',
        driver_names_snapshot: ['سائق أول', 17],
      },
      {
        result_id: 'result-2',
        target_day: '2026-12-02',
        state: 'incomplete',
        incomplete_reason: null,
        planned_items: null,
        confirmed_items: null,
        uncertain_items: null,
        missed_items: null,
        visited_items: null,
        compliance_pct: null,
        any_visit_pct: null,
        evaluated_at: null,
        assignee_name_snapshot: null,
        vehicle_name_snapshot: null,
        vehicle_db_snapshot: null,
        driver_names_snapshot: 'not-an-array',
      },
    ])

    const results = await mapPlansSdk.dailyResults('assignment-1', '2026-12-01', '2026-12-31')
    expect(results[0]).toMatchObject({
      resultId: 'result-1',
      plannedItems: 6,
      confirmedItems: 4,
      uncertainItems: 1,
      missedItems: 1,
      visitedItems: 5,
      compliancePct: 66.7,
      anyVisitPct: 83.3,
      driverNamesSnapshot: ['سائق أول', '17'],
    })
    expect(results[1]).toMatchObject({
      resultId: 'result-2',
      incompleteReason: null,
      plannedItems: 0,
      confirmedItems: null,
      uncertainItems: null,
      missedItems: null,
      visitedItems: null,
      compliancePct: null,
      anyVisitPct: null,
      evaluatedAt: '',
      assigneeNameSnapshot: '',
      vehicleNameSnapshot: null,
      vehicleDbSnapshot: null,
      driverNamesSnapshot: [],
    })
    expect(lastCall()).toEqual({
      fn: 'map_plan_daily_results_list',
      args: { p_assignment_id: 'assignment-1', p_from: '2026-12-01', p_to: '2026-12-31' },
    })
  })

  it('يعيد نتائج فارغة عند عدم وجود صفوف', async () => {
    respond(null)
    await expect(
      mapPlansSdk.dailyResults('assignment-1', '2026-12-01', '2026-12-31'),
    ).resolves.toEqual([])
  })

  it('يقرأ عناصر النتيجة مع القيم العددية والاختيارية', async () => {
    respond([
      {
        item_id: 'item-1',
        item_order: 2,
        zone_code: 'Z1',
        zone_name: 'الكرادة',
        place_kind: 'alley',
        place_code: 'A1',
        place_name: 'زقاق النخيل',
        mahalla_code: '901',
        street_kind: 'local',
        outcome: 'confirmed',
        visits_count: 2,
        confirmed_visits: 2,
        uncertain_visits: 0,
        vehicles_count: 1,
        first_visit_at: '2026-12-03T07:00:00Z',
        last_visit_at: '2026-12-03T07:10:00Z',
        dwell_seconds: 600,
        exception_reason: 'تم التحقق',
      },
      {
        item_id: 'item-2',
        item_order: null,
        zone_code: null,
        zone_name: null,
        place_kind: 'street',
        place_code: null,
        place_name: null,
        mahalla_code: null,
        street_kind: null,
        outcome: 'unknown',
        visits_count: null,
        confirmed_visits: null,
        uncertain_visits: null,
        vehicles_count: null,
        first_visit_at: null,
        last_visit_at: null,
        dwell_seconds: null,
        exception_reason: null,
      },
    ])

    const items = await mapPlansSdk.dailyItems('result-1')
    expect(items[0]).toMatchObject({
      itemId: 'item-1',
      itemOrder: 2,
      zoneCode: 'Z1',
      placeKind: 'alley',
      outcome: 'confirmed',
      visitsCount: 2,
      confirmedVisits: 2,
      uncertainVisits: 0,
      vehiclesCount: 1,
      dwellSeconds: 600,
      exceptionReason: 'تم التحقق',
    })
    expect(items[1]).toMatchObject({
      itemId: 'item-2',
      itemOrder: 0,
      zoneCode: '',
      zoneName: '',
      placeCode: '',
      placeName: null,
      mahallaCode: null,
      streetKind: null,
      outcome: 'unknown',
      visitsCount: null,
      confirmedVisits: null,
      uncertainVisits: null,
      vehiclesCount: null,
      firstVisitAt: null,
      lastVisitAt: null,
      dwellSeconds: null,
      exceptionReason: null,
    })
    expect(lastCall()).toEqual({
      fn: 'map_plan_daily_items_get',
      args: { p_result_id: 'result-1' },
    })
  })

  it('يعيد تفاصيل فارغة عند عدم وجود صفوف ويحفظ الاستثناء', async () => {
    respond(null)
    await expect(mapPlansSdk.dailyItems('result-1')).resolves.toEqual([])

    respond(undefined)
    await expect(mapPlansSdk.setException('item-1', 'إغلاق موثق')).resolves.toBeUndefined()
    expect(lastCall()).toEqual({
      fn: 'map_plan_day_exception_set',
      args: { p_item_id: 'item-1', p_reason: 'إغلاق موثق' },
    })
  })
})
