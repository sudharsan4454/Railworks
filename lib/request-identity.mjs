// Only call on server requests behind the Sites authenticated-header boundary.
export function identityFromHeaders(headers) {
  const email = headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  if (!email) return null;
  // Sites can supply a verified email without a separate user ID.
  // Authorization remains in access.ts, using the owner's email/member allowlist.
  const userId = headers.get('oai-authenticated-user-id')?.trim() || `email:${email}`;
  let fullName = null;
  const encoded = headers.get('oai-authenticated-user-full-name');
  if (encoded && headers.get('oai-authenticated-user-full-name-encoding') === 'percent-encoded-utf-8') {
    try { fullName = decodeURIComponent(encoded); } catch { /* Use email for display. */ }
  }
  return {userId, email, fullName, displayName: fullName ?? email};
}
