/** Most bag space one item can take; keeps a typo from reserving a whole shipment. */
export const MAX_PACK_UNITS = 30;

const HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isPackUnit(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_PACK_UNITS;
}

/** Keeps only valid product handles with a whole number of bag-space units; anything else means "estimate from weight". */
export function parsePackUnits(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([handle, units]) => HANDLE.test(handle) && isPackUnit(units)));
}
