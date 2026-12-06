export const CUSTOM_BACKEND_URL_KEY = 'chesslens_custom_backend_url_v1';

export interface BackendUrlValidation {
  valid: boolean;
  normalizedUrl: string;
  error?: string;
}

/**
 * Validates an optional user-supplied ChessLens backend URL (for GitHub Pages
 * users connecting to their own Render/Railway/local Node server).
 * Strictly permits only http: or https: schemes.
 */
export function validateBackendServerUrl(raw: string): BackendUrlValidation {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, normalizedUrl: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Enter a valid server URL starting with https:// or http:// (for example https://my-chesslens.onrender.com).',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Only http:// and https:// backend server URLs are allowed.',
    };
  }

  if (!parsed.hostname) {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Server URL must include a hostname.',
    };
  }

  // Strip trailing slashes and query/hash fragments
  const cleanOriginPath = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  return { valid: true, normalizedUrl: cleanOriginPath };
}

export function getSavedBackendUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(CUSTOM_BACKEND_URL_KEY) ?? '';
    const check = validateBackendServerUrl(saved);
    return check.valid ? check.normalizedUrl : '';
  } catch {
    return '';
  }
}

export function saveBackendUrl(raw: string): BackendUrlValidation {
  const check = validateBackendServerUrl(raw);
  if (!check.valid) return check;
  if (typeof window !== 'undefined') {
    try {
      if (check.normalizedUrl) {
        window.localStorage.setItem(CUSTOM_BACKEND_URL_KEY, check.normalizedUrl);
      } else {
        window.localStorage.removeItem(CUSTOM_BACKEND_URL_KEY);
      }
    } catch {
      // Ignore storage quota restrictions
    }
  }
  return check;
}

/**
 * Resolves an API path (e.g. "/api/ar-room") against either the user's custom
 * self-hosted backend URL or the current origin.
 */
export function resolveApiUrl(apiPath: string, customBackendUrl?: string): string {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const base = (customBackendUrl ?? getSavedBackendUrl()).replace(/\/+$/, '');
  if (base) return `${base}${cleanPath}`;
  return cleanPath;
}

/**
 * Resolves the WebSocket relay URL ("/ws/ar") against either the user's custom
 * backend URL or the current browser origin.
 */
export function resolveWsUrl(wsPath = '/ws/ar', customBackendUrl?: string): string {
  const cleanPath = wsPath.startsWith('/') ? wsPath : `/${wsPath}`;
  const base = (customBackendUrl ?? getSavedBackendUrl()).replace(/\/+$/, '');
  if (base) {
    const wsBase = base.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    return `${wsBase}${cleanPath}`;
  }
  if (typeof window === 'undefined') return `ws://localhost:3000${cleanPath}`;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${cleanPath}`;
}

/**
 * Builds a shareable Phone AR URL that works on GitHub Pages subpaths
 * (e.g. https://user.github.io/chesslens/?mode=phone&room=ABC123) as well as root hosts.
 */
export function buildPhoneJoinUrl(
  currentHref: string,
  roomCode: string,
  customBackendUrl?: string
): string {
  try {
    const url = new URL(currentHref);
    url.searchParams.set('mode', 'phone');
    if (roomCode) {
      url.searchParams.set('room', roomCode.trim().toUpperCase());
    } else {
      url.searchParams.delete('room');
    }
    const cleanBackend = (customBackendUrl ?? '').trim();
    if (cleanBackend) {
      url.searchParams.set('backend', cleanBackend);
    } else {
      url.searchParams.delete('backend');
    }
    url.hash = '';
    return url.toString();
  } catch {
    return `?mode=phone&room=${encodeURIComponent(roomCode)}`;
  }
}

export function isStaticGitHubPagesHost(hostname: string): boolean {
  return /\.github\.io$/i.test(hostname.trim());
}

export function isStaticHostingEnvironment(): boolean {
  const staticBuildFlag =
    typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_STATIC_HOST === '1';
  if (staticBuildFlag) return true;
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  if (window.location.protocol === 'file:') return true;
  if (
    host.endsWith('.github.io') ||
    host.endsWith('.netlify.app') ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.vercel.app')
  ) {
    return true;
  }
  return false;
}

/**
 * Returns false on static hosts (GitHub Pages, Netlify, Cloudflare Pages) unless
 * the user explicitly linked a self-hosted Node backend URL.
 */
export function isBackendLikelyAvailable(customBackendUrl?: string): boolean {
  const custom = (customBackendUrl ?? getSavedBackendUrl()).trim();
  if (custom) return true;
  return !isStaticHostingEnvironment();
}
