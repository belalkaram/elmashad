/**
 * Integer piaster money helpers so all financial math and comparisons are exact.
 */
function toPiasters(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

function fromPiasters(piasters) {
  return Math.round(Number(piasters || 0)) / 100;
}

function addMoney(a, b) {
  return fromPiasters(toPiasters(a) + toPiasters(b));
}

function subMoney(a, b) {
  return fromPiasters(toPiasters(a) - toPiasters(b));
}

function mulMoney(unitAmount, quantity) {
  const qty = Number(quantity);
  if (!Number.isFinite(qty)) return 0;
  return fromPiasters(Math.round(toPiasters(unitAmount) * qty));
}

function roundMoney(amount) {
  return fromPiasters(toPiasters(amount));
}

function roundCost4(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10000) / 10000;
}

module.exports = {
  toPiasters,
  fromPiasters,
  addMoney,
  subMoney,
  mulMoney,
  roundMoney,
  roundCost4,
};
