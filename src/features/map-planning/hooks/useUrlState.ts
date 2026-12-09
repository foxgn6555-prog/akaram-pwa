/**
 * حالة مرشّح محفوظة في عنوان الصفحة — للمشاركة والرجوع.
 *
 * ## لماذا العنوان لا `useState` فقط
 * شكوى متكرّرة: «أرسل لي الرابط الذي تُظهر فيه هذه الزيارات». بحالة داخلية
 * يصير الرابط دائماً الصفحة الافتراضية، فيصل المُرسَل إليه إلى شاشة أخرى.
 * وثانياً زرّ الرجوع في المتصفّح يجب أن يُرجع المرشّح السابق لا أن يخرج من
 * الصفحة — وهذا ما يوفّره العنوان أصلاً بلا كود إضافي.
 *
 * ## القرارات
 * ① **استبدال لا تراكم** (`replace: true`): تغيير المرشّح ليس تنقّلاً، ولو
 *    أضفنا سجلاً لكل ضغطة لاحتاج المستخدم عشرين ضغطة «رجوع» للخروج.
 *    التنقّل الحقيقي (اختيار صفحة) يبقى في السجل كما هو.
 * ② **القيمة الافتراضية تُحذف من العنوان** كي يبقى نظيفاً: `/visits` لا
 *    `/visits?day=2026-11-24&zone=…` حين لا يوجد مرشّح فعلي.
 * ③ **قيمة غير صالحة تُتجاهَل** وتعود للافتراضي — الرابط قد يأتي من نسخة
 *    قديمة أو من تحرير يدوي، فلا نُسقط الصفحة ولا نمرّر `NaN` إلى القاعدة.
 * ④ **حالة محلية للكتابة الفورية**: `setUrlState` تحدّث الحالة فوراً ثم
 *    العنوان، لأن `useSearchParams` قد يتأخّر إطاراً فيتقطّع مؤشّر الكتابة
 *    داخل حقل البحث. الحالة المحلية تُزامَن مع العنوان عند تغيّره من خارجه
 *    (زرّ الرجوع).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

type Options<T> = {
  /** القيمة الافتراضية — تُحذف من العنوان، وتُرجَع عند غياب/فساد القيمة */
  fallback: T
  /** يتحقق من قيمة العنوان ويحوّلها؛ يُرجع `undefined` إن كانت غير صالحة */
  parse: (raw: string) => T | undefined
  /** يحوّل القيمة إلى نصّ للعنوان */
  serialize?: (value: T) => string
}

const identity = (v: string) => v

/**
 * آخر قيمة كتبها كل هوك — مشتركة بين كل `useUrlState` في الصفحة.
 *
 * لماذا مرجع على مستوى الوحدة؟ لأن هوكات متعددة في صفحة واحدة تتشارك
 * شريط عنوان واحد، وReact لا يُعيد تصييرها كلها في اللحظة نفسها. بلا هذا
 * المرجع يمحو آخرُ هوكٍ كتبَ مفاتيحَ كتبها غيره — وهو العطل المُبلَّغ عنه.
 *
 * ⚠ لا يُستخدم لتخزين حالة العرض (ذلك عمل `useState`)؛ هو سجلّ مطابقة
 * العنوان فقط، ويُصحَّح عند أي تغيّر خارجي في العنوان.
 */
const live = new Map<string, string | null>()

/**
 * يقرأ ويكتب قيمة واحدة في `?key=` مع مزامنة كاملة.
 *
 * @param key اسم المعامل في العنوان
 * @param fallback القيمة الافتراضية
 * @param parse تحويل+تحقق من النصّ
 * @param serialize تحويل إلى نصّ (الافتراضي `String`)
 */
