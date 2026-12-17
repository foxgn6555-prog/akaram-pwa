/** SDK بوابة الكراج المركزي — لا وصول إلى Supabase من صفحات البوابة. */
import { resolveTripStatus } from '@features/vehicle-operations/trip-status'
import { SDKError } from '@lib/errors/SDKError'
import { sdkGuard, sdkVoid, supabase } from './client'
import type { GarageReportFilter, GarageReportResult } from '@features/central-garage/reports'
import type { GarageFuelUnit } from '@features/central-garage/fuel-units'
import type { FleetExportRow, FleetImportResult, FleetImportRow } from '@features/central-garage/fleet-excel'
import type {
  CreateGarageVehicleInput,
  FleetDriverOption,
  GarageArea,
  GarageDashboardFilter,
  GarageDashboardSummary,
  GarageDeparture,
  GarageDispatchRecipient,
  GarageTripDay,
  GarageVehicleShiftAssignment,
  GarageDriverAssignment,
  GarageFuelType,
  GarageInventoryMovement,
  GarageShift,
  GarageTank,
  GarageTankZeroRequest,
  GarageVehicle,
  GarageVehicleFilter,
  GarageVehiclePage,
  GarageFilterOption,
  GarageDriverFilter,
  GarageDriverPage,
  GarageEmployees,
  GarageLeavesSummary,
  GarageHireOptions,
  GarageHireInput,
  HireRequestResult,
  MyHireRequest,
  GarageRecentHire,
} from '@features/central-garage/types'

const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

function validImageSignature(bytes: Uint8Array, mime: string): boolean {
  if (mime === 'image/png')
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    )
  if (mime === 'image/webp')
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    )
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
}

function vehicleRow(row: Record<string, unknown>): GarageVehicle {
  return {
    id: String(row.id),
    vehicleName: String(row.vehicle_name),
    dbNumber: String(row.db_number),
    plateNumber: String(row.plate_number),
    chassisNumber: String(row.chassis_number),
    vehicleCategory: (row.vehicle_category as GarageVehicle['vehicleCategory']) ?? 'other',
    ownershipType: (row.ownership_type as GarageVehicle['ownershipType']) ?? 'owned',
    lessorName: (row.lessor_name as string | null) ?? null,
    rentalContractNo: (row.rental_contract_no as string | null) ?? null,
    rentalStartDate: (row.rental_start_date as string | null) ?? null,
    rentalEndDate: (row.rental_end_date as string | null) ?? null,
    modelYear: row.model_year == null ? null : Number(row.model_year),
    vehicleColor: (row.vehicle_color as string | null) ?? null,
    specifications: (row.specifications as string | null) ?? null,
    // 20261205001100: `String(null)` ينتج النص 'null' فيُطلب توقيع مسار غير موجود.
    imagePath: row.image_path == null ? '' : String(row.image_path),
    shift: row.shift as GarageShift,
    driverName: String(row.driver_name),
    driverEmployeeId: (row.driver_employee_id as string | null) ?? null,
    driverExternalId: (row.driver_external_id as string | null) ?? null,
    driverEmployeeNumber: (row.driver_employee_number as string | null) ?? null,
    driverHasBiometric: typeof row.driver_has_biometric === 'boolean' ? row.driver_has_biometric : null,
    sectorId: Number(row.sector_id),
    areaName: String(row.area_name ?? ''),
    parentSector: row.parent_sector as GarageVehicle['parentSector'],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    archivedAt: (row.archived_at as string | null) ?? null,
    archivedBy: (row.archived_by as string | null) ?? null,
    archiveReason: (row.archive_reason as string | null) ?? null,
    // 20261206000100: الحالة الحقيقية للسائقين من سجل الإسنادات
    activeDriverCount: row.active_driver_count == null ? undefined : Number(row.active_driver_count),
    extraDriverNames: (row.extra_driver_names as string | null) ?? null,
    shiftName: (row.shift_name as string | null) ?? null,
    // 00412: الحالة التشغيلية — null = في الخدمة
    outOfServiceAt: (row.out_of_service_at as string | null) ?? null,
    outOfServiceReason: (row.out_of_service_reason as string | null) ?? null,
  }
}

function assignmentRow(row: Record<string, unknown>): GarageDriverAssignment {
  return {
    id: String(row.id),
    vehicleId: String(row.vehicle_id),
    driverName: String(row.driver_name),
    driverEmployeeId: (row.driver_employee_id as string | null) ?? null,
    driverExternalId: (row.driver_external_id as string | null) ?? null,
    shift: row.shift as GarageShift,
    sectorId: Number(row.sector_id),
    startsAt: String(row.starts_at),
    endsAt: (row.ends_at as string | null) ?? null,
    changeReason: (row.change_reason as string | null) ?? null,
  }
}

function tankRow(row: Record<string, unknown>): GarageTank {
  return {
    id: String(row.id),
    fuelType: row.fuel_type as GarageFuelType,
    tankName: String(row.tank_name),
    unit: (row.unit as GarageFuelUnit) ?? 'liter',
    capacity: Number(row.capacity),
    currentQuantity: Number(row.current_quantity),
    lowStockThreshold: Number(row.low_stock_threshold),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    archivedAt: (row.archived_at as string | null) ?? null,
    parentSector: (row.garage_parent_sector as GarageTank['parentSector']) ?? null,
  }
}

