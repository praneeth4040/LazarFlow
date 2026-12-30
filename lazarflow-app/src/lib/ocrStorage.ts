// Legacy unscoped history has no verifiable owner. Never use it as a fallback.
export function ocrStorageKey(accountId?: string | null) {
  return accountId ? `@ocr_jobs_v2:${accountId}` : null;
}
