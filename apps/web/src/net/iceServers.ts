/**
 * Parse `VITE_ICE_URLS` entries into RTCIceServer objects.
 *
 * Older Chromium (e.g. Android System WebView 113) rejects TURN URLs with
 * embedded credentials (`turn:user:pass@host:port`) in `iceServers`, throwing
 * `InvalidAccessError: Both username and credential are required`. Split the
 * credentials into explicit `username`/`credential` fields so every WebView
 * accepts the configured TURN server.
 */
export function parseIceServers(raw: string): RTCIceServer[] {
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map(parseIceServer);
}

function parseIceServer(url: string): RTCIceServer {
  const match = /^(turns?):([^@]+)@(.+)$/i.exec(url);
  if (!match) return { urls: url };

  const [, scheme, auth, rest] = match;
  if (!scheme || !auth || !rest) return { urls: url };
  const sep = auth.indexOf(":");
  if (sep === -1) return { urls: url };

  return {
    urls: `${scheme}:${rest}`,
    username: decode(auth.slice(0, sep)),
    credential: decode(auth.slice(sep + 1)),
  };
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
