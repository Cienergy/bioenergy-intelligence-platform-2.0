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
  debtorDays: number;
  creditorDays: number;
  inventoryDays: number;
};

export const DEFAULT_ASSUMPTIONS: ReturnAssumptions = {
  lifeYears: 15,
  constructionMonths: 12,
  utilisationY1: 0.55,
  utilisationLater: 0.55,
  debtShare: 0.75,
  interestRate: 0.09,
  tenureYears: 10,
  taxRate: 0.25,
  depreciationRate: 0.15,
  debtorDays: 15,
  creditorDays: 30,
  inventoryDays: 45,
};

export type ProjectReturns = {
  projectIrr: number | null;
  equityIrr: number | null;
  dscr: number | null;
  paybackYears: number | null;
  ebitdaLakh: number;
  capexLakh: number;
  netCapexLakh: number;
  workingCapitalLakh: number;
};

/** One operating year, in INR lakh. */
export type OperatingYear = { revenue: number; feedstock: number; ebitda: number };

type Flow = { t: number; v: number };

function npv(flows: Flow[], rate: number) {
  return flows.reduce((sum, f) => sum + f.v / (1 + rate) ** f.t, 0);
}

/** Annual IRR of dated cash flows, found by bisection. */
function irr(flows: Flow[]) {
  let low = -0.95;
  let high = 10;
  if (!(npv(flows, low) > 0) || npv(flows, high) > 0) return null;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (npv(flows, mid) > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function workingCapital(year: OperatingYear, a: ReturnAssumptions) {
  return Math.max(0, (year.revenue * a.debtorDays + year.feedstock * (a.inventoryDays - a.creditorDays)) / 365);
}

export function projectReturns(opts: {
  capexLakh: number;
  subsidyLakh: number;
  y1: OperatingYear;
  later: OperatingYear;
  assumptions: ReturnAssumptions;
}): ProjectReturns {
  const { assumptions: a } = opts;
  const netCapex = Math.max(0, opts.capexLakh - opts.subsidyLakh);
  const life = Math.min(50, Math.max(1, Math.round(a.lifeYears)));
  const debt = netCapex * a.debtShare;
  const equity = netCapex - debt;
  const tenure = Math.min(life, Math.max(1, Math.round(a.tenureYears)));
  const principal = debt / tenure;

  // Capex is drawn evenly through construction; each operating year's cash lands at year end.
  const months = Math.min(60, Math.max(0, Math.round(a.constructionMonths)));
  const start = months / 12;
  const draws = Math.max(1, months);
  const projectFlows: Flow[] = [];
  const equityFlows: Flow[] = [];
  for (let m = 0; m < draws; m++) {
    projectFlows.push({ t: m / 12, v: -netCapex / draws });
    equityFlows.push({ t: m / 12, v: -equity / draws });
  }
  const wc1 = workingCapital(opts.y1, a);
  const wcLater = workingCapital(opts.later, a);
  projectFlows.push({ t: start, v: -wc1 });
  equityFlows.push({ t: start, v: -wc1 });

  let book = netCapex;
  let balance = debt;
  let minDscr: number | null = null;
  let cumulative = 0;
  let payback: number | null = null;

  for (let year = 1; year <= life; year++) {
    const { ebitda } = year === 1 ? opts.y1 : opts.later;
    const depreciation = Math.min(book, netCapex * a.depreciationRate);
    book -= depreciation;
    const interest = year <= tenure ? balance * a.interestRate : 0;
    const repay = year <= tenure ? Math.min(balance, principal) : 0;
    const projectTax = Math.max(0, ebitda - depreciation) * a.taxRate;
    const equityTax = Math.max(0, ebitda - depreciation - interest) * a.taxRate;
    const projectCf = ebitda - projectTax;
    const equityCf = ebitda - interest - repay - equityTax;
    const held = year === 1 ? wc1 : wcLater;
    const wcMove = year === life ? held : year === 1 ? wc1 - wcLater : 0;
    projectFlows.push({ t: start + year, v: projectCf + wcMove });
    equityFlows.push({ t: start + year, v: equityCf + wcMove });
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
    projectIrr: netCapex > 0 ? irr(projectFlows) : null,
    equityIrr: equity > 0 ? irr(equityFlows) : null,
    dscr: minDscr,
    paybackYears: payback,
    ebitdaLakh: opts.later.ebitda,
    capexLakh: opts.capexLakh,
    netCapexLakh: netCapex,
    workingCapitalLakh: wc1,
  };
}
