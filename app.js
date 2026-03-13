'use strict';

// ─── UTILITIES ────────────────────────────────────────────────────────────────

const fmt = (n, decimals = 0) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: decimals }).format(n);

const fmtPct = (n, decimals = 2) => `${n.toFixed(decimals)}%`;

const el = id => document.getElementById(id);
const val = id => parseFloat(el(id).value) || 0;

function setVal(id, text, cls = '') {
  const e = el(id);
  if (!e) return;
  e.textContent = text;
  e.className = 'value ' + cls;
}

// Monthly payment for a standard amortizing loan
function monthlyPayment(principal, annualRate, termYears) {
  if (annualRate === 0) return principal / (termYears * 12);
  const r = annualRate / 100 / 12;
  const n = termYears * 12;
  return principal * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
}

// ─── TAB SWITCHING ────────────────────────────────────────────────────────────

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(s => s.classList.remove('active'));
    btn.classList.add('active');
    el('tab-' + btn.dataset.tab).classList.add('active');
  });
});

// ─── MORTGAGE CALCULATOR ─────────────────────────────────────────────────────

// Keep down % and down $ in sync
el('mort-price').addEventListener('input', syncMortDown);
el('mort-down-pct').addEventListener('input', () => {
  const price = val('mort-price');
  el('mort-down-amt').value = Math.round(price * val('mort-down-pct') / 100);
});
el('mort-down-amt').addEventListener('input', () => {
  const price = val('mort-price');
  el('mort-down-pct').value = price ? ((val('mort-down-amt') / price) * 100).toFixed(1) : 0;
});

function syncMortDown() {
  el('mort-down-amt').value = Math.round(val('mort-price') * val('mort-down-pct') / 100);
}

// Auto-set PMI to 0 when down >= 20%
el('mort-down-pct').addEventListener('input', () => {
  if (val('mort-down-pct') >= 20) el('mort-pmi').value = 0;
});

el('calc-mortgage').addEventListener('click', calcMortgage);

function calcMortgage() {
  const price = val('mort-price');
  const downAmt = val('mort-down-amt');
  const rate = val('mort-rate');
  const term = val('mort-term');
  const annualTax = val('mort-tax');
  const annualIns = val('mort-insurance');
  const pmi = val('mort-pmi');
  const hoa = val('mort-hoa');

  const loanAmt = price - downAmt;
  const pi = monthlyPayment(loanAmt, rate, term);
  const taxMo = annualTax / 12;
  const insMo = annualIns / 12;
  const totalMo = pi + taxMo + insMo + pmi + hoa;
  const totalPaid = pi * term * 12;
  const totalInterest = totalPaid - loanAmt;
  const totalCost = totalPaid + downAmt + annualTax * term + annualIns * term + pmi * term * 12 + hoa * term * 12;

  // Break-even vs renting estimate: ~2-3 years of transaction costs / (ownership cost - rent savings)
  // Simple heuristic: buyingCostPerYear / savings. We skip if we don't know rent.
  const breakevenYrs = Math.ceil((price * 0.06 + downAmt * 0.02) / (annualTax + annualIns + totalInterest / term) * 1.2);

  setVal('mort-pi', fmt(pi));
  setVal('mort-tax-mo', fmt(taxMo));
  setVal('mort-ins-mo', fmt(insMo));
  setVal('mort-pmi-mo', fmt(pmi));
  setVal('mort-hoa-mo', fmt(hoa));
  setVal('mort-total-mo', fmt(totalMo));
  setVal('mort-loan-amt', fmt(loanAmt));
  setVal('mort-total-int', fmt(totalInterest));
  setVal('mort-total-cost', fmt(totalCost));
  setVal('mort-breakeven', `~${breakevenYrs} yrs`);

  buildAmortTable(loanAmt, rate, term);
}

