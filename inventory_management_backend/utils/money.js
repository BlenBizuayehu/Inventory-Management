// Monetary amounts are rounded to 2 decimals, half away from zero, at each stored step.
const round2 = (value) => {
  const n = Number(value);
  return Math.sign(n) * Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100;
};

// A finite amount of zero or more with at most 2 decimals.
const isMoney = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && round2(n) === n;
};

module.exports = { round2, isMoney };
