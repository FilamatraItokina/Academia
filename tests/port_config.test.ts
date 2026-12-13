import { describe, expect, it } from 'vitest';
import {
  parsePortFromArgs,
  resolveStartupPort,
  validatePortNumber,
} from '../src/server/config/port.ts';

describe('Startup Port Selection Configuration', () => {
  it('validates explicit ports and auto aliases', () => {
    expect(validatePortNumber(3000)).toBe(3000);
    expect(validatePortNumber('8765')).toBe(8765);
    expect(validatePortNumber('0')).toBe(0);
    expect(validatePortNumber('auto')).toBe(0);
    expect(validatePortNumber('Automatique')).toBe(0);
    expect(validatePortNumber('')).toBe(0);

    expect(() => validatePortNumber('abc')).toThrow(/Port invalide/);
    expect(() => validatePortNumber('-1')).toThrow(/Port invalide/);
    expect(() => validatePortNumber('65536')).toThrow(/Port invalide/);
    expect(() => validatePortNumber('3000.5')).toThrow(/Port invalide/);
  });

  it('parses --port, -p, --ask-port, and PORT environment variable with CLI priority', () => {
    expect(parsePortFromArgs([], '')).toEqual({
      port: 3000,
      explicitCliPort: false,
      askPortFlag: false,
    });

    expect(parsePortFromArgs([], '4100')).toEqual({
      port: 4100,
      explicitCliPort: false,
      askPortFlag: false,
    });

    expect(parsePortFromArgs(['--port', '8080'], '4100')).toEqual({
      port: 8080,
      explicitCliPort: true,
      askPortFlag: false,
    });

    expect(parsePortFromArgs(['-p=9000', '--ask-port'], '4100')).toEqual({
      port: 9000,
      explicitCliPort: true,
      askPortFlag: true,
    });

    expect(parsePortFromArgs(['--port=auto'], '')).toEqual({
      port: 0,
      explicitCliPort: true,
      askPortFlag: false,
    });

    expect(() => parsePortFromArgs(['--port'], '')).toThrow(/nécessite un numéro de port/);
  });

  it('skips interactive prompt when non-TTY or explicit CLI port is set', async () => {
    let prompted = false;
    const portNonTty = await resolveStartupPort({
      argv: ['--ask-port'],
      envPort: '3000',
      isTTY: false,
      promptFn: async () => {
        prompted = true;
        return '8080';
      },
    });
    expect(portNonTty).toBe(3000);
    expect(prompted).toBe(false);

    const portExplicitCli = await resolveStartupPort({
      argv: ['--port', '4200', '--ask-port'],
      envPort: '3000',
      isTTY: true,
      promptFn: async () => {
        prompted = true;
        return '8080';
      },
    });
    expect(portExplicitCli).toBe(4200);
    expect(prompted).toBe(false);
  });

  it('prompts interactively on TTY when --ask-port or ASK_PORT=true and retries invalid answers', async () => {
    const answers = ['invalid', '70000', '5175'];
    let idx = 0;

    const chosen = await resolveStartupPort({
      argv: ['--ask-port'],
      envPort: '3000',
      isTTY: true,
      promptFn: async () => answers[idx++] ?? '',
    });
    expect(chosen).toBe(5175);
    expect(idx).toBe(3);

    const fallbackDefault = await resolveStartupPort({
      argv: [],
      envPort: '4321',
      askPortEnv: 'true',
      isTTY: true,
      promptFn: async () => '   ',
    });
    expect(fallbackDefault).toBe(4321);
  });
});
