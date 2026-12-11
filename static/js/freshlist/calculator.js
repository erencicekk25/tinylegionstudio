import { calculateProfit, parseAmount } from './profit.js';

const form = document.querySelector('#calc');
const currency = document.querySelector('#currency');
const out = {
  net: document.querySelector('#out-net'),
  fees: document.querySelector('#out-fees'),
  costs: document.querySelector('#out-costs'),
  margin: document.querySelector('#out-margin'),
  roi: document.querySelector('#out-roi'),
};
const error = document.querySelector('#calc-error');
const locale = navigator.language || 'en';

const money = (value) =>
  new Intl.NumberFormat(locale, { style: 'currency', currency: currency.value }).format(value);
const percent = (value) =>
  value === null ? '–' : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(value);

function read(name) {
  return parseAmount(form.elements.namedItem(name).value);
}

function update() {
  const input = {
    salePrice: read('sale'),
    purchaseCost: read('purchase'),
    commissionPercent: read('commission'),
    fixedFee: read('fixed'),
    packagingCost: read('packaging'),
    bumpCost: read('bump'),
  };
  const invalid = Object.values(input).some((v) => Number.isNaN(v) || v < 0) || input.commissionPercent > 100;
  error.hidden = !invalid;
  if (invalid) return;

  const result = calculateProfit(input);
  out.net.textContent = money(result.netProfit);
  out.net.classList.toggle('is-loss', result.netProfit < 0);
  out.fees.textContent = money(result.fees);
  out.costs.textContent = money(result.totalCosts);
  out.margin.textContent = percent(result.margin);
  out.roi.textContent = percent(result.roi);
}

form.addEventListener('input', update);
currency.addEventListener('change', update);
update();
