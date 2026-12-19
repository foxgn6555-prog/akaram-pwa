/** حساب تجريبي لتوزيع النسبة فقط؛ يجب تنفيذ الحساب المالي النهائي على قاعدة البيانات. */
export function previewPartiallyOverlappingPercentage(
  employeeGross: number,
  verifiedOverlappingGross: number,
  percent: number,
): { employeeTax: number; rentedTax: number } {
  if (
    ![employeeGross, verifiedOverlappingGross, percent].every(Number.isFinite) ||
    employeeGross < 0 ||
    verifiedOverlappingGross < 0 ||
    verifiedOverlappingGross > employeeGross ||
    percent < 0 ||
    percent > 100
  ) {
    throw new Error('TAX_OVERLAP_INVALID')
  }
  const roundMoney = (amount: number) => {
    const cents = Math.round((amount + Number.EPSILON) * 100)
    if (!Number.isSafeInteger(cents)) throw new Error('TAX_AMOUNT_INVALID')
    return cents / 100
  }
  // يُحتسب الإجمالي مرة واحدة، ثم يُسند استقطاع العمل المتداخل لكشف الآليات.
  const total = roundMoney((employeeGross * percent) / 100)
  const rentedTax = roundMoney((verifiedOverlappingGross * percent) / 100)
  return { employeeTax: roundMoney(total - rentedTax), rentedTax }
}
