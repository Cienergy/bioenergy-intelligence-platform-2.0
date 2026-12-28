/** Screening IRR on ten equal EBITDA receipts. Tax, debt, and IDC stay outside this figure. */
export function screeningIrr(capexLakh: number, ebitdaLakh: number) {
  if (!(capexLakh > 0) || !(ebitdaLakh > 0)) return null;
  let rate = 0.12;
  for (let i = 0; i < 40; i++) {
    let npv = -capexLakh;
    let derivative = 0;
    for (let year = 1; year <= 10; year++) {
      const denom = (1 + rate) ** year;
      npv += ebitdaLakh / denom;
      derivative -= (year * ebitdaLakh) / (1 + rate) ** (year + 1);
    }
    if (Math.abs(derivative) < 1e-9) break;
    const next = rate - npv / derivative;
    if (!Number.isFinite(next) || next <= -0.99) return null;
    if (Math.abs(next - rate) < 1e-7) return next;
    rate = next;
  }
  return rate;
}

export function bandFromScore(score: number): "High" | "Medium" | "Low" {
  if (score >= 75) return "High";
  if (score >= 50) return "Medium";
  return "Low";
}
