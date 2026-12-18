export function computeNextDeviceSequence(
  latestLocalSeq,
  serverLastSeq,
  deviceCode,
  queuedOrderNumbers = []
) {
  let maxSeq = Math.max(Number(latestLocalSeq || 0), Number(serverLastSeq || 0));
  const prefix = `${deviceCode}-`;
  for (const num of queuedOrderNumbers) {
    if (typeof num !== 'string' || !num.startsWith(prefix)) continue;
    const parsed = parseInt(num.slice(prefix.length), 10);
    if (Number.isFinite(parsed) && parsed > maxSeq) {
      maxSeq = parsed;
    }
  }
  return maxSeq;
}
