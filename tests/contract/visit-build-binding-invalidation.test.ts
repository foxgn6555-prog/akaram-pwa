/**
 * عقد إبطال بناء الزيارات عند تغيّر الربط.
 *
 * يُثبّت ثلاثة أعطال مُقاسة على الإنتاج 2026-12-07 (راجع ترويسة الترحيل
 * `20261207000100_visit_build_invalidate_on_rebind.sql`):
 *   ① ربط آلية بجهاز بعد البناء لا يُبطل البناء ⇒ زيارات ناقصة صامتة
 *      (٢٤ آلية فقط لها زيارات من ٦٤ لها نقاط).
 *   ② الترتيب «الأقدم أولاً» يجوّع اليوم الحالي (٣ دورات «empty: 6» بلا تقدّم).
 *   ③ النوافذ الميتة (حُذفت نقاطها بالاحتفاظ) تدخل حلقة إعادة بناء لا نهائية.
 *
 * الاختبارات نصّية على الترحيل: تُثبّت وجود الآليات وغياب الأنماط التي كانت
 * تُنتج الأعطال — وتفشل إن عاد أحدها في تعديل لاحق.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const MIGRATION = 'supabase/migrations/20261207000100_visit_build_invalidate_on_rebind.sql'
const BACKFILL = 'supabase/migrations/20261207000200_map_visits_backfill_vehicle_from_binding.sql'

const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

/** الكود الحيّ فقط: نُسقط التعليقات كي لا يُطابق النص الذي **يوثّق** العيب. */
const codeOnly = (p: string) =>
  read(p)
    .split('\n')
    .filter((l) => {
      const t = l.trim()
      return !t.startsWith('--') && !t.startsWith('*') && !t.startsWith('/*')
    })
    .join('\n')

const sql = () => codeOnly(MIGRATION)
const backfillSql = () => codeOnly(BACKFILL)

