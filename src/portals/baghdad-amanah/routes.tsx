import { lazy } from '@lib/router/lazy'
import { Suspense, type ReactNode } from 'react'
import type { RouteObject } from 'react-router'
import { LoadingSpinner } from '@components/feedback/LoadingSpinner'
const NotFoundPage = lazy(() => import('@portals/public/pages/NotFound/NotFoundPage'))

const DashboardPage = lazy(() => import('./pages/BaghdadAmanahDashboardPage'))
const MapEditorPage = lazy(() => import('./pages/BaghdadAmanahMapEditorPage'))
const VisitsPage = lazy(() => import('./pages/BaghdadAmanahVisitsPage'))
const CoveragePage = lazy(() => import('./pages/BaghdadAmanahCoveragePage'))
const ApprovedAlleyReportPage = lazy(() => import('./pages/BaghdadAmanahApprovedAlleyReportPage'))
const ClosedAlleysPage = lazy(() => import('./pages/BaghdadAmanahClosedAlleysPage'))
const s = (node: ReactNode): ReactNode => (
  <Suspense fallback={<LoadingSpinner fullScreen />}>{node}</Suspense>
)

export const customRoutes: RouteObject[] = [
  { path: '', element: s(<DashboardPage />) },
  { path: 'map-planning', element: s(<MapEditorPage />) },
  { path: 'map-planning/visits', element: s(<VisitsPage />) },
  { path: 'map-planning/coverage', element: s(<CoveragePage />) },
  { path: 'map-planning/approved-alley-report', element: s(<ApprovedAlleyReportPage />) },
  { path: 'map-planning/closed-alleys', element: s(<ClosedAlleysPage />) },
  // buildPortalRoutes يضيف صندوق الموافقات تلقائياً لكل بوابة؛ لا تمنح هذه البوابة وحدة أو بيانات موافقات.
  { path: 'approvals', element: s(<NotFoundPage inPortal />) },
]
