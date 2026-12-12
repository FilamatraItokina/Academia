// Client API local & passerelle pywebview (jeton applicatif + session Bearer en mémoire).

let sessionToken = null;

export function getLaunchToken() {
  const meta = document.querySelector('meta[name="academia-launch"]');
  return meta ? meta.getAttribute('content') || '' : '';
}

export function getSessionToken() {
  return sessionToken;
}

export function setSessionToken(token) {
  sessionToken = token || null;
}

export function hasNativeBridge() {
  return Boolean(window.pywebview && window.pywebview.api);
}

export function buildMediaUrl(path) {
  const sep = path.includes('?') ? '&' : '?';
  const params = new URLSearchParams();
  const launch = getLaunchToken();
  if (launch) params.set('launch', launch);
  if (sessionToken) params.set('token', sessionToken);
  return `${path}${sep}${params.toString()}`;
}

export class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const launch = getLaunchToken();
  if (launch) headers.set('X-Academia-Launch', launch);
  if (sessionToken) headers.set('Authorization', `Bearer ${sessionToken}`);

  let body = options.body;
  if (body !== undefined && body !== null && typeof body === 'object' && !(body instanceof FormData)) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json; charset=utf-8');
    }
    body = JSON.stringify(body);
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body,
  });

  if (options.rawResponse) {
    if (!res.ok) {
      let msg = `Erreur HTTP ${res.status}`;
      try {
        const data = await res.json();
        if (data && data.error) msg = data.error;
      } catch {
        // ignore parse failure
      }
      throw new ApiError(msg, res.status);
    }
    return res;
  }

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }

  if (!res.ok) {
    const msg = (data && data.error) || `Erreur serveur (${res.status})`;
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent('academia:unauthorized'));
    }
    throw new ApiError(msg, res.status);
  }
  return data;
}

export async function triggerBrowserDownload(apiPath, fallbackFilename) {
  const res = await apiFetch(apiPath, { rawResponse: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function saveExport({ bridgeCall, httpPath, fallbackFilename }) {
  if (hasNativeBridge() && typeof bridgeCall === 'function') {
    const res = await bridgeCall(window.pywebview.api, sessionToken);
    return res;
  }
  await triggerBrowserDownload(httpPath, fallbackFilename);
  return { cancelled: false, browser: true };
}

export function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Impossible de lire le fichier sélectionné.'));
    reader.readAsDataURL(file);
  });
}

export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire le fichier texte.'));
    reader.readAsText(file, 'utf-8');
  });
}