describe('① توقيع عدد الروابط على صفوف البناء', () => {
  it('العمود bindings_at_build يُضاف بأمان التكرار', () => {
    expect(sql()).toMatch(/alter table public\.gps_visit_builds\s+add column if not exists bindings_at_build integer/)
  })

  it('العمود موثَّق بغرضه (يُقرأ في التقارير والتشخيص)', () => {
    expect(read(MIGRATION)).toContain('comment on column public.gps_visit_builds.bindings_at_build')
  })

  it('التوقيع يُكتب في المسارات الثلاثة: بنى / فراغ / فشل', () => {
    const s = sql()
    const inserts = s.match(/insert into public\.gps_visit_builds/g) ?? []
    // ثلاثة مسارات إدراج: empty و built و failed
    expect(inserts.length).toBe(3)
    // كل مسار يحمل العمود في قائمة الأعمدة
    expect(s.match(/points_at_build, bindings_at_build,?/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
    expect(s).toContain('bindings_at_build,')
  })

  it('القراءة مرة واحدة لكل دورة — لا تُقرأ داخل الحلقة فيتغيّر المعنى', () => {
    const s = sql()
    expect(s).toContain('v_binds := (select count(*) from public.gps_vehicle_bindings);')
    // القراءة قبل `for r in` (خارج الحلقة)
    const readAt = s.indexOf('v_binds := (select count(*)')
    const loopAt = s.indexOf('for r in')
    expect(readAt).toBeGreaterThan(-1)
    expect(loopAt).toBeGreaterThan(readAt)
  })
})

describe('② شرط الانتخاب يرى جدول الربط', () => {
  it('النافذة تُنتخب عند اختلاف عدد الروابط', () => {
    expect(sql()).toContain('b.bindings_at_build is distinct from v_binds')
  })

  it('الصفوف القديمة (NULL) تُنتخب مرة واحدة لإعادة بنائها بالروابط الكاملة', () => {
    expect(sql()).toContain('b.bindings_at_build is null and exists')
  })

  it('الشرط مقيَّد بوجود نقاط — وإلا انتُخبت نوافذ ميتة إلى الأبد', () => {
    const s = sql()
    // كل شرط ربط يُتبعه فحص وجود نقاط في النافذة
    // ٤ مواضع: (بُني قبل التوقيع + تغيّر الروابط) × (الفرع المنتهي + الفرع الجاري)
    const bindingConds = s.match(/bindings_at_build is (?:null|distinct from v_binds) and exists/g) ?? []
    expect(bindingConds.length).toBe(4)
    expect(s).toMatch(/where h\.fix_time >= n\.win_start and h\.fix_time < n\.win_end/)
  })

  it('الشرط يظهر في الفرعين: النافذة المنتهية والجارية', () => {
    const s = sql()
    const completed = s.indexOf('n.win_end <= now()')
    const ongoing = s.indexOf('n.win_end > now()')
    expect(completed).toBeGreaterThan(-1)
    expect(ongoing).toBeGreaterThan(completed)
    // كلا الفرعين يحمل شرط التوقيع
    const segment = s.slice(completed, s.indexOf('MAP_BUILD_SEALED_GATE'))
    expect((segment.match(/bindings_at_build/g) ?? []).length).toBeGreaterThanOrEqual(4)
  })
})

describe('③ المُشغِّل يُبطل بدقة ولا يُبطل كل شيء', () => {
  it('مُشغِّل على الإدراج والتحديث والحذف معاً', () => {
    const s = sql()
    expect(s).toMatch(/create trigger gps_vehicle_bindings_visit_invalidate/)
    expect(s).toMatch(/after insert or update or delete on public\.gps_vehicle_bindings/)
    expect(s).toMatch(/for each row execute function app\.visit_build_invalidate_for_binding/)
  })

  it('يُعاد إنشاؤه بأمان (drop if exists قبل create)', () => {
    expect(sql()).toContain('drop trigger if exists gps_vehicle_bindings_visit_invalidate')
  })

  it('الإبطال محدود بنطاق نقاط الجهاز — لا يمسح كل التاريخ', () => {
    const s = sql()
    expect(s).toContain('select min(h.fix_time), max(h.fix_time)')
    expect(s).toMatch(/where h\.device_id = v_device/)
    expect(s).toMatch(/w\.win_start <= v_win_end\s+and w\.win_end\s+>= v_win_start/)
  })

  it('جهاز بلا نقاط لا يُبطل شيئاً (لا يوجد ما يتغيّر)', () => {
    const s = sql()
    expect(s).toMatch(/if v_win_start is null then\s+return null;/)
  })

  it('الإبطال لا يحذف زيارات — يضع علامة فقط', () => {
    const s = sql()
    const fn = s.slice(s.indexOf('create or replace function app.visit_build_invalidate_for_binding'))
    const body = fn.slice(0, fn.indexOf('end $$;'))
    expect(body).not.toMatch(/delete from public\.map_visits/)
    expect(body).toMatch(/set bindings_at_build = null/)
  })

  it('الدالة محصّنة ضد الاستدعاء المباشر من العملاء', () => {
    expect(sql()).toMatch(/revoke all on function app\.visit_build_invalidate_for_binding\(\) from public, anon, authenticated/)
  })
})

describe('④ ترتيب الانتخاب: الأحدث أولاً', () => {
  it('الترتيب تنازلي على نهاية النافذة — وإلا تجوّع اليوم الحالي', () => {
    expect(sql()).toContain('n.win_end desc')
  })

  it('النوافذ المنتهية تُقدَّم على الجارية (لا يتضوّر الجاري)', () => {
    expect(sql()).toContain('order by case when n.win_end <= now() then 0 else 1 end')
  })

  it('لا يعود الترتيب التصاعدي القديم', () => {
    const s = sql()
    // النمط القديم: `n.win_end,` بلا desc في سطر الترتيب
    expect(s).not.toMatch(/order by case when n\.win_end <= now\(\) then 0 else 1 end,\s+n\.win_end,/)
  })
})

describe('⑤ تحييد النوافذ الميتة يمنع الحلقة اللانهائية', () => {
  it('صفوف بلا نقاط تُثبَّت علامتها بدل أن تبقى NULL', () => {
    const s = sql()
    expect(s).toMatch(/update public\.gps_visit_builds b\s+set bindings_at_build = \(select count\(\*\) from public\.gps_vehicle_bindings\)/)
    expect(s).toMatch(/where b\.bindings_at_build is null\s+and not exists/)
  })

  it('التحييد لا يمسّ صفاً له نقاط (تلك تُعاد بناؤها فعلاً)', () => {
    expect(sql()).toMatch(/not exists \(\s+select 1\s+from public\.gps_device_position_history h/)
  })
})

describe('⑥ البوابات المحمية لم تُمسّ', () => {
  const gates = [
    'MAP_BUILD_SEALED_GATE',
    'MAP_BUILD_WINDOW_SCOPE',
    'MAP_BUILD_GUARD_INSUFFICIENT_POINTS',
  ]

  for (const gate of gates) {
    it(`${gate} ما زالت في التعريف`, () => {
      expect(sql()).toContain(gate)
    })
  }

  it('القفل الاستشاري والميزانية الزمنية كما هي', () => {
    const s = sql()
    expect(s).toContain('pg_try_advisory_xact_lock(918273645)')
    expect(s).toContain("interval '90 seconds'")
  })

  it('بوابة الخروج الاستباقية لا تزال موجودة', () => {
    expect(sql()).toContain("'reason', 'nothing_pending'")
  })

  it('إشعار الفشل بالطريقة الممنوعة-التكرار لا يزال موجوداً', () => {
    expect(sql()).toContain('app.notify_by_role_deduped')
  })

  it('سجل الاحتفاظ يُكتب بعد كل دورة ناجحة', () => {
    expect(sql()).toContain("app.data_retention_log(null, 'map_visits', 'visit_build_run_pending'")
  })
})

describe('⑦ الفحص الذاتي لا يشترط بيانات (قاعدة فارغة = حالة مشروعة)', () => {
  it('لا يوجد raise مشروط بعدد صفوف', () => {
    const s = sql()
    // النمط الذي أسقط CI سابقاً: `if v_x = 0 then raise exception`
    expect(s).not.toMatch(/if\s+v_\w+\s*=\s*0\s+then\s+raise\s+exception/i)
  })

  it('الفحص الذاتي يتحقق من العمود والمُشغِّل والشرط والترتيب', () => {
    const s = sql()
    expect(s).toContain('VISIT_BINDING_SELFCHECK')
    expect(s).toContain("column_name='bindings_at_build'")
    expect(s).toContain("tgname='gps_vehicle_bindings_visit_invalidate'")
  })

  it('الفحص الذاتي يفشل بصوت عالٍ لو اختفت بوابة', () => {
    expect(sql()).toContain('إحدى البوابات المحمية اختفت')
  })
})

describe('⑨ اليوم الحالي داخل النطاق', () => {
  it('النطاق يبدأ من صفر — اليوم الحالي لا يُبنى بدونه', () => {
    const s = sql()
    expect(s).toContain('generate_series(0, 8) k')
    expect(s).not.toContain('generate_series(1, 8) k')
  })

  it('النطاق يظهر في الموضعين: بوابة الخروج الاستباقية واختيار النوافذ', () => {
    const s = sql()
    const hits = s.match(/generate_series\(0, 8\) k/g) ?? []
    expect(hits.length).toBe(2)
  })

  it('الشفت الجاري محمي بفاصل ٥ دقائق — لا إعادة بناء كل دورة', () => {
    expect(sql()).toContain("b.finished_at < now() - interval '5 minutes'")
  })
})

describe('⑧ تعبئة vehicle_id التاريخية', () => {
  it('التعبئة مشروطة بـ vehicle_id is null — لا تُعدَّل زيارة مربوطة', () => {
    const s = backfillSql()
    expect(s).toContain('where v.vehicle_id is null')
    expect(s).toMatch(/set vehicle_id = s\.vid/)
  })

  it('تتجنّب تعارض الفهرس الفريد map_visits_uk', () => {
    const s = backfillSql()
    expect(s).toContain('not exists')
    expect(s).toMatch(/x\.vehicle_id = f\.vid/)
    expect(s).toMatch(/x\.entered_at = f\.entered_at/)
  })

  it('لا تحذف ولا تمسّ زمن الزيارة أو حالتها', () => {
    const s = backfillSql()
    expect(s).not.toMatch(/delete from public\.map_visits/)
    expect(s).not.toMatch(/set\s+.*(entered_at|exited_at|dwell_seconds|status)\s*=/)
  })

  it('تُسجَّل النتيجة في سجل الاحتفاظ', () => {
    expect(backfillSql()).toContain("'backfill_vehicle_from_binding'")
  })

  it('الفحص الذاتي للتعبئة لا يشترط بيانات أيضاً', () => {
    expect(backfillSql()).not.toMatch(/if\s+v_\w+\s*=\s*0\s+then\s+raise\s+exception/i)
  })
})
