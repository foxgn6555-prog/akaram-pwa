/** 00235: عقد تصميم بوابة المالية — كل وحداتها تستخدم الرأس الموحد (كحلي/ذهبي) مباشرة أو عبر مكوّنات الإدارة العليا المشتركة. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = join(process.cwd(), 'src/portals/finance/pages')
const OWN = ['Budget/BudgetOverview', 'Payroll/PayrollOverview', 'Purchases/MaintenancePurchases', 'Contractors/ContractorWagesPage', 'Advances/FinanceAdvancesPage', 'Settlements/FinanceSettlementsPage', 'Letters/FinanceLettersPage', 'Expenses/FinanceExpensesPage',
  // 20261203000100: رواتب الآليات المؤجرة (رأس موحَّد ExecPageHeader)
  'RentedSalaries/FinanceRentedSalariesPage',
  // 20261203000840: قسم الأجر اليومي المستقل في بوابة المالية (رأس موحَّد ExecPageHeader)
  'RentedDailyRates/FinanceRentedDailyRatesPage']
const SHARED = { 'Dashboard/FinanceDashboard': 'ExecHome', 'Reports/FinancialReports': 'ExecReports', 'Announcements/FinanceAnnouncements': 'AnnouncementsPage',
  // مسار الصرف: القائمة والمعاينة مكوّنان مشتركان مع بوابة المدير المفوض (الرأس الموحَّد داخل DisbursementsListView، وللمعاينة رأس رجوع + حالة)
  'Disbursements/FinanceDisbursementsPage': 'DisbursementsListView', 'Disbursements/FinanceDisbursementDetailPage': 'DisbursementDetailView' }

describe('عقد تصميم بوابة المالية (00235)', () => {
  it('كل مسار في routes.tsx مغطّى', () => {
    const routes = readFileSync(join(process.cwd(), 'src/portals/finance/routes.tsx'), 'utf8')
    for (const m of routes.matchAll(/import\('\.\/pages\/([^']+)'\)/g)) expect([...OWN, ...Object.keys(SHARED)], m[1]).toContain(m[1])
  })
  it('الوحدات الخاصة تستخدم ExecPageHeader بلا رؤوس يدوية', () => {
    for (const name of OWN) {
      const src = readFileSync(join(dir, `${name}.tsx`), 'utf8')
      expect(src, name).toMatch(/<ExecPageHeader\b[\s\S]{0,300}?icon="[a-z-]+"[\s\S]{0,200}?title=/)
      expect(src, name).not.toMatch(/<h1\b/)
    }
  })
  it('الرئيسية والتقارير والإعلانات عبر المكوّنات المشتركة الموحدة', () => {
    for (const [page, shared] of Object.entries(SHARED)) expect(readFileSync(join(dir, `${page}.tsx`), 'utf8'), page).toContain(shared)
  })
})