export function useUrlState<T>(
  key: string,
  { fallback, parse, serialize = String }: Options<T>,
): [T, (next: T) => void] {
  const [params, setParams] = useSearchParams()

  const fromUrl = (): T => {
    const raw = params.get(key)
    if (raw === null || raw === '') return fallback
    const parsed = parse(raw)
    return parsed === undefined ? fallback : parsed
  }

  const [value, setValue] = useState<T>(fromUrl)

  /**
   * تنظيف السجل عند مغادرة الصفحة.
   *
   * بلا هذا يبقى مفتاح `ekind` من صفحة التقرير مسجَّلاً، فيلوّث عنوان
   * صفحة أخرى تستخدم نفس الاسم لاحقاً. التنظيف عند إزالة المكوّن فقط —
   * لا عند كل تصيير، وإلا فقدنا الغرض.
   */
  useEffect(() => {
    const mountedKey = key
    /*
     * حذف فوري وبلا شرط عند مغادرة الصفحة.
     *
     * نسخة سابقة كانت تحذف فقط إذا كانت القيمة مسجَّلة تساوي الافتراضي —
     * وذلك تركَ `null` (أي «مفتاح محذوف») في السجل عند مغادرة صفحة كان
     * نوعها الافتراضي، فأول كتابة في الصفحة التالية كانت **تمحو** ذلك
     * المفتاح من عنوانٍ جاء به من رابط مشترك. أُثبت العطل باختبار.
     *
     * الحذف الدائم آمن: الحذف عند الإزالة يسبق تركيب الصفحة التالية،
     * فلا تتسرّب مفاتيح `cols` بين صفحة التغطية وصفحة التقرير رغم
     * تشابه الاسم.
     */
    return () => {
      live.delete(mountedKey)
    }
    // key ثابت للمكوّن عملياً
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  /** آخر نصّ كتبناه نحن — لتمييز تغيّر العنوان من الخارج عن تغيّرنا */
  const lastWritten = useRef<string | null>(params.get(key))

  // العنوان تغيّر من خارجه (رجوع/رابط جديد): نتبع العنوان لا الحالة المحلية
  useEffect(() => {
    const raw = params.get(key)
    if (raw === lastWritten.current) return
    lastWritten.current = raw
    const parsed = raw === null || raw === '' ? fallback : parse(raw)
    setValue(parsed === undefined ? fallback : parsed)
    // parse/fallback ثابتتان عملياً (تُعرَّف في أعلى المكوّن) — لا نُدرجهما
    // كتبعية كي لا تُعاد المزامنة عند كل تصيير وتُصفّر الحالة المحلية
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, key])

  const set = useCallback(
    (next: T) => {
      setValue(next)
      const text = serialize(next)
      const isDefault = text === '' || next === fallback
      const raw = isDefault ? null : text
      lastWritten.current = raw
      /**
       * ⚠ عيب جوهري مُصلَح: كان `setParams` يُستدعى بمُحدِّث يعتمد على
       * `prev` وحده، والصفحة تستخدم **أربعة** هوكات URL متزامنة
       * (zone · day · ekind · cols). كل هوك يمسك نسخته من `params`،
       * وعندما يتغيّر مفتاح آخر لا تُحدَّث نسخته في اللحظة نفسها.
       *
       * الأثر المقيس بلاغاً: بعد `?ekind=custom`، تغيير الأعمدة كان يُنتج
       * `?cols=...` وحده — أي أن `ekind` **يُمحى** فيرتدّ النوع إلى
       * `sheet`. وهو عين ما وصفه المستخدم: «أضغط مخصّص فيعود لورقة الشركة».
       *
       * الإصلاح لا يعتمد على `window.location` (يختلف بين المتصفح والذاكرة):
       * نقرأ آخر قيمة معروفة لكل مفتاح من مرجع مشترك على مستوى الوحدة،
       * يكتب فيه كل هوك عند كل تغيير. فيبقى العنوان مرآةً كاملة للحالة
       * مهما تزامن الهوكات. و`prev` يظل الأساس (يحمل ما لم يمرّ على
       * مرجعنا، كتعديل يدوي في العنوان).
       */
      live.set(key, raw)
      setParams(
        (prev) => {
          const base = new URLSearchParams(prev)
          // أعد كل مفتاح نعرف قيمته الحقيقية من الهوكات الحيّة
          live.forEach((v, k) => {
            if (v === null) base.delete(k)
            else base.set(k, v)
          })
          if (raw === null) base.delete(key)
          else base.set(key, raw)
          return base
        },
        { replace: true },
      )
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, fallback, serialize],
  )

  return [value, set]
}

/** مرشّح نصّي — الاختصار الأكثر استعمالاً (بحث/كود محلة) */
export function useUrlText(key: string, fallback = ''): [string, (v: string) => void] {
  return useUrlState<string>(key, { fallback, parse: identity })
}

/**
 * مرشّح منطقي (`true`/`false`) — يظهر في العنوان كـ`?k=1` فقط حين يكون `true`.
 * الافتراضي `false`: العنوان يبقى نظيفاً في الحالة الشائعة.
 */
export function useUrlBool(key: string): [boolean, (v: boolean) => void] {
  return useUrlState<boolean>(key, {
    fallback: false,
    parse: (raw) => (raw === '1' || raw === 'true' ? true : raw === '0' || raw === 'false' ? false : undefined),
    serialize: (v) => (v ? '1' : ''),
  })
}

/**
 * مرشّح من مجموعة قيم محدودة (تبويب/حالة/نوع).
 * `undefined` تُرجع للافتراضي وتُحذف من العنوان.
 */
export function useUrlChoice<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
): [T, (v: T) => void] {
  return useUrlState<T>(key, {
    fallback,
    parse: (raw) => (allowed.includes(raw as T) ? (raw as T) : undefined),
  })
}