function buildAmortTable(principal, annualRate, termYears) {
  const r = annualRate / 100 / 12;
  const n = termYears * 12;
  const pmt = monthlyPayment(principal, annualRate, termYears);
  const tbody = el('amort-table').querySelector('tbody');
  tbody.innerHTML = '';
  let balance = principal;

  for (let yr = 1; yr <= termYears; yr++) {
    let yearPrincipal = 0, yearInterest = 0;
    for (let mo = 0; mo < 12; mo++) {
      const intPmt = balance * r;
      const prinPmt = pmt - intPmt;
      yearInterest += intPmt;
      yearPrincipal += prinPmt;
      balance -= prinPmt;
    }
    if (balance < 0) balance = 0;
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${yr}</td><td>${fmt(yearPrincipal)}</td><td>${fmt(yearInterest)}</td><td>${fmt(balance)}</td>`;
    tbody.appendChild(tr);
  }
}

// ─── RENTAL ANALYSIS ─────────────────────────────────────────────────────────

el('calc-rental').addEventListener('click', calcRental);

function calcRental() {
  const price = val('rent-price');
  const downPct = val('rent-down');
  const rate = val('rent-rate');
  const term = val('rent-term');
  const closing = val('rent-closing');
  const reno = val('rent-reno');
  const monthlyRent = val('rent-income');
  const vacancyPct = val('rent-vacancy');
  const otherIncome = val('rent-other-income');
  const taxMo = val('rent-tax');
  const insMo = val('rent-insurance');
  const mgmtPct = val('rent-mgmt');
  const maintMo = val('rent-maint');
  const hoaMo = val('rent-hoa');
  const otherExp = val('rent-other-exp');

  const downAmt = price * downPct / 100;
  const loanAmt = price - downAmt;
  const mortgage = monthlyPayment(loanAmt, rate, term);

  const grossAnnual = monthlyRent * 12;
  const vacancyLoss = grossAnnual * vacancyPct / 100;
  const egi = grossAnnual - vacancyLoss + otherIncome * 12;

  const mgmtMo = monthlyRent * mgmtPct / 100;
  const totalExpMo = taxMo + insMo + mgmtMo + maintMo + hoaMo + otherExp;
  const totalExpAnn = totalExpMo * 12 + vacancyLoss;

  const noi = egi - totalExpAnn;
  const cashflow = egi / 12 - totalExpMo - mortgage;
  const cashflowAnn = cashflow * 12;

  const capRate = (noi / price) * 100;
  const totalInvested = downAmt + closing + reno;
  const coc = (cashflowAnn / totalInvested) * 100;
  const grm = price / grossAnnual;
  const onePct = (monthlyRent / price) * 100;

  setVal('r-gross', fmt(grossAnnual));
  setVal('r-egi', fmt(egi));
  setVal('r-exp', fmt(totalExpAnn));
  setVal('r-noi', fmt(noi));
  setVal('r-mortgage', fmt(mortgage));

  const cfCls = cashflow > 0 ? 'positive' : cashflow < 0 ? 'negative' : 'neutral';
  setVal('r-cashflow', fmt(cashflow), cfCls);
  setVal('r-cashflow-yr', fmt(cashflowAnn), cfCls);
  setVal('r-cap', fmtPct(capRate));
  setVal('r-coc', fmtPct(coc));
  setVal('r-grm', grm.toFixed(2) + 'x');
  setVal('r-invested', fmt(totalInvested));

  const onePctCls = onePct >= 1 ? 'positive' : onePct >= 0.8 ? 'neutral' : 'negative';
  setVal('r-one-pct', fmtPct(onePct, 2) + (onePct >= 1 ? ' ✓' : ' ✗'), onePctCls);

  // Verdict
  const verdict = el('rental-verdict');
  if (cashflow >= 200 && coc >= 8 && capRate >= 5) {
    verdict.textContent = '✓ Strong deal — positive cash flow, solid CoC return, and a healthy cap rate.';
    verdict.className = 'verdict good';
  } else if (cashflow >= 0 && coc >= 4) {
    verdict.textContent = '~ Decent deal — marginally positive cash flow. Monitor expenses closely.';
    verdict.className = 'verdict ok';
  } else {
    verdict.textContent = '✗ Weak deal — negative or very low cash flow. Consider renegotiating price or terms.';
    verdict.className = 'verdict bad';
  }
}

// ─── APPRECIATION PROJECTION ─────────────────────────────────────────────────

el('calc-appreciation').addEventListener('click', calcAppreciation);

function calcAppreciation() {
  const initValue = val('app-value');
  const appRate = val('app-rate') / 100;
  const years = Math.floor(val('app-years'));
  let balance = val('app-balance');
  const paydown = val('app-paydown');
  const inflation = val('app-inflation') / 100;

  const tbody = el('app-table').querySelector('tbody');
  tbody.innerHTML = '';

  let value = initValue;
  for (let yr = 1; yr <= years; yr++) {
    value *= (1 + appRate);
    balance = Math.max(0, balance - paydown);
    const equity = value - balance;
    const realValue = value / Math.pow(1 + inflation, yr);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${yr}</td><td>${fmt(value)}</td><td>${fmt(equity)}</td><td>${fmt(realValue)}</td>`;
    tbody.appendChild(tr);
  }

  const finalValue = initValue * Math.pow(1 + appRate, years);
  const finalBalance = Math.max(0, val('app-balance') - paydown * years);
  const finalEquity = finalValue - finalBalance;
  const realFinalValue = finalValue / Math.pow(1 + inflation, years);

  setVal('app-final-value', fmt(finalValue));
  setVal('app-total-gain', fmt(finalValue - initValue));
  setVal('app-equity', fmt(finalEquity));
  setVal('app-real-value', fmt(realFinalValue));
}

// ─── COMPARE PROPERTIES ───────────────────────────────────────────────────────

const PROPS = ['A', 'B', 'C'];

