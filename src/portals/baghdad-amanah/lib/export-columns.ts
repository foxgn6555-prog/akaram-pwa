import type {
  BaghdadAmanahApprovedAlleyRow,
  BaghdadAmanahClosedAlley,
  BaghdadAmanahCoverageRow,
  BaghdadAmanahPlace,
  BaghdadAmanahVisit,
} from '@sdk/baghdad-amanah-map.sdk'
import type { AmanahExportColumn, AmanahExportPreset } from './report-export'
import {
  formatDateTime,
  PLACE_KIND_LABEL,
  STREET_KIND_LABEL,
  VISIT_STATUS_LABEL,
} from './presentation'

export const PLACE_EXPORT_COLUMNS: readonly AmanahExportColumn<BaghdadAmanahPlace>[] = [
  {
    header: 'نوع المكان',
    key: 'place_kind',
    width: 12,
    align: 'center',
    value: (row) => PLACE_KIND_LABEL[row.place_kind],
  },
  {
    header: 'الكود',
    key: 'place_code',
    width: 16,
    align: 'center',
    value: (row) => row.place_code,
  },
  { header: 'الاسم', key: 'place_name', width: 26, wrap: true, value: (row) => row.place_name },
  {
    header: 'كود المحلة',
    key: 'mahalla_code',
    width: 14,
    align: 'center',
    value: (row) => row.mahalla_code,
  },
  {
    header: 'اسم المحلة',
    key: 'mahalla_name',
    width: 24,
    wrap: true,
    value: (row) => row.mahalla_name,
  },
  {
    header: 'الطول (م)',
    key: 'length_m',
    width: 12,
    align: 'center',
    numFmt: '0.0',
    value: (row) => row.length_m,
  },
  {
    header: 'العرض (م)',
    key: 'width_m',
    width: 12,
    align: 'center',
    numFmt: '0.0',
    value: (row) => row.width_m,
  },
  {
    header: 'تصنيف الشارع',
    key: 'street_kind',
    width: 14,
    align: 'center',
    value: (row) => (row.street_kind ? STREET_KIND_LABEL[row.street_kind] : null),
  },
  {
    header: 'المسار (خط العرض، خط الطول)',
    key: 'path',
    width: 48,
    wrap: true,
    value: (row) =>
      row.path.map(([lat, lon]) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`).join(' | '),
  },
]

export const PLACE_EXPORT_PRESETS: readonly AmanahExportPreset[] = [
  {
    id: 'field',
    label: 'ملخص ميداني',
    hint: 'النوع والكود والاسم والمحلة والأبعاد',
    keys: ['place_kind', 'place_code', 'place_name', 'mahalla_name', 'length_m', 'width_m'],
  },
]

export const VISIT_EXPORT_COLUMNS: readonly AmanahExportColumn<BaghdadAmanahVisit>[] = [
  { header: 'معرّف الزيارة', key: 'visit_id', width: 38, wrap: true, value: (row) => row.visit_id },
  { header: 'اليوم', key: 'placeday', width: 13, align: 'center', value: (row) => row.placeday },
  {
    header: 'نوع المكان',
    key: 'place_kind',
    width: 12,
    align: 'center',
    value: (row) => PLACE_KIND_LABEL[row.place_kind],
  },
  {
    header: 'كود المكان',
    key: 'place_code',
    width: 16,
    align: 'center',
    value: (row) => row.place_code,
  },
  {
    header: 'اسم المكان',
    key: 'place_name',
    width: 26,
    wrap: true,
    value: (row) => row.place_name,
  },
  {
    header: 'حالة الزيارة',
    key: 'status',
    width: 14,
    align: 'center',
    value: (row) => VISIT_STATUS_LABEL[row.status],
  },
  {
    header: 'رقم الآلية',
    key: 'db_number',
    width: 14,
    align: 'center',
    value: (row) => row.db_number,
  },
  {
    header: 'اسم الآلية',
    key: 'vehicle_name',
    width: 24,
    wrap: true,
    value: (row) => row.vehicle_name,
  },
  { header: 'السائق', key: 'driver_name', width: 22, wrap: true, value: (row) => row.driver_name },
  {
    header: 'وقت الدخول (بغداد)',
    key: 'entered_at',
    width: 23,
    align: 'center',
    value: (row) => formatDateTime(row.entered_at),
  },
  {
    header: 'وقت الخروج (بغداد)',
    key: 'exited_at',
    width: 23,
    align: 'center',
    value: (row) => formatDateTime(row.exited_at),
  },
]

export const VISIT_EXPORT_PRESETS: readonly AmanahExportPreset[] = [
  {
    id: 'daily',
    label: 'متابعة يومية',
    hint: 'المكان والحالة والآلية والسائق والأوقات',
    keys: [
      'placeday',
      'place_kind',
      'place_code',
      'place_name',
      'status',
      'db_number',
      'driver_name',
      'entered_at',
      'exited_at',
    ],
  },
]

export const COVERAGE_EXPORT_COLUMNS: readonly AmanahExportColumn<BaghdadAmanahCoverageRow>[] = [
  {
    header: 'نوع المكان',
    key: 'place_kind',
    width: 12,
    align: 'center',
    value: (row) => PLACE_KIND_LABEL[row.place_kind],
  },
  {
    header: 'الكود',
    key: 'place_code',
    width: 16,
    align: 'center',
    value: (row) => row.place_code,
  },
  { header: 'الاسم', key: 'place_name', width: 26, wrap: true, value: (row) => row.place_name },
  {
    header: 'المحلة',
    key: 'mahalla_code',
    width: 14,
    align: 'center',
    value: (row) => row.mahalla_code,
  },
  {
    header: 'تصنيف الشارع',
    key: 'street_kind',
    width: 14,
    align: 'center',
    value: (row) =>
      row.street_kind && row.street_kind in STREET_KIND_LABEL
        ? STREET_KIND_LABEL[row.street_kind as keyof typeof STREET_KIND_LABEL]
        : row.street_kind,
  },
  {
    header: 'حالة التغطية',
    key: 'coverage_state',
    width: 15,
    align: 'center',
    value: (row) => (!row.visited ? 'لم تُزر' : row.confirmed ? 'مؤكدة' : 'غير مؤكدة'),
  },
  {
    header: 'زيارات غير مؤكدة',
    key: 'uncertain_visits',
    width: 16,
    align: 'center',
    numFmt: '0',
    value: (row) => row.uncertain_visits,
  },
  {
    header: 'عدد الزيارات',
    key: 'visits_count',
    width: 13,
    align: 'center',
    numFmt: '0',
    value: (row) => row.visits_count,
  },
  {
    header: 'الأيام المزارة',
    key: 'days_visited',
    width: 13,
    align: 'center',
    numFmt: '0',
    value: (row) => row.days_visited,
  },
  {
    header: 'عدد الآليات',
    key: 'vehicles_count',
    width: 13,
    align: 'center',
    numFmt: '0',
    value: (row) => row.vehicles_count,
  },
  {
    header: 'أول دخول (بغداد)',
    key: 'first_entered_at',
    width: 23,
    align: 'center',
    value: (row) => formatDateTime(row.first_entered_at),
  },
  {
    header: 'آخر خروج (بغداد)',
    key: 'last_exited_at',
    width: 23,
    align: 'center',
    value: (row) => formatDateTime(row.last_exited_at),
  },
  {
    header: 'الطول (م)',
    key: 'length_m',
    width: 12,
    align: 'center',
    numFmt: '0.0',
    value: (row) => row.length_m,
  },
  {
    header: 'العرض (م)',
    key: 'width_m',
    width: 12,
    align: 'center',
    numFmt: '0.0',
    value: (row) => row.width_m,
  },
  {
    header: 'أقصى عمق (م)',
    key: 'max_depth_m',
    width: 15,
    align: 'center',
    numFmt: '0.0',
    value: (row) => row.max_depth_m,
  },
]

export const COVERAGE_EXPORT_PRESETS: readonly AmanahExportPreset[] = [
  {
    id: 'field',
    label: 'ملخص ميداني',
    hint: 'المكان والمحلة وحالة التغطية والزيارات',
    keys: [
      'place_code',
      'place_name',
      'place_kind',
      'mahalla_code',
      'coverage_state',
      'visits_count',
      'days_visited',
      'vehicles_count',
    ],
  },
]

export const CLOSED_ALLEY_EXPORT_COLUMNS: readonly AmanahExportColumn<BaghdadAmanahClosedAlley>[] =
  [
    {
      header: 'كود الزقاق',
      key: 'place_code',
      width: 16,
      align: 'center',
      value: (row) => row.place_code,
    },
    {
      header: 'اسم الزقاق',
      key: 'place_name',
      width: 28,
      wrap: true,
      value: (row) => row.place_name,
    },
    {
      header: 'رقم المحلة',
      key: 'mahalla_number',
      width: 14,
      align: 'center',
      value: (row) => row.mahalla_number,
    },
    {
      header: 'كود المحلة',
      key: 'mahalla_code',
      width: 14,
      align: 'center',
      value: (row) => row.mahalla_code,
    },
    {
      header: 'اسم المحلة',
      key: 'mahalla_name',
      width: 24,
      wrap: true,
      value: (row) => row.mahalla_name,
    },
    {
      header: 'سبب الإيقاف',
      key: 'out_of_scope_reason',
      width: 46,
      wrap: true,
      value: (row) => row.out_of_scope_reason ?? 'لم يُسجّل سبب الإيقاف بعد',
    },
    {
      header: 'تاريخ الإيقاف',
      key: 'out_of_scope_at',
      width: 23,
      align: 'center',
      value: (row) => formatDateTime(row.out_of_scope_at),
    },
  ]

export const CLOSED_ALLEY_EXPORT_PRESETS: readonly AmanahExportPreset[] = [
  {
    id: 'municipal-report',
    label: 'تقرير رسمي',
    hint: 'الزقاق والمحلة وسبب الإيقاف وتاريخه',
    keys: [
      'place_code',
      'place_name',
      'mahalla_number',
      'mahalla_name',
      'out_of_scope_reason',
      'out_of_scope_at',
    ],
  },
]

export const APPROVED_ALLEY_EXPORT_COLUMNS: readonly AmanahExportColumn<BaghdadAmanahApprovedAlleyRow>[] =
  [
    { header: 'اليوم', key: 'placeday', width: 13, align: 'center', value: (row) => row.placeday },
    {
      header: 'كود الزون',
      key: 'zone_code',
      width: 13,
      align: 'center',
      value: (row) => row.zone_code,
    },
    { header: 'اسم الزون', key: 'zone_name', width: 24, wrap: true, value: (row) => row.zone_name },
    {
      header: 'رقم الآلية',
      key: 'db_number',
      width: 14,
      align: 'center',
      value: (row) => row.db_number,
    },
    {
      header: 'اسم الآلية',
      key: 'vehicle_name',
      width: 22,
      wrap: true,
      value: (row) => row.vehicle_name,
    },
    {
      header: 'السائق',
      key: 'driver_name',
      width: 22,
      wrap: true,
      value: (row) => row.driver_name,
    },
    {
      header: 'نوع الآلية',
      key: 'vehicle_category_label',
      width: 18,
      align: 'center',
      value: (row) => row.vehicle_category_label ?? 'غير محدد',
    },
    {
      header: 'رقم المحلة',
      key: 'mahalla_number',
      width: 13,
      align: 'center',
      value: (row) => row.mahalla_number,
    },
    {
      header: 'كود المحلة',
      key: 'mahalla_code',
      width: 13,
      align: 'center',
      value: (row) => row.mahalla_code,
    },
    {
      header: 'اسم المحلة',
      key: 'mahalla_name',
      width: 24,
      wrap: true,
      value: (row) => row.mahalla_name,
    },
    {
      header: 'أرقام الأزقة',
      key: 'alley_numbers',
      width: 28,
      wrap: true,
      value: (row) => row.alley_numbers,
    },
    {
      header: 'أسماء الأزقة',
      key: 'alley_names',
      width: 36,
      wrap: true,
      value: (row) => row.alley_names,
    },
    {
      header: 'عدد الأزقة',
      key: 'alleys_count',
      width: 12,
      align: 'center',
      numFmt: '0',
      value: (row) => row.alleys_count,
    },
    {
      header: 'الزيارات المعتمدة',
      key: 'visits_count',
      width: 16,
      align: 'center',
      numFmt: '0',
      value: (row) => row.visits_count,
    },
    {
      header: 'أول دخول (بغداد)',
      key: 'first_entered_at',
      width: 23,
      align: 'center',
      value: (row) => formatDateTime(row.first_entered_at),
    },
    {
      header: 'آخر خروج (بغداد)',
      key: 'last_exited_at',
      width: 23,
      align: 'center',
      value: (row) => formatDateTime(row.last_exited_at),
    },
  ]

export const APPROVED_ALLEY_EXPORT_PRESETS: readonly AmanahExportPreset[] = [
  {
    id: 'formal',
    label: 'تقرير رسمي مختصر',
    hint: 'التاريخ والآلية ونوعها والسائق والمحلة وأرقام الأزقة والمجاميع',
    keys: [
      'placeday',
      'db_number',
      'vehicle_category_label',
      'driver_name',
      'mahalla_number',
      'mahalla_name',
      'alley_numbers',
      'alleys_count',
      'visits_count',
    ],
  },
]
