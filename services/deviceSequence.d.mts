export function computeNextDeviceSequence(
  latestLocalSeq: number,
  serverLastSeq: number,
  deviceCode: string,
  queuedOrderNumbers?: string[]
): number;
