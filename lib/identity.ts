export function normalizeIdentityText(value: string): string {
  const once = value.normalize("NFC").trim();
  if (once.normalize("NFC") !== once) {
    throw new Error("Identity text is not in canonical Unicode form.");
  }
  return once;
}

export function normalizeIdentityEmail(value: string): string {
  return normalizeIdentityText(value).toLowerCase();
}