function buildCompareInputs() {
  const container = el('compare-inputs');
  PROPS.forEach(p => {
    const div = document.createElement('div');
    div.className = 'compare-prop-card';
    div.innerHTML = `
      <h3>Property ${p}</h3>
      <label>Price ($)<input type="number" id="cp-price-${p}" value="${p === 'A' ? 350000 : p === 'B' ? 420000 : 275000}" min="0" step="1000" /></label>
      <label>Down Payment (%)<input type="number" id="cp-down-${p}" value="20" min="0" max="100" step="0.5" /></label>
      <label>Interest Rate (%)<input type="number" id="cp-rate-${p}" value="7.0" min="0" step="0.05" /></label>
      <label>Loan Term (yr)<select id="cp-term-${p}"><option value="30" selected>30</option><option value="15">15</option></select></label>
      <label>Monthly Rent ($)<input type="number" id="cp-rent-${p}" value="${p === 'A' ? 2200 : p === 'B' ? 2700 : 1850}" min="0" step="50" /></label>
      <label>Monthly Expenses ($)<input type="number" id="cp-exp-${p}" value="${p === 'A' ? 600 : p === 'B' ? 720 : 500}" min="0" step="50" /></label>
      <label>Annual Appreciation (%)<input type="number" id="cp-app-${p}" value="3.5" min="0" step="0.1" /></label>
    `;
    container.appendChild(div);
  });
}
buildCompareInputs();

el('calc-compare').addEventListener('click', calcCompare);

function calcCompare() {
  const metrics = PROPS.map(p => {
    const price = parseFloat(document.getElementById(`cp-price-${p}`).value) || 0;
    const downPct = parseFloat(document.getElementById(`cp-down-${p}`).value) || 0;
    const rate = parseFloat(document.getElementById(`cp-rate-${p}`).value) || 0;
    const term = parseFloat(document.getElementById(`cp-term-${p}`).value) || 30;
    const rent = parseFloat(document.getElementById(`cp-rent-${p}`).value) || 0;
    const expenses = parseFloat(document.getElementById(`cp-exp-${p}`).value) || 0;
    const appRate = parseFloat(document.getElementById(`cp-app-${p}`).value) || 0;

    const downAmt = price * downPct / 100;
    const loan = price - downAmt;
    const mortgage = monthlyPayment(loan, rate, term);
    const cashflow = rent - expenses - mortgage;
    const noi = (rent - expenses) * 12;
    const capRate = (noi / price) * 100;
    const coc = ((cashflow * 12) / downAmt) * 100;
    const valueIn10 = price * Math.pow(1 + appRate / 100, 10);
    const grm = price / (rent * 12);

    return { name: `Property ${p}`, price, downAmt, mortgage, cashflow, capRate, coc, grm, valueIn10 };
  });

  const rows = [
    { label: 'Purchase Price', key: 'price', fmt: v => fmt(v), higherBetter: false },
    { label: 'Down Payment', key: 'downAmt', fmt: v => fmt(v), higherBetter: false },
    { label: 'Monthly Mortgage', key: 'mortgage', fmt: v => fmt(v), higherBetter: false },
    { label: 'Monthly Cash Flow', key: 'cashflow', fmt: v => fmt(v), higherBetter: true },
    { label: 'Cap Rate', key: 'capRate', fmt: v => fmtPct(v), higherBetter: true },
    { label: 'Cash-on-Cash Return', key: 'coc', fmt: v => fmtPct(v), higherBetter: true },
    { label: 'Gross Rent Multiplier', key: 'grm', fmt: v => v.toFixed(2) + 'x', higherBetter: false },
    { label: 'Est. Value in 10 Yrs', key: 'valueIn10', fmt: v => fmt(v), higherBetter: true },
  ];

  let html = '<div class="compare-table-wrap"><table><thead><tr><th>Metric</th>';
  metrics.forEach(m => { html += `<th>${m.name}</th>`; });
  html += '</tr></thead><tbody>';

  rows.forEach(row => {
    const vals = metrics.map(m => m[row.key]);
    const best = row.higherBetter ? Math.max(...vals) : Math.min(...vals);
    const worst = row.higherBetter ? Math.min(...vals) : Math.max(...vals);
    html += `<tr><td>${row.label}</td>`;
    vals.forEach(v => {
      const cls = v === best ? 'best-val' : v === worst ? 'worst-val' : '';
      html += `<td class="${cls}">${row.fmt(v)}</td>`;
    });
    html += '</tr>';
  });

  html += '</tbody></table></div>';

  // Winner summary
  const scores = metrics.map(() => 0);
  rows.forEach(row => {
    const vals = metrics.map(m => m[row.key]);
    const best = row.higherBetter ? Math.max(...vals) : Math.min(...vals);
    vals.forEach((v, i) => { if (v === best) scores[i]++; });
  });
  const maxScore = Math.max(...scores);
  const winners = metrics.filter((_, i) => scores[i] === maxScore).map(m => m.name);
  html += `<div class="verdict good" style="display:block;margin-top:1rem">
    Best overall: <strong>${winners.join(' & ')}</strong> (wins ${maxScore}/${rows.length} categories)
  </div>`;

  el('compare-results').innerHTML = html;
}

// ─── AUTO-RUN ON LOAD ─────────────────────────────────────────────────────────
calcMortgage();
calcRental();
calcAppreciation();
