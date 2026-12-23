import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { handleAppError } from '@lib/errors/error.handler'
import { useUiStore } from '@stores/ui.store'
import {
  mapPlansSdk,
  type MapPlanAssigneeType,
  type MapPlanTemplatePlanInput,
} from '@sdk/map-plans.sdk'

export const mapPlanKeys = {
  all: ['map-plans'] as const,
  templates: () => [...mapPlanKeys.all, 'templates'] as const,
  template: (id: string) => [...mapPlanKeys.all, 'template', id] as const,
  assignments: () => [...mapPlanKeys.all, 'assignments'] as const,
  dailyResults: (id: string, from: string, to: string) =>
    [...mapPlanKeys.all, 'daily-results', id, from, to] as const,
  unplannedPlaces: (id: string, from: string, to: string) =>
    [...mapPlanKeys.all, 'unplanned-places', id, from, to] as const,
  dailyItems: (id: string) => [...mapPlanKeys.all, 'daily-items', id] as const,
}

export function useMapPlanTemplates() {
  return useQuery({
    queryKey: mapPlanKeys.templates(),
    queryFn: mapPlansSdk.templates,
    staleTime: 30_000,
  })
}

export function useMapPlanTemplate(templateId: string | null) {
  return useQuery({
    queryKey: mapPlanKeys.template(templateId ?? ''),
    queryFn: () => mapPlansSdk.template(templateId as string),
    enabled: Boolean(templateId),
  })
}

export function useMapPlanAssignments() {
  return useQuery({
    queryKey: mapPlanKeys.assignments(),
    queryFn: mapPlansSdk.assignments,
    staleTime: 30_000,
  })
}

export function useMapPlanDailyResults(assignmentId: string | null, from: string, to: string) {
  return useQuery({
    queryKey: mapPlanKeys.dailyResults(assignmentId ?? '', from, to),
    queryFn: () => mapPlansSdk.dailyResults(assignmentId as string, from, to),
    enabled: Boolean(assignmentId && from && to && from <= to),
  })
}

export function useMapPlanUnplannedPlaces(assignmentId: string | null, from: string, to: string) {
  return useQuery({
    queryKey: mapPlanKeys.unplannedPlaces(assignmentId ?? '', from, to),
    queryFn: () => mapPlansSdk.unplannedPlaces(assignmentId as string, from, to),
    enabled: Boolean(assignmentId && from && to && from <= to),
  })
}

export function useMapPlanDailyItems(resultId: string | null) {
  return useQuery({
    queryKey: mapPlanKeys.dailyItems(resultId ?? ''),
    queryFn: () => mapPlansSdk.dailyItems(resultId as string),
    enabled: Boolean(resultId),
  })
}

function usePlanAction<TInput, TOutput>(
  mutationFn: (input: TInput) => Promise<TOutput>,
  successMessage: string,
) {
  const queryClient = useQueryClient()
  const addToast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mapPlanKeys.all })
      addToast({ type: 'success', message: successMessage })
    },
    onError: (error) => {
      addToast({
        type: 'error',
        message: handleAppError(error, { scope: 'mapPlans' }).message,
      })
    },
  })
}

export function useCreateMapPlanTemplate() {
  return usePlanAction(
    (input: { name: string; description: string; plans: MapPlanTemplatePlanInput[] }) =>
      mapPlansSdk.createTemplate(input),
    'حُفظ القالب بإصدار جديد',
  )
}

export function useUpdateMapPlanTemplate() {
  return usePlanAction(
    (input: {
      templateId: string
      name: string
      description: string
      plans: MapPlanTemplatePlanInput[]
    }) => mapPlansSdk.updateTemplate(input),
    'حُفظ إصدار جديد دون تغيير التفعيلات السابقة',
  )
}

export function useArchiveMapPlanTemplate() {
  return usePlanAction(
    (templateId: string) => mapPlansSdk.archiveTemplate(templateId),
    'أُرشف القالب مع الاحتفاظ بالتفعيلات والنتائج التاريخية',
  )
}

export function useCreateMapPlanAssignment() {
  return usePlanAction(
    (input: {
      planId: string
      assigneeType: MapPlanAssigneeType
      assigneeId: string
      startsOn: string
      endsOn: string
    }) => mapPlansSdk.createAssignment(input),
    'فُعّلت الخطة وحُفظت لقطة الإسناد',
  )
}

export function useCancelMapPlanAssignment() {
  return usePlanAction(
    (input: { assignmentId: string; reason: string }) =>
      mapPlansSdk.cancelAssignment(input.assignmentId, input.reason),
    'أُلغيت الخطة مع الاحتفاظ بسجلها التاريخي',
  )
}

export function useEvaluateMapPlanDay() {
  return usePlanAction(
    (input: { assignmentId: string; day: string }) =>
      mapPlansSdk.evaluateDay(input.assignmentId, input.day),
    'حُفظ تقييم اليوم في سجل الخطط الدائم',
  )
}

export function useSetMapPlanException() {
  return usePlanAction(
    (input: { itemId: string; reason: string }) =>
      mapPlansSdk.setException(input.itemId, input.reason),
    'حُفظ الاستثناء الموثّق دون تغيير نسبة الالتزام',
  )
}