function movementRow(row: Record<string, unknown>): GarageInventoryMovement {
  const tank = (Array.isArray(row.garage_tanks) ? row.garage_tanks[0] : row.garage_tanks) as
    Record<string, unknown> | null | undefined
  return {
    id: String(row.id),
    tankId: String(row.tank_id),
    vehicleId: (row.vehicle_id as string | null) ?? null,
    movementType: row.movement_type as GarageInventoryMovement['movementType'],
    quantity: Number(row.quantity),
    quantityBefore: Number(row.quantity_before),
    quantityAfter: Number(row.quantity_after),
    fuelType: (tank?.fuel_type as GarageFuelType | undefined) ?? null,
    unit: (tank?.unit as GarageFuelUnit | undefined) ?? null,
    tankName: tank?.tank_name ? String(tank.tank_name) : null,
    nextRefillDate: (row.next_refill_date as string | null) ?? null,
    notes: (row.notes as string | null) ?? null,
    actorId: String(row.actor_id),
    createdAt: String(row.created_at),
  }
}

function zeroRequestRow(row: Record<string, unknown>): GarageTankZeroRequest {
  return {
    id: String(row.id),
    tankId: String(row.tank_id),
    requestedQuantity: Number(row.requested_quantity),
    reason: String(row.reason),
    status: row.status as GarageTankZeroRequest['status'],
    requestedBy: String(row.requested_by),
    requestedAt: String(row.requested_at),
    decidedBy: (row.decided_by as string | null) ?? null,
    decidedAt: (row.decided_at as string | null) ?? null,
    decisionNote: (row.decision_note as string | null) ?? null,
  }
}

function departureRow(row: Record<string, unknown>): GarageDeparture {
  return {
    id: String(row.id),
    vehicleId: String(row.vehicle_id),
    driverName: String(row.driver_name),
    shift: row.shift as GarageShift,
    sectorId: Number(row.sector_id),
    departedAt: String(row.departed_at),
    arrivedAt: (row.arrived_at as string | null) ?? null,
    siteDepartedAt: (row.site_departed_at as string | null) ?? null,
    returnedAt: (row.returned_at as string | null) ?? null,
    recipientManagerId: (row.recipient_manager_id as string | null) ?? null,
    recipientManagerName: (row.recipient_manager_name as string | null) ?? null,
    arrivalNotes: (row.arrival_notes as string | null) ?? null,
    siteDepartureNotes: (row.site_departure_notes as string | null) ?? null,
    notes: (row.notes as string | null) ?? null,
    vehicleName: String(row.vehicle_name),
    dbNumber: String(row.db_number),
    // 20261205001100: `String(null)` ينتج النص 'null' فيُطلب توقيع مسار غير موجود.
    imagePath: row.image_path == null ? '' : String(row.image_path),
    areaName: String(row.area_name ?? ''),
    parentSector: row.parent_sector as GarageDeparture['parentSector'],
    tripStatus: resolveTripStatus({
      trip_status: (row.trip_status as string | null) ?? null,
      arrived_at: (row.arrived_at as string | null) ?? null,
      site_departed_at: (row.site_departed_at as string | null) ?? null,
      returned_at: (row.returned_at as string | null) ?? null,
    }),
  }
}

async function uploadVehicleImage(file: File): Promise<string> {
  if (!imageTypes.has(file.type) || file.size < 1 || file.size > 15 * 1024 * 1024) {
    throw new SDKError(
      'صورة الآلية يجب أن تكون JPG أو PNG أو WebP وبحجم لا يتجاوز 15MB',
      'GARAGE_IMAGE_INVALID',
    )
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!validImageSignature(bytes, file.type)) {
    throw new SDKError('محتوى صورة الآلية لا يطابق نوع الملف', 'GARAGE_IMAGE_SIGNATURE_INVALID')
  }
  const { data: auth, error: authError } = await supabase.auth.getUser()
  if (authError || !auth.user)
    throw new SDKError('جلسة المستخدم غير متاحة', 'GARAGE_UNAUTHENTICATED', authError)
  const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
  const path = `${auth.user.id}/${crypto.randomUUID()}.${extension}`
  await sdkGuard(
    supabase.storage.from('garage-vehicles').upload(path, file, { contentType: file.type }),
  )
  return path
}

