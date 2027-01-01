interface Device {
  hardwareConcurrency?: number;
  deviceMemory?: number;
  connection?: { saveData?: boolean };
}

export function effectsTier({ hardwareConcurrency, deviceMemory, connection }: Device) {
  const capacity = Math.min(hardwareConcurrency ?? 4, deviceMemory ?? Infinity);
  if (connection?.saveData || capacity <= 2) return 'paper';
  return capacity <= 4 ? 'light' : 'full';
}
