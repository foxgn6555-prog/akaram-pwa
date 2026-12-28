import { useQuery } from '@tanstack/react-query'
import { isInclusiveRangeWithin } from './date-range'
import {
  baghdadAmanahMapSdk,
  type BaghdadAmanahPlaceKind,
  type BaghdadAmanahVisitStatus,
} from '@sdk/baghdad-amanah-map.sdk'

export const baghdadAmanahMapKeys = {
  all: ['baghdad-amanah-map'] as const,
  zones: () => ['baghdad-amanah-map', 'zones'] as const,
  places: (zoneId: string, kind: BaghdadAmanahPlaceKind | null) =>
    ['baghdad-amanah-map', 'places', zoneId, kind ?? 'all'] as const,
  visits: (
    zoneId: string,
    day: string,
    kind: BaghdadAmanahPlaceKind | null,
    status: BaghdadAmanahVisitStatus | null,
  ) => ['baghdad-amanah-map', 'visits', zoneId, day, kind ?? 'all', status ?? 'all'] as const,
  coverage: (zoneId: string, from: string, to: string, kind: BaghdadAmanahPlaceKind | null) =>
    ['baghdad-amanah-map', 'coverage', zoneId, from, to, kind ?? 'all'] as const,
  coverageRollup: (zoneId: string, from: string, to: string, kind: BaghdadAmanahPlaceKind | null) =>
    ['baghdad-amanah-map', 'coverage-rollup', zoneId, from, to, kind ?? 'all'] as const,
  closedAlleys: (zoneId: string) => ['baghdad-amanah-map', 'closed-alleys', zoneId] as const,
  approvedAlleyReport: (zoneId: string, from: string, to: string, mahalla: string) =>
    ['baghdad-amanah-map', 'approved-alley-report', zoneId, from, to, mahalla] as const,
}

export function useBaghdadAmanahZones() {
  return useQuery({
    queryKey: baghdadAmanahMapKeys.zones(),
    queryFn: () => baghdadAmanahMapSdk.zones(),
    staleTime: 5 * 60_000,
  })
}

export function useBaghdadAmanahPlaces(
  zoneId: string | null,
  kind: BaghdadAmanahPlaceKind | null = null,
) {
  return useQuery({
    queryKey: baghdadAmanahMapKeys.places(zoneId ?? '', kind),
    queryFn: () => baghdadAmanahMapSdk.places(zoneId as string, kind ?? undefined),
    enabled: Boolean(zoneId),
    staleTime: 2 * 60_000,
  })
}

export function useBaghdadAmanahVisits(
  zoneId: string | null,
  day: string,
  kind: BaghdadAmanahPlaceKind | null,
  status: BaghdadAmanahVisitStatus | null,
) {
  return useQuery({
    queryKey: baghdadAmanahMapKeys.visits(zoneId ?? '', day, kind, status),
    queryFn: () =>
      baghdadAmanahMapSdk.visits({
        zoneId: zoneId as string,
        day,
        kind: kind ?? undefined,
        status: status ?? undefined,
      }),
    enabled: Boolean(zoneId && day),
    staleTime: 60_000,
  })
}

export function useBaghdadAmanahCoverage(
  zoneId: string | null,
  from: string,
  to: string,
  kind: BaghdadAmanahPlaceKind | null,
) {
  return useQuery({
    queryKey: baghdadAmanahMapKeys.coverage(zoneId ?? '', from, to, kind),
    queryFn: () =>
      baghdadAmanahMapSdk.coverage({ zoneId: zoneId as string, from, to, kind: kind ?? undefined }),
    enabled: Boolean(zoneId && isInclusiveRangeWithin(from, to, 93)),
    staleTime: 60_000,
  })
}

export function useBaghdadAmanahCoverageRollup(
  zoneId: string | null,
  from: string,
  to: string,
  kind: BaghdadAmanahPlaceKind | null,
) {
  return useQuery({
    queryKey: baghdadAmanahMapKeys.coverageRollup(zoneId ?? '', from, to, kind),
    queryFn: () =>
      baghdadAmanahMapSdk.coverageRollup({
        zoneId: zoneId as string,
        from,
        to,
        kind: kind ?? undefined,
      }),
    enabled: Boolean(zoneId && isInclusiveRangeWithin(from, to, 93)),
    staleTime: 60_000,
  })
}

export function useBaghdadAmanahClosedAlleys(zoneId: string | null) {
  return useQuery({
    queryKey: baghdadAmanahMapKeys.closedAlleys(zoneId ?? ''),
    queryFn: () => baghdadAmanahMapSdk.closedAlleys(zoneId as string),
    enabled: Boolean(zoneId),
    staleTime: 60_000,
  })
}

export function useBaghdadAmanahApprovedAlleyReport(
  zoneId: string | null,
  from: string,
  to: string,
  mahalla = '',
) {
  return useQuery({
    queryKey: baghdadAmanahMapKeys.approvedAlleyReport(zoneId ?? '', from, to, mahalla),
    queryFn: () =>
      baghdadAmanahMapSdk.approvedAlleyReport({
        zoneId: zoneId as string,
        from,
        to,
        mahalla: mahalla || null,
      }),
    enabled: Boolean(zoneId && isInclusiveRangeWithin(from, to, 32)),
    staleTime: 60_000,
  })
}