export const centralGarage = {
  async areas(): Promise<GarageArea[]> {
    const rows = await sdkGuard(supabase.rpc('garage_visible_areas'))
    return ((rows ?? []) as unknown as Record<string, unknown>[]).map((row) => ({
      id: Number(row.id),
      name: String(row.name),
      parentSector: row.parent_sector as GarageArea['parentSector'],
      sort: Number(row.sort),
    }))
  },

  /** 00182: كل الآليات للتصدير (غرفة العمليات) */
  /**
   * 20261206000300 — التصدير يحترم فلاتر الشاشة.
   * قبلها كان يستدعي الدالة بلا معاملات فتصدّر الأسطول كله (٩٠ آلية) مهما
   * اختار المستخدم، فيظن أنه صدّر النتيجة المصفّاة.
   */
  async fleetExport(filter: GarageVehicleFilter = {}): Promise<FleetExportRow[]> {
    return ((await sdkGuard(
      supabase.rpc('fleet_vehicles_export' as never, {
        p_search: filter.search?.trim() || null,
        p_sector_id: filter.sectorId ?? null,
        p_shift: filter.shift ?? null,
        p_driver_state: filter.driverState ?? null,
        p_driver: filter.driverId ?? null,
        p_category: filter.category ?? null,
        p_ownership: filter.ownership ?? null,
        p_archived: filter.archived ?? false,
      } as never),
    )) ?? []) as unknown as FleetExportRow[]
  },
  /** 00182/20261204000100: استرداد/استيراد من Excel — dryRun للمعاينة، partialUpdate يحمي ما ليس في الملف */
  async fleetImport(rows: FleetImportRow[], dryRun: boolean, updateExisting: boolean, partialUpdate = true): Promise<FleetImportResult> {
    return (await sdkGuard(supabase.rpc('fleet_vehicles_import' as never, { p_rows: rows, p_dry_run: dryRun, p_update_existing: updateExisting, p_partial_update: partialUpdate } as never))) as unknown as FleetImportResult
  },
  /** التصنيفات المعتمدة من جدول vehicle_categories (مصدر القوائم المنسدلة والتحقق) */
  async fleetCategories(): Promise<Array<{ code: string; label: string }>> {
    const rows = await sdkGuard(supabase.rpc('vehicle_categories_list' as never, { p_include_inactive: false } as never))
    return ((rows ?? []) as unknown as Array<{ code: string; label: string; active?: boolean }>)
      .filter((r) => r.active !== false)
      .map((r) => ({ code: r.code, label: r.label }))
  },
  async vehicles(filter: GarageVehicleFilter = {}): Promise<GarageVehiclePage> {
    const pageSize = Math.min(100, Math.max(12, Math.trunc(filter.pageSize ?? 48)))
    const page = Math.max(1, Math.trunc(filter.page ?? 1))
    const data = await sdkGuard(
      supabase.rpc('garage_search_vehicles', {
        p_search: filter.search?.trim() || null,
        p_sector_id: filter.sectorId ?? null,
        p_shift: filter.shift ?? null,
        p_limit: pageSize,
        p_offset: (page - 1) * pageSize,
        p_archived: filter.archived ?? false,
        // 20261206000100 — فلاتر الأسطول الجديدة (كلها اختيارية)
        p_driver_state: filter.driverState ?? null,
        p_driver: filter.driverId ?? null,
        p_category: filter.category ?? null,
        p_ownership: filter.ownership ?? null,
        // 20261206000300 — الترتيب من القاعدة (لا يرتّب المتصفح إلا الصفحة الحالية)
        p_sort: filter.sort ?? 'created',
        p_dir: filter.dir ?? 'desc',
        // 00412 — حالة الخدمة (في الخدمة / خارج الخدمة)
        p_service_state: filter.serviceState ?? null,
      }),
    )
    const source = (data ?? []) as unknown as Record<string, unknown>[]
    const rows = source.map(vehicleRow)
    const signed = rows.length
      ? await sdkGuard(
          supabase.storage.from('garage-vehicles').createSignedUrls(
            rows.map((row) => row.imagePath),
            600,
          ),
        )
      : []
    rows.forEach((row, index) => {
      const url = signed[index]?.signedUrl
      if (url) row.imageUrl = url
    })
    return { rows, totalCount: Number(source[0]?.total_count ?? 0) }
  },

  /**
   * 20261206000100: خيارات فلاتر الأسطول من القاعدة نفسها.
   * لا قوائم ثابتة في الكود — الفئات والقطاعات والشفتات والسائقون يُقرؤون حيّاً،
   * وسائقي القسم المقيَّد يُستبعدون تلقائياً بحكم بوابة الدالة.
   */
  async fleetFilters(): Promise<GarageFilterOption[]> {
    const rows = (await sdkGuard(supabase.rpc('garage_fleet_filters' as never))) as unknown as Record<string, unknown>[] | null
    return (rows ?? []).map((r) => ({
      kind: String(r.kind) as GarageFilterOption['kind'],
      value: String(r.value),
      label: String(r.label ?? r.value),
      itemCount: Number(r.item_count ?? 0),
      sectorId: r.sector_id == null ? null : Number(r.sector_id),
      shift: (r.shift as string | null) ?? null,
    }))
  },

  /** 20261206000100: السائقون مع آلياتهم — من يعمل على أكثر من آلية يظهر أعلى القائمة */
  /**
   * 20261206000300 — دليل السائقين الكامل.
   * يشمل كل سائق في HR (job_title='سائق') حتى بلا آلية، لا الإسنادات فقط.
   */
  async driversOverview(filter: GarageDriverFilter = {}): Promise<GarageDriverPage> {
    const pageSize = Math.min(200, Math.max(12, Math.trunc(filter.pageSize ?? 100)))
    const page = Math.max(1, Math.trunc(filter.page ?? 1))
    const rows = (await sdkGuard(
      supabase.rpc('garage_drivers_overview' as never, {
        p_sector_id: filter.sectorId ?? null,
        p_shift: filter.shift ?? null,
        p_search: filter.search?.trim() || null,
        p_limit: pageSize,
        p_offset: (page - 1) * pageSize,
        p_link_state: filter.linkState ?? null,
        p_sort: filter.sort ?? null,
        p_dir: filter.dir ?? null,
      } as never),
    )) as unknown as Record<string, unknown>[] | null
    const source = rows ?? []
    return {
      rows: source.map((r) => ({
        driverEmployeeId: (r.driver_employee_id as string | null) ?? null,
        driverName: String(r.driver_name ?? ''),
        employeeNumber: (r.employee_number as string | null) ?? null,
        phone: (r.phone as string | null) ?? null,
        sectorId: r.sector_id == null ? null : Number(r.sector_id),
        sectorName: (r.sector_name as string | null) ?? null,
        shift: (r.shift as string | null) ?? null,
        shiftName: (r.shift_name as string | null) ?? null,
        vehicleCount: Number(r.vehicle_count ?? 0),
        dbNumbers: (r.db_numbers as string | null) ?? null,
        vehicleNames: (r.vehicle_names as string | null) ?? null,
        hasBiometric: typeof r.has_biometric === 'boolean' ? r.has_biometric : null,
        startsAt: (r.first_starts_at as string | null) ?? null,
        totalCount: Number(r.total_count ?? source.length),
      })),
      // total_count نافذة على كل الصفوف، فأول صف يكفي
      totalCount: source.length ? Number(source[0]!.total_count ?? source.length) : 0,
    }
  },

  async vehicle(vehicleId: string): Promise<GarageVehicle> {
    const row = await sdkGuard(
      supabase
        .from('garage_vehicles')
        .select(
          'id,vehicle_name,db_number,plate_number,chassis_number,image_path,shift,driver_name,driver_employee_id,sector_id,created_at,updated_at,archived_at,archived_by,archive_reason,sectors(name,parent_sector)',
        )
        .eq('id', vehicleId)
        .single()
        .returns<Record<string, unknown>>(),
    )
    const source = row as Record<string, unknown>
    const sector = (source.sectors ?? {}) as Record<string, unknown>
    const vehicle = vehicleRow({
      ...source,
      area_name: sector.name,
      parent_sector: sector.parent_sector,
    })
    // 20261205001100: الصور المستوردة تحمل مساراً وهمياً `import/no-photo` لا وجود له
    // في التخزين. طلب توقيع له كان يُرجع خطأً فيُسقط `vehicle.data` كاملاً، فتظهر
    // رسالة «تعذر العثور على الآلية المطلوبة» رغم أن سطر الآلية موجود وسليم.
    // الآن: نطلب التوقيع فقط لمسار حقيقي، وأي فشل في الصورة لا يُسقط البيانات.
    vehicle.imageUrl = undefined
    if (vehicle.imagePath && !vehicle.imagePath.startsWith('import/')) {
      try {
        const signed = await supabase.storage
          .from('garage-vehicles')
          .createSignedUrl(vehicle.imagePath, 600)
        if (!signed.error && signed.data?.signedUrl) vehicle.imageUrl = signed.data.signedUrl
      } catch {
        // صورة مفقودة أو صلاحية تخزين ناقصة: نكمل بلا صورة بدل تعطيل الصفحة
      }
    }
    return vehicle
  },

  async createVehicle(input: CreateGarageVehicleInput): Promise<GarageVehicle> {
    let imagePath: string | null = null
    if (input.image) imagePath = await uploadVehicleImage(input.image)
    try {
      const data = await sdkGuard(
        supabase.rpc('garage_add_vehicle', {
          p_vehicle_name: input.vehicleName,
          p_db_number: input.dbNumber,
          p_plate_number: input.plateNumber,
          p_chassis_number: input.chassisNumber,
          p_image_path: imagePath ?? '',
          p_shift: input.shift,
          p_driver_employee_id: input.driverEmployeeId || null,
          p_sector_id: input.sectorId,
          p_vehicle_category: input.vehicleCategory ?? 'other',
          p_ownership_type: input.ownershipType ?? 'owned',
          p_lessor_name: input.lessorName || null,
          p_rental_contract_no: input.rentalContractNo || null,
          p_rental_start_date: input.rentalStartDate || null,
          p_rental_end_date: input.rentalEndDate || null,
          p_model_year: input.modelYear ?? null,
          p_vehicle_color: input.vehicleColor || null,
          p_specifications: input.specifications || null,
          p_driver_external_id: input.driverExternalId || null,
          p_drivers: input.drivers?.length
            ? input.drivers.map((d) => ({
                shift: d.shift,
                role: d.role,
                driver_employee_id: d.driverEmployeeId || null,
                driver_external_id: d.driverExternalId || null,
                sector_id: d.sectorId ?? null,
              }))
            : null,
        }),
      )
      return vehicleRow(data as unknown as Record<string, unknown>)
    } catch (error) {
      if (imagePath) await supabase.storage.from('garage-vehicles').remove([imagePath])
      throw error
    }
  },

  async updateVehicle(
    id: string,
    input: Omit<CreateGarageVehicleInput, 'shift' | 'driverEmployeeId' | 'sectorId' | 'image'> & {
      image?: File
    },
  ): Promise<GarageVehicle> {
    let imagePath: string | null = null
    if (input.image) imagePath = await uploadVehicleImage(input.image)
    try {
      const data = await sdkGuard(
        supabase.rpc('garage_update_vehicle', {
          p_vehicle_id: id,
          p_vehicle_name: input.vehicleName,
          p_db_number: input.dbNumber,
          p_plate_number: input.plateNumber,
          p_chassis_number: input.chassisNumber,
          p_image_path: imagePath,
          p_vehicle_category: input.vehicleCategory ?? 'other',
          p_ownership_type: input.ownershipType ?? 'owned',
          p_lessor_name: input.lessorName || null,
          p_rental_contract_no: input.rentalContractNo || null,
          p_rental_start_date: input.rentalStartDate || null,
          p_rental_end_date: input.rentalEndDate || null,
          p_model_year: input.modelYear ?? null,
          p_vehicle_color: input.vehicleColor || null,
          p_specifications: input.specifications || null,
          p_driver_external_id: input.driverExternalId || null,
          p_drivers: input.drivers?.length
            ? input.drivers.map((d) => ({
                shift: d.shift,
                role: d.role,
                driver_employee_id: d.driverEmployeeId || null,
                driver_external_id: d.driverExternalId || null,
                sector_id: d.sectorId ?? null,
              }))
            : null,
        }),
      )
      return vehicleRow(data as unknown as Record<string, unknown>)
    } catch (error) {
      if (imagePath) await supabase.storage.from('garage-vehicles').remove([imagePath])
      throw error
    }
  },

  async assignDriver(
    vehicleId: string,
    driverEmployeeId: string | null,
    shift: GarageShift,
    sectorId: number,
    reason?: string,
    driverExternalId?: string | null,
  ): Promise<GarageDriverAssignment> {
    const data = await sdkGuard(
      supabase.rpc('garage_assign_driver', {
        p_vehicle_id: vehicleId,
        p_driver_employee_id: driverEmployeeId || null,
        p_shift: shift,
        p_sector_id: sectorId,
        p_reason: reason?.trim() || null,
        p_driver_external_id: driverExternalId || null,
      }),
    )
    return assignmentRow(data as unknown as Record<string, unknown>)
  },

  async assignmentHistory(vehicleId: string): Promise<GarageDriverAssignment[]> {
    const rows = await sdkGuard(
      supabase
        .from('garage_driver_assignments')
        .select('*')
        .eq('vehicle_id', vehicleId)
        .order('starts_at', { ascending: false })
        .returns<Record<string, unknown>[]>(),
    )
    return (rows ?? []).map(assignmentRow)
  },

  async archiveVehicle(vehicleId: string, reason: string): Promise<void> {
    await sdkVoid(
      supabase.rpc('garage_archive_vehicle', { p_vehicle_id: vehicleId, p_reason: reason.trim() }),
    )
  },

  /** 00412: إعلان آلية «خارج الخدمة» — تُنهى إسناداتها ويُفرَّغ سائقها فوراً (ليست أرشفة) */
  async setOutOfService(vehicleId: string, reason: string): Promise<GarageVehicle> {
    const data = await sdkGuard(
      supabase.rpc('garage_set_out_of_service' as never, {
        p_vehicle_id: vehicleId,
        p_reason: reason.trim(),
      } as never),
    )
    return vehicleRow(data as unknown as Record<string, unknown>)
  },

  /** 00412: إعادة آلية إلى الخدمة بعد إصلاحها */
  async returnToService(vehicleId: string, reason: string): Promise<GarageVehicle> {
    const data = await sdkGuard(
      supabase.rpc('garage_return_to_service' as never, {
        p_vehicle_id: vehicleId,
        p_reason: reason.trim(),
      } as never),
    )
    return vehicleRow(data as unknown as Record<string, unknown>)
  },

  async restoreVehicle(vehicleId: string, reason: string): Promise<GarageVehicle> {
    const data = await sdkGuard(
      supabase.rpc('garage_restore_vehicle', { p_vehicle_id: vehicleId, p_reason: reason.trim() }),
    )
    return vehicleRow(data as unknown as Record<string, unknown>)
  },

  async tanks(fuelType?: GarageFuelType): Promise<GarageTank[]> {
    let query = supabase.from('garage_tanks').select('*').is('archived_at', null).order('tank_name')
    if (fuelType) query = query.eq('fuel_type', fuelType)
    const rows = await sdkGuard(query.returns<Record<string, unknown>[]>())
    return (rows ?? []).map(tankRow)
  },

  async assignTankSector(
    tankId: string,
    parentSector: string,
  ): Promise<GarageTank> {
    const data = await sdkGuard(
      supabase.rpc('admin_assign_garage_tank_sector', {
        p_tank_id: tankId,
        p_parent_sector: parentSector,
      }),
    )
    return tankRow(data as unknown as Record<string, unknown>)
  },

  async addTank(
    fuelType: GarageFuelType,
    tankName: string,
    unit: GarageFuelUnit,
    capacity: number,
    initialQuantity = 0,
    lowStockThreshold = 20,
  ): Promise<GarageTank> {
    const data = await sdkGuard(
      supabase.rpc('garage_add_tank', {
        p_fuel_type: fuelType,
        p_tank_name: tankName,
        p_unit: unit,
        p_capacity: capacity,
        p_initial_quantity: initialQuantity,
        p_low_stock_threshold: lowStockThreshold,
      }),
    )
    return tankRow(data as unknown as Record<string, unknown>)
  },

  async addTankStock(
    tankId: string,
    quantity: number,
    notes?: string,
  ): Promise<GarageInventoryMovement> {
    const data = await sdkGuard(
      supabase.rpc('garage_add_tank_stock', {
        p_tank_id: tankId,
        p_quantity: quantity,
        p_notes: notes?.trim() || null,
      }),
    )
    return movementRow(data as unknown as Record<string, unknown>)
  },

  async fillVehicle(
    tankId: string,
    vehicleId: string,
    quantity: number,
    nextRefillDate?: string,
    notes?: string,
  ): Promise<GarageInventoryMovement> {
    const data = await sdkGuard(
      supabase.rpc('garage_fill_vehicle', {
        p_tank_id: tankId,
        p_vehicle_id: vehicleId,
        p_quantity: quantity,
        p_next_refill_date: nextRefillDate ?? null,
        p_notes: notes?.trim() || null,
      }),
    )
    return movementRow(data as unknown as Record<string, unknown>)
  },

  async movements(
    filter: { tankId?: string; vehicleId?: string } = {},
  ): Promise<GarageInventoryMovement[]> {
    let query = supabase
      .from('garage_inventory_movements')
      .select('*,garage_tanks!inner(fuel_type,unit,tank_name)')
      .order('created_at', { ascending: false })
      .limit(1000)
    if (filter.tankId) query = query.eq('tank_id', filter.tankId)
    if (filter.vehicleId) query = query.eq('vehicle_id', filter.vehicleId)
    const rows = await sdkGuard(query.returns<Record<string, unknown>[]>())
    return (rows ?? []).map(movementRow)
  },

  async requestTankZero(tankId: string, reason: string): Promise<GarageTankZeroRequest> {
    const data = await sdkGuard(
      supabase.rpc('garage_request_tank_zero', { p_tank_id: tankId, p_reason: reason.trim() }),
    )
    return zeroRequestRow(data as unknown as Record<string, unknown>)
  },

  async zeroRequests(status?: GarageTankZeroRequest['status']): Promise<GarageTankZeroRequest[]> {
    let query = supabase
      .from('garage_tank_zero_requests')
      .select('*')
      .order('requested_at', { ascending: false })
    if (status) query = query.eq('status', status)
    const rows = await sdkGuard(query.returns<Record<string, unknown>[]>())
    return (rows ?? []).map(zeroRequestRow)
  },

  async decideTankZero(
    requestId: string,
    approved: boolean,
    note?: string,
  ): Promise<GarageTankZeroRequest> {
    const data = await sdkGuard(
      supabase.rpc('garage_decide_tank_zero', {
        p_request_id: requestId,
        p_approved: approved,
        p_note: note?.trim() || null,
      }),
    )
    return zeroRequestRow(data as unknown as Record<string, unknown>)
  },

  async todayDepartures(): Promise<GarageDeparture[]> {
    const data = await sdkGuard(supabase.rpc('garage_today_departures'))
    const rows = (data ?? []) as unknown as Record<string, unknown>[]
    const departures = rows.map(departureRow)
    const signed = departures.length
      ? await sdkGuard(
          supabase.storage.from('garage-vehicles').createSignedUrls(
            departures.map((row) => row.imagePath),
            600,
          ),
        )
      : []
    departures.forEach((row, index) => {
      const url = signed[index]?.signedUrl
      if (url) row.imageUrl = url
    })
    return departures
  },

  async departureDays(limit = 60, offset = 0): Promise<GarageTripDay[]> {
    const rows = await sdkGuard(
      supabase.rpc('garage_departure_days', { p_limit: limit, p_offset: offset }),
    )
    return ((rows ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
      tripDay: String(r.trip_day),
      totalCount: Number(r.total_count),
      openCount: Number(r.open_count),
      firstDepartureAt: String(r.first_departure_at),
      lastActivityAt: String(r.last_activity_at),
    }))
  },

  async departuresForDay(day: string): Promise<GarageDeparture[]> {
    const data = await sdkGuard(supabase.rpc('garage_departures_for_day', { p_day: day }))
    const departures = ((data ?? []) as unknown as Record<string, unknown>[]).map(departureRow)
    const signed = departures.length
      ? await sdkGuard(
          supabase.storage.from('garage-vehicles').createSignedUrls(
            departures.map((r) => r.imagePath),
            600,
          ),
        )
      : []
    departures.forEach((r, i) => {
      if (signed[i]?.signedUrl) r.imageUrl = signed[i].signedUrl
    })
    return departures
  },

  async shiftAssignments(vehicleId: string): Promise<GarageVehicleShiftAssignment[]> {
    const rows = await sdkGuard(
      supabase.rpc('garage_vehicle_shift_assignments_list', { p_vehicle_id: vehicleId }),
    )
    return ((rows ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
      id: String(r.id),
      vehicleId: String(r.vehicle_id),
      shift: r.shift as GarageShift,
      driverName: String(r.driver_name),
      driverEmployeeId: (r.driver_employee_id as string | null) ?? null,
      driverEmployeeNumber: (r.driver_employee_number as string | null) ?? null,
      sectorId: Number(r.sector_id),
      areaName: String(r.area_name),
      parentSector: r.parent_sector as GarageVehicleShiftAssignment['parentSector'],
      startsAt: String(r.starts_at),
      endsAt: r.ends_at as string | null,
      changeReason: r.change_reason as string | null,
      driverRole: (r.driver_role as 'primary' | 'backup' | undefined) ?? 'primary',
      driverExternalId: (r.driver_external_id as string | null) ?? null,
      contractorName: (r.contractor_name as string | null) ?? null,
    }))
  },
  /** إنهاء إسناد احتياطي (الأساسي يُستبدل ولا يُزال) */
  async endShiftAssignment(assignmentId: string, reason: string) {
    return sdkGuard(
      supabase.rpc('garage_end_vehicle_shift_assignment', { p_assignment_id: assignmentId, p_reason: reason.trim() }),
    )
  },
  /** قائمة السائقين (موظفو HR) لغرفة العمليات — بحث حر يشمل كل الموظفين */
  async driverOptions(search?: string, all = false): Promise<FleetDriverOption[]> {
    const rows = await sdkGuard(
      supabase.rpc('fleet_driver_options', { p_search: search?.trim() || null, p_all: all }),
    )
    return ((rows ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
      employeeId: String(r.employee_id),
      fullName: String(r.full_name),
      employeeNumber: String(r.employee_number),
      jobTitle: (r.job_title as string | null) ?? null,
      departmentName: (r.department_name as string | null) ?? null,
      hasBiometric: Boolean(r.has_biometric),
      employmentStatus: String(r.employment_status ?? 'active'),
      assignedVehicles: ((r.assigned_vehicles as string[] | null) ?? []).map(String),
    }))
  },
  /** غرفة العمليات: تغيير سائق انطلاقة (مفتوحة أو ضمن 3 أيام) بسبب إلزامي */
  async setDepartureDriver(departureId: string, driverEmployeeId: string, reason: string) {
    return sdkGuard(
      supabase.rpc('ops_set_departure_driver', {
        p_departure_id: departureId,
        p_driver_employee_id: driverEmployeeId,
        p_reason: reason.trim(),
      }),
    )
  },
  async setShiftAssignment(
    vehicleId: string,
    shift: GarageShift,
    driverEmployeeId: string | null,
    sectorId: number,
    reason: string,
    role: 'primary' | 'backup' = 'primary',
    driverExternalId: string | null = null,
  ) {
    return sdkGuard(
      supabase.rpc('garage_set_vehicle_shift_assignment', {
        p_vehicle_id: vehicleId,
        p_shift: shift,
        p_driver_employee_id: driverEmployeeId || null,
        p_sector_id: sectorId,
        p_reason: reason.trim(),
        p_driver_role: role,
        p_driver_external_id: driverExternalId || null,
      }),
    )
  },
  async shiftDispatchRecipients(
    vehicleId: string,
    shift: GarageShift,
  ): Promise<GarageDispatchRecipient[]> {
    const rows = await sdkGuard(
      supabase.rpc('garage_shift_dispatch_recipients', { p_vehicle_id: vehicleId, p_shift: shift }),
    )
    return ((rows ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
      userId: String(r.user_id),
      managerName: String(r.manager_name),
      shift: r.shift as GarageShift,
      sectors: Array.isArray(r.sectors) ? (r.sectors as number[]) : [],
      resolution: (r.resolution as 'direct' | 'parent_fallback' | undefined) ?? 'direct',
      pickRank: Number(r.pick_rank ?? 0),
    }))
  },
  async recordShiftDeparture(
    vehicleId: string,
    shift: GarageShift,
    notes?: string,
    managerId?: string,
    driverRole: 'primary' | 'backup' = 'primary',
  ): Promise<GarageDeparture> {
    const data = await sdkGuard(
      supabase.rpc('garage_record_shift_departure', {
        p_vehicle_id: vehicleId,
        p_shift: shift,
        p_notes: notes?.trim() || null,
        p_manager_id: managerId ?? null,
        p_driver_role: driverRole,
      }),
    )
    return departureRow(data as unknown as Record<string, unknown>)
  },

  async dispatchRecipients(vehicleId: string): Promise<GarageDispatchRecipient[]> {
    const rows = await sdkGuard(
      supabase.rpc('garage_dispatch_recipients', { p_vehicle_id: vehicleId }),
    )
    return ((rows ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
      userId: String(r.user_id),
      managerName: String(r.manager_name),
      shift: r.shift as GarageShift,
      sectors: Array.isArray(r.sectors) ? (r.sectors as number[]) : [],
      resolution: 'direct' as const,
      pickRank: 0,
    }))
  },

  async recordDeparture(vehicleId: string, notes?: string): Promise<GarageDeparture> {
    const data = await sdkGuard(
      supabase.rpc('garage_record_departure', {
        p_vehicle_id: vehicleId,
        p_notes: notes?.trim() || null,
      }),
    )
    return departureRow(data as unknown as Record<string, unknown>)
  },

  async recordReturn(departureId: string): Promise<GarageDeparture> {
    const data = await sdkGuard(
      supabase.rpc('garage_record_return', { p_departure_id: departureId }),
    )
    return departureRow(data as unknown as Record<string, unknown>)
  },

  async dashboard(filter: GarageDashboardFilter = {}): Promise<GarageDashboardSummary> {
    const data = await sdkGuard(
      supabase.rpc('garage_dashboard_summary', {
        p_from: filter.from ?? null,
        p_to: filter.to ?? null,
        p_sector_id: filter.sectorId ?? null,
        p_fuel_type: filter.fuelType ?? null,
      }),
    )
    return data as unknown as GarageDashboardSummary
  },

  async report(filter: GarageReportFilter = {}): Promise<GarageReportResult> {
    const pageSize = Math.min(100, Math.max(1, Math.trunc(filter.pageSize ?? 50)))
    const page = Math.max(1, Math.trunc(filter.page ?? 1))
    const data = await sdkGuard(
      supabase.rpc('garage_consumption_report', {
        p_from: filter.from ?? null,
        p_to: filter.to ?? null,
        p_sector_id: filter.sectorId ?? null,
        p_fuel_type: filter.fuelType ?? null,
        p_tank_id: filter.tankId ?? null,
        p_vehicle_id: filter.vehicleId ?? null,
        p_vehicle_ids: filter.vehicleIds ?? null,
        p_movement_type: filter.movementType ?? null,
        p_limit: pageSize,
        p_offset: (page - 1) * pageSize,
      }),
    )
    return data as unknown as GarageReportResult
  },

  async reportAll(
    filter: Omit<GarageReportFilter, 'page' | 'pageSize'> = {},
  ): Promise<GarageReportResult> {
    const first = await centralGarage.report({ ...filter, page: 1, pageSize: 100 })
    if (first.rows.length >= first.totalCount) return first
    const rows = [...first.rows]
    const pages = Math.ceil(first.totalCount / 100)
    for (let page = 2; page <= pages; page += 1) {
      const next = await centralGarage.report({ ...filter, page, pageSize: 100 })
      rows.push(...next.rows)
    }
    return { ...first, rows }
  },
  /** 00207: موظفو قسم الكراج — بلا رواتب ولا بيانات حساسة (النطاق يُفرض في قاعدة البيانات) */
  employees(q: string | null = null, month: string | null = null): Promise<GarageEmployees> {
    return sdkGuard(supabase.rpc('garage_employees', { p_q: q, p_month: month ? `${month}-01` : null } as never)) as Promise<GarageEmployees>
  },
  /** 00208: ملخص طلبات (إجازات/زمنيات) موظفي قسم الكراج */
  leavesSummary(): Promise<GarageLeavesSummary> {
    return sdkGuard(supabase.rpc('garage_leaves_summary', {} as never)) as Promise<GarageLeavesSummary>
  },
  /** 00209/00348: خيارات طلب التعيين (مسميات القسم، الشفتات، السلسلة المضبوطة) — بلا رقم وظيفي */
  hireOptions(): Promise<GarageHireOptions> {
    return sdkGuard(supabase.rpc('garage_hire_options', {} as never)) as Promise<GarageHireOptions>
  },
  /** 00348: طلب تعيين فقط — لا يُنشئ موظفاً ولا يقبل رقماً وظيفياً؛ يمرّ بسلسلة الموافقات ثم تُكمله الموارد البشرية */
  hire(v: GarageHireInput): Promise<HireRequestResult> {
    return sdkGuard(supabase.rpc('hire_request_create', { p: { full_name: v.full_name, phone: v.phone ?? null, job_title_id: v.job_title_id, hire_date: v.hire_date, contract_type: v.contract_type, shift_id: v.shift_id ?? null, note: v.note ?? null } } as never)) as Promise<HireRequestResult>
  },
  /** 00348: طلبات التعيين التي قدّمتها (الحالة، عند من، سبب الرفض) */
  myHireRequests(): Promise<MyHireRequest[]> {
    return sdkGuard(supabase.rpc('hire_requests_mine', {} as never)) as Promise<MyHireRequest[]>
  },
  /** 00348: إلغاء طلب تعيين معلّق */
  async cancelHireRequest(id: string): Promise<void> {
    await sdkVoid(supabase.rpc('hire_request_cancel', { p_id: id } as never))
  },
  /** 00209: التعيينات الأخيرة في قسم الكراج (180 يوماً) */
  recentHires(limit = 50): Promise<GarageRecentHire[]> {
    return sdkGuard(supabase.rpc('garage_recent_hires', { p_limit: limit } as never)) as Promise<GarageRecentHire[]>
  },
}
