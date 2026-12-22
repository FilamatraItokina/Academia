import { describe, expect, it } from 'vitest';

describe('Electron IPC & LAN URL Security Utilities', () => {
  it('validates startup sender URL strictly without prefix bypass', async () => {
    const { isTrustedStartupSenderUrl } = await import('../electron/security-utils.mjs');
    const expected = 'file:///opt/academia/electron/startup.html';

    expect(isTrustedStartupSenderUrl(expected, expected)).toBe(true);
    expect(isTrustedStartupSenderUrl(`${expected}?step=1#lan`, expected)).toBe(true);
    expect(isTrustedStartupSenderUrl(`${expected}.evil.html`, expected)).toBe(false);
    expect(isTrustedStartupSenderUrl('https://evil.example/startup.html', expected)).toBe(false);
    expect(isTrustedStartupSenderUrl('file:///tmp/startup.html', expected)).toBe(false);
    expect(isTrustedStartupSenderUrl('', expected)).toBe(false);
  });

  it('enforces HTTPS for non-private hosts, defaults bare hosts to HTTPS, and blocks metadata hosts', async () => {
    const { normalizeRemoteServerUrl } = await import('../electron/security-utils.mjs');

    expect(normalizeRemoteServerUrl('192.168.1.25:3000')).toBe('https://192.168.1.25:3000');
    expect(normalizeRemoteServerUrl('http://192.168.1.25:3000')).toBe('http://192.168.1.25:3000');
    expect(normalizeRemoteServerUrl('http://10.0.0.5:3000')).toBe('http://10.0.0.5:3000');
    expect(normalizeRemoteServerUrl('http://127.0.0.1:3000')).toBe('http://127.0.0.1:3000');
    expect(normalizeRemoteServerUrl('https://school.example.org')).toBe('https://school.example.org');

    // Public plaintext HTTP blocked
    expect(() => normalizeRemoteServerUrl('http://school.example.org')).toThrow(/interdit/);
    // Metadata / link-local blocked
    expect(() => normalizeRemoteServerUrl('http://169.254.169.254')).toThrow(/non autorisée|autorisée/);
    expect(() => normalizeRemoteServerUrl('https://metadata.google.internal')).toThrow();
    // Embedded credentials blocked
    expect(() => normalizeRemoteServerUrl('https://user:pass@192.168.1.10:3000')).toThrow(/identifiants/);
    // Non-HTTP schemes blocked
    expect(() => normalizeRemoteServerUrl('file:///etc/passwd')).toThrow();
    expect(() => normalizeRemoteServerUrl('javascript:alert(1)')).toThrow();
  });

  it('strictly validates IPC config patches, ports, scope keys, tokens, icons, and save filenames', async () => {
    const {
      validateConfigPatch,
      validatePort,
      sanitizeScopeKey,
      validateSecureTokenInput,
      isSafeBrandingIconDataUrl,
      sanitizeSaveFileName,
    } = await import('../electron/security-utils.mjs');

    expect(validatePort(0)).toBe(0);
    expect(validatePort(3000)).toBe(3000);
    expect(() => validatePort(80)).toThrow();
    expect(() => validatePort(70000)).toThrow();
    expect(() => validatePort(NaN)).toThrow();

    expect(
      validateConfigPatch({
        mode: 'local',
        port: 3000,
        __proto__: { polluted: true },
        extraEvilKey: 'drop-me',
      })
    ).toEqual({ mode: 'local', port: 3000 });
    expect(() => validateConfigPatch(['not-an-object'])).toThrow();
    expect(() => validateConfigPatch(null)).toThrow();

    expect(sanitizeScopeKey('dashboard:2026')).toBe('dashboard:2026');
    expect(() => sanitizeScopeKey('')).toThrow();
    expect(() => sanitizeScopeKey('x'.repeat(121))).toThrow();
    expect(() => sanitizeScopeKey({ toString: () => 'bad' })).toThrow();

    expect(validateSecureTokenInput('local.abc.def')).toBe('local.abc.def');
    expect(validateSecureTokenInput('')).toBeNull();
    expect(validateSecureTokenInput(null)).toBeNull();
    expect(() => validateSecureTokenInput({ bad: true })).toThrow();
    expect(() => validateSecureTokenInput('t'.repeat(9000))).toThrow();

    expect(isSafeBrandingIconDataUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isSafeBrandingIconDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isSafeBrandingIconDataUrl('https://evil.example/icon.png')).toBe(false);
    expect(isSafeBrandingIconDataUrl(`data:image/png;base64,${'A'.repeat(360_000)}`)).toBe(false);

    expect(sanitizeSaveFileName('../../export/bulletin.pdf')).toBe('bulletin.pdf');
    expect(sanitizeSaveFileName('academia-backup-2026.db.enc')).toBe('academia-backup-2026.db.enc');
    expect(() => sanitizeSaveFileName('payload.exe')).toThrow(/Extension/);
    expect(() => sanitizeSaveFileName('script.sh')).toThrow(/Extension/);
    expect(() => sanitizeSaveFileName('installer.bat')).toThrow(/Extension/);
  });
});
