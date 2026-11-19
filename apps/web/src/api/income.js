// Monetary totals/counts come from the existing lessons summary, never from a page of rows.
export function adaptApiIncome(summary, lessons = []) {
  const month = row => ({
    ...row,
    total: BigInt(row.total ?? 0),
    bySubject: (row.bySubject || []).map(group => ({ ...group, total: BigInt(group.total ?? 0) })),
    topSubject: row.topSubject ? { ...row.topSubject, total: BigInt(row.topSubject.total ?? 0) } : null,
    lessons: (lessons || [])
      .filter(lesson => typeof lesson?.date === 'string' && lesson.date.slice(0, 7) === row.key)
      .map(lesson => ({ ...lesson, sessionFee: BigInt(lesson.feePerSessionMinor ?? 0) })),
  });
  if (!summary || !summary.currentMonth) {
    return { currentMonth: { key: '', total: 0n, lessonCount: 0, bySubject: [], topSubject: null, lessons: [] }, months: [] };
  }
  return {
    currentMonth: month(summary.currentMonth),
    months: (summary.months || []).map(month),
  };
}

// Only bounded drawing coordinates become Number; monetary labels keep their exact integers.
export function incomeChartRatio(value, maximum) {
  const amount = BigInt(value);
  const ceiling = BigInt(maximum);
  if (amount <= 0n || ceiling <= 0n) return 0;
  return amount >= ceiling ? 1 : Number(amount * 1000000n / ceiling) / 1000000;
}
