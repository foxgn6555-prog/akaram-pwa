import { Link } from 'react-router'
import { Activity, FileCheck2, Gauge, MapPinned, ShieldCheck } from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'

const SHORTCUTS = [
  {
    to: '/baghdad-amanah/map-planning',
    title: 'محرّر الخريطة',
    description: 'استعراض الشوارع والأزقة على الخريطة وتصدير العناصر المعروضة.',
    icon: MapPinned,
    tone: 'bg-cyan-50 text-cyan-800 ring-cyan-200',
  },
  {
    to: '/baghdad-amanah/map-planning/visits',
    title: 'الزيارات',
    description: 'تتبّع الزيارات المسجلة حسب الزون واليوم وحالة التأكيد.',
    icon: Activity,
    tone: 'bg-blue-50 text-blue-800 ring-blue-200',
  },
  {
    to: '/baghdad-amanah/map-planning/coverage',
    title: 'التغطية',
    description: 'عرض الأماكن المزارة وغير المزارة خلال يوم أو فترة محددة.',
    icon: Gauge,
    tone: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  },
  {
    to: '/baghdad-amanah/map-planning/approved-alley-report',
    title: 'الأزقة المزارة المعتمدة',
    description: 'تقرير بالأزقة ذات الزيارات المؤكدة فقط.',
    icon: FileCheck2,
    tone: 'bg-violet-50 text-violet-800 ring-violet-200',
  },
] as const

export default function BaghdadAmanahDashboardPage() {
  return (
    <div className="mx-auto max-w-7xl space-y-5" dir="rtl" data-testid="baghdad-amanah-dashboard">
      <ExecPageHeader
        icon="map-pin"
        title="أمانة بغداد"
        subtitle="بوابة التخطيط الجغرافي — خرائط وزيارات وتغطية وتقارير الأزقة المعتمدة."
      />

      <section
        className="rounded-2xl border border-cyan-200 bg-cyan-50 p-4 text-cyan-950"
        aria-label="حدود البوابة"
      >
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 shrink-0 text-cyan-700" size={20} />
          <div>
            <h2 className="font-black">وصول مستقل ومحدود</h2>
            <p className="mt-1 text-sm leading-6 text-cyan-900">
              بيانات هذه البوابة تُقرأ عبر خدمات مخصصة. محرّر الخريطة للعرض والتصدير فقط؛ لا توجد
              فيه أدوات تعديل.
            </p>
          </div>
        </div>
      </section>

      <section aria-label="اختصارات التخطيط الجغرافي" className="grid gap-3 sm:grid-cols-2">
        {SHORTCUTS.map(({ to, title, description, icon: Icon, tone }) => (
          <Link
            key={to}
            to={to}
            className="group flex min-h-32 items-start gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-md"
            data-testid={`shortcut-${to.split('/').pop() || 'map'}`}
          >
            <span
              className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ring-1 ${tone}`}
            >
              <Icon size={22} />
            </span>
            <span className="min-w-0">
              <span className="block text-base font-black text-slate-900 group-hover:text-cyan-800">
                {title}
              </span>
              <span className="mt-1 block text-sm leading-6 text-slate-600">{description}</span>
            </span>
          </Link>
        ))}
      </section>
    </div>
  )
}
