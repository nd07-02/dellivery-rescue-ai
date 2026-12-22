const EXACT_OPT_OUT_TOKENS = new Set([
  "stop",
  "stop.",
  "stop!",
  "unsubscribe",
  "unsubscribe.",
]);

/**
 * Deterministic pre-LLM check ONLY for explicit literal opt-out commands.
 * Natural-language opt-out requests (e.g. "stop bhejna band karo") are understood by the LLM.
 */
export function isExplicitOptOutCommand(message: string): boolean {
  const normalized = message.trim().toLowerCase();
  return EXACT_OPT_OUT_TOKENS.has(normalized);
}

/**
 * Validates Indian 6-digit pincode syntax strictly on an already LLM-extracted pincode value.
 * This is structural data validation, not natural-language extraction.
 */
export function isValidPincodeFormat(pincode: string | null | undefined): boolean {
  if (!pincode) return false;
  const trimmed = pincode.trim();
  if (trimmed.length !== 6) return false;
  if (trimmed[0] === "0") return false;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code < 48 || code > 57) return false;
  }
  return true;
}
