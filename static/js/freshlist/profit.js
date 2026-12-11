// Same formula as the extension (src/features/profit/calculateProfit.ts),
// kept dependency-free for the static site. tests/docsCalculator.test.ts
// checks that both give identical results.

/** @param {number} amount */
function toCents(amount) {
  return Math.round((amount + Math.sign(amount) * Number.EPSILON) * 100);
}

/**
 * @param {{ salePrice: number, purchaseCost: number, commissionPercent: number,
 *           fixedFee: number, packagingCost: number, bumpCost: number }} input
 */
export function calculateProfit(input) {
  const sale = toCents(input.salePrice);
  const purchase = toCents(input.purchaseCost);
  const commission = Math.round((sale * input.commissionPercent) / 100);
  const fixedFee = toCents(input.fixedFee);
  const packaging = toCents(input.packagingCost);
  const bump = toCents(input.bumpCost);
  const totalCosts = purchase + commission + fixedFee + packaging + bump;
  const netProfit = sale - totalCosts;
  return {
    fees: (commission + fixedFee) / 100,
    totalCosts: totalCosts / 100,
    netProfit: netProfit / 100,
    margin: sale === 0 ? null : netProfit / sale,
    roi: purchase === 0 ? null : netProfit / purchase,
  };
}

/** Accepts "12,50", "12.50", "1 234,5". Returns 0 for empty input, NaN for junk. */
export function parseAmount(text) {
  const compact = String(text).trim().replace(/[\s\u00a0\u202f']/g, '');
  if (!compact) return 0;
  const decimal = compact.lastIndexOf(',') > compact.lastIndexOf('.') ? ',' : '.';
  const normalized = compact.split(decimal === ',' ? '.' : ',').join('').replace(decimal, '.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(normalized) ? Number(normalized) : Number.NaN;
}
