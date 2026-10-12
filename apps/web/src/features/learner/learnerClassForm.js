export function fixedClassFee(value) {
  if (value === '' || value === null || value === undefined) return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount > 0 && amount <= 100000000 ? amount : null;
}
export function classOperation(previous, payload, createId = () => crypto.randomUUID()) {
  const signature = JSON.stringify(payload);
  return previous?.signature === signature ? previous : { signature, id: createId() };
}
