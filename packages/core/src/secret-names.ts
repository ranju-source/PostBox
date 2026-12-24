/** Header values that are hidden everywhere outside an explicit reveal. */
const ALWAYS_HIDDEN_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie', 'set-cookie']);

const SENSITIVE_HEADER = /(^|[-_])(token|secret|password|passwd|auth|apikey|key|session|sid)([-_]|$)/i;

const SENSITIVE_FIELD =
  /^(api[-_]?key|key|(access|refresh|id|auth|session|csrf)?[-_]?token|auth|password|passwd|pwd|passphrase|(client[-_]?)?secret|sig|signature|x-amz-(signature|security-token|credential)|private[-_]?key)$/i;

export function isAlwaysHiddenHeader(name: string): boolean {
  return ALWAYS_HIDDEN_HEADERS.has(name.trim().toLowerCase());
}

export function isSensitiveHeader(name: string): boolean {
  return isAlwaysHiddenHeader(name) || SENSITIVE_HEADER.test(name.trim());
}

const ONLY_VARIABLES = /^\s*(?:(?:Bearer|Basic|Digest|Token|ApiKey|Key)\s+)?(?:\{\{[^{}\r\n]+\}\}\s*)+$/i;

/** `Bearer {{token}}` names a secret without containing one, so it can be shown and saved as it is. */
export function holdsOnlyVariables(value: unknown): boolean {
  return typeof value === 'string' && ONLY_VARIABLES.test(value);
}

/** Query parameters, form fields and path variables. */
export function isSensitiveField(name: string): boolean {
  return SENSITIVE_FIELD.test(name.trim());
}
