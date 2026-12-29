/** Screening project returns from the economics assumptions. */

export type ReturnAssumptions = {
  lifeYears: number;
  constructionMonths: number;
  utilisationY1: number;
  utilisationLater: number;
  debtShare: number;
  interestRate: number;
  tenureYears: number;
  taxRate: number;
  depreciationRate: number;
};

export type ProjectReturns = {
  projectIrr: number | null;
  equityIrr: number | null;
  dscr: number | null;
  paybackYears: number | null;
  ebitdaLakh: number;
  capexLakh: number;
  netCapexLakh: number;
};

function irr(cashflows: number[]) {
  let rate = 0.12;
  for (let i = 0; i < 50; i++) {
    let npv = 0;
    let derivative = 0;
    for (let t = 0; t < cashflows.length; t++) {
      const denom = (1 + rate) ** t;
      npv += cashflows[t] / denom;
      if (t > 0) derivative -= (t * cashflows[t]) / (1 + rate) ** (t + 1);
    }
    if (Math.abs(derivative) < 1e-9) break;
    const next = rate - npv / derivative;
    if (!Number.isFinite(next) || next <= -0.99) return null;
    if (Math.abs(next - rate) < 1e-7) return next;
    rate = next;
  }
  return Number.isFinite(rate) ? rate : null;
}

export function projectReturns(opts: {
  capexLakh: number;
  subsidyLakh: number;
  /** EBITDA at the later-year utilisation. */
  ebitdaLakh: number;
  assumptions: ReturnAssumptions;
}): ProjectReturns {
  const { assumptions } = opts;
  const netCapex = Math.max(0, opts.capexLakh - opts.subsidyLakh);
  const life = Math.max(1, Math.round(assumptions.lifeYears));
  const y1Scale = assumptions.utilisationLater > 0 ? assumptions.utilisationY1 / assumptions.utilisationLater : 1;
  const debt = netCapex * assumptions.debtShare;
  const equity = netCapex - debt;
  const tenure = Math.max(1, Math.round(assumptions.tenureYears));
  const principal = debt / tenure;

  const projectFlows = [-netCapex];
  const equityFlows = [-equity];
  let book = opts.capexLakh;
  let balance = debt;
  let minDscr: number | null = null;
  let cumulative = 0;
  let payback: number | null = null;

  for (let year = 1; year <= life; year++) {
    const ebitda = opts.ebitdaLakh * (year === 1 ? y1Scale : 1);
    const depreciation = Math.min(book, opts.capexLakh * assumptions.depreciationRate);
    book -= depreciation;
    const interest = year <= tenure ? balance * assumptions.interestRate : 0;
    const repay = year <= tenure ? Math.min(balance, principal) : 0;
    const projectTax = Math.max(0, ebitda - depreciation) * assumptions.taxRate;
    const equityTax = Math.max(0, ebitda - depreciation - interest) * assumptions.taxRate;
    const projectCf = ebitda - projectTax;
    const equityCf = ebitda - interest - repay - equityTax;
    projectFlows.push(projectCf);
    equityFlows.push(equityCf);
    if (repay + interest > 0) {
      const cover = (ebitda - equityTax) / (interest + repay);
      minDscr = minDscr == null ? cover : Math.min(minDscr, cover);
    }
    balance = Math.max(0, balance - repay);
    cumulative += projectCf;
    if (payback == null && cumulative >= netCapex && projectCf > 0) {
      payback = year - 1 + (netCapex - (cumulative - projectCf)) / projectCf;
    }
  }

  return {
    projectIrr: irr(projectFlows),
    equityIrr: equity > 0 ? irr(equityFlows) : null,
    dscr: minDscr,
    paybackYears: payback,
    ebitdaLakh: opts.ebitdaLakh,
    capexLakh: opts.capexLakh,
    netCapexLakh: netCapex,
  };
}
