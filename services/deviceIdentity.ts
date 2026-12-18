import { api } from './api';
import { computeNextDeviceSequence } from './deviceSequence.mjs';
export { computeNextDeviceSequence };

const STORAGE_KEY = 'elmashad_pos_device';

export interface StoredDeviceIdentity {
  deviceKey: string;
  deviceCode: string | null;
  lastSequence: number;
}

function readIdentity(): StoredDeviceIdentity {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.deviceKey === 'string') {
        return {
          deviceKey: parsed.deviceKey,
          deviceCode: typeof parsed.deviceCode === 'string' ? parsed.deviceCode : null,
          lastSequence: Number.isFinite(parsed.lastSequence) ? parsed.lastSequence : 0,
        };
      }
    }
  } catch {
    // Ignore storage parse error
  }
  const fresh: StoredDeviceIdentity = {
    deviceKey: crypto.randomUUID(),
    deviceCode: null,
    lastSequence: 0,
  };
  saveIdentity(fresh);
  return fresh;
}

function saveIdentity(identity: StoredDeviceIdentity): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
  } catch {
    // Ignore storage write error
  }
}

export function getDeviceIdentity(): StoredDeviceIdentity {
  return readIdentity();
}

export function getDeviceCode(): string | null {
  return readIdentity().deviceCode;
}

export async function registerDeviceWithServer(
  label = 'POS',
  queuedOrderNumbers: string[] = []
): Promise<StoredDeviceIdentity> {
  const initial = readIdentity();
  const res = await api.devices.register(initial.deviceKey, label);
  // Re-read localStorage AFTER await in case another tab or checkout incremented lastSequence while in-flight (D1-R1-6)
  const latest = readIdentity();
  const updated: StoredDeviceIdentity = {
    deviceKey: res.deviceKey,
    deviceCode: res.code,
    lastSequence: computeNextDeviceSequence(
      latest.lastSequence,
      Number(res.lastSequence || 0),
      res.code,
      queuedOrderNumbers
    ),
  };
  saveIdentity(updated);
  return updated;
}

export function formatOrderNumber(deviceCode: string, sequence: number): string {
  return `${deviceCode}-${String(sequence).padStart(6, '0')}`;
}

export function getNextOrderNumberPreview(): string | null {
  const current = readIdentity();
  if (!current.deviceCode) return null;
  return formatOrderNumber(current.deviceCode, current.lastSequence + 1);
}

/**
 * Allocates a globally unique UUID and a per-device monotonic order number.
 * Refuses to allocate when the device has never registered with the server.
 */
export function allocateOrderIdentity(): { id: string; orderNumber: string } {
  const current = readIdentity();
  if (!current.deviceCode) {
    throw new Error('DEVICE_NOT_REGISTERED');
  }
  const nextSeq = current.lastSequence + 1;
  saveIdentity({
    ...current,
    lastSequence: nextSeq,
  });
  return {
    id: crypto.randomUUID(),
    orderNumber: formatOrderNumber(current.deviceCode, nextSeq),
  };
}

export function getOrderDisplayNumber(order?: { id?: string; orderNumber?: string } | null): string {
  if (!order) return '';
  return order.orderNumber || order.id || '';
}
