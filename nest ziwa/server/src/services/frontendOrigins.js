function normalizeOrigin(value) {
  try {
    const url = new URL(value);
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function getFrontendOriginAllowlist(value = process.env.CLIENT_ORIGIN || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173')) {
  return String(value).split(',').map(origin => normalizeOrigin(origin.trim())).filter(Boolean);
}

export function isConfiguredFrontendOrigin(origin) {
  return typeof origin === 'string'
    && normalizeOrigin(origin) === origin
    && getFrontendOriginAllowlist().includes(origin);
}
