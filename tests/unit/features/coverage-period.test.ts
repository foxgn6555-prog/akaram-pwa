/**
 * تغطية الأزقة على فترة — حارس بلاغ «كل شيء غير مزار».
 *
 * البلاغ (صاحب المشروع): «حدّدت تاريخ من ١ إلى اليوم، والزيارات لم تتغيّر —
 * يظهر كل شيء غير مزار». السبب: الجدول كان يُبنى من `day` بينما `from`/`to`
 * تخصّ التصدير وحده.
 *
 * هذه الاختبارات تحرس **العقد** لا الشكل: مَن زِير ولو يوماً واحداً خلال
 * الفترة يخرج من «لم تُزر»، ومن لم يُزر طوال الفترة يبقى فيها.
 */
import { describe, expect, it } from 'vitest'
import { placeCoverageState, type PlaceCoverageRow } from '@sdk/map-planning.sdk'
import { coverageStateOf } from '@features/map-planning/coverage-export'

const row = (over: Partial<PlaceCoverageRow>): PlaceCoverageRow =>
  ({
    place_kind: 'alley',
    place_id: 'a1',
    place_code: 'ALY-0032',
    place_name: '959-2',
    mahalla_code: '959',
    width_m: 3,
    length_m: 91,
    visited: false,
    confirmed: false,
    uncertain_visits: 0,
    visits_count: 0,
    first_entered_at: null,
    last_exited_at: null,
    total_dwell_seconds: 0,
    vehicles_count: 0,
    max_depth_m: null,
    days_visited: 0,
    ...over,
  }) as PlaceCoverageRow

describe('حالة التغطية — ثلاثية صريحة لا «صفر كاذب»', () => {
  it('زيارة مؤكَّدة خلال الفترة ⇒ «مؤكد»', () => {
    expect(placeCoverageState(row({ visited: true, confirmed: true, visits_count: 1, days_visited: 1 })))
      .toBe('confirmed')
  })

  it('زيارة على حالتها غير المؤكدة ⇒ «غير مؤكد» لا «لم تُزر»', () => {
    expect(placeCoverageState(row({ visited: true, confirmed: false, uncertain_visits: 1 })))
      .toBe('uncertain')
  })

  it('بلا زيارة طوال الفترة ⇒ «لم تُزر»', () => {
    expect(placeCoverageState(row({ visited: false, confirmed: false }))).toBe('not_entered')
  })

  /**
   * جوهر البلاغ: زقاق زُرت **يومين فقط في الشهر**.
   * `days_visited = 2` مع `visited = true` ⇒ يجب ألا يظهر في «لم تُزر».
   */
  it('زيارة يومين داخل شهر كامل ⇒ ليس «لم تُزر»', () => {
    const r = row({ visited: true, confirmed: true, visits_count: 3, days_visited: 2 })
    expect(placeCoverageState(r)).not.toBe('not_entered')
    expect(placeCoverageState(r)).toBe('confirmed')
  })

  /** والعكس: `days_visited = 0` هو معنى «لم تُزر» بالضبط. */
  it('صفر أيام زيارة ⇒ «لم تُزر»', () => {
    expect(placeCoverageState(row({ visited: false, days_visited: 0 }))).toBe('not_entered')
  })

  it('الشاشة والتصدير لا يفترقان في أي تركيبة', () => {
    const combos: Partial<PlaceCoverageRow>[] = [
      { visited: false, confirmed: false, days_visited: 0 },
      { visited: true, confirmed: false, days_visited: 1 },
      { visited: true, confirmed: true, days_visited: 2 },
      { visited: true, confirmed: true, visits_count: 12, days_visited: 5 },
      { visited: false, confirmed: false, uncertain_visits: 0, days_visited: 0 },
    ]
    for (const c of combos) {
      const r = row(c)
      expect(placeCoverageState(r)).toBe(coverageStateOf(r))
    }
  })
})

describe('عقد القاعدة — confirmed يستلزم visited', () => {
  /**
   * في `map_coverage_by_place_range`:
   *   visited   = (v.place_id is not null)
   *   confirmed = coalesce(v.confirmed_n, 0) > 0
   * وكلاهما مشتق من الصف نفسه ⇒ confirmed ⇒ visited بنيوياً.
   */
  it('زيارة مؤكَّدة لا تكون «لم تُزر» أبداً', () => {
    for (const days of [1, 2, 7, 30]) {
      const r = row({ visited: true, confirmed: true, days_visited: days })
      expect(placeCoverageState(r)).toBe('confirmed')
    }
  })
})
