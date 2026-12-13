import { stdin as input, stdout as output } from 'node:process';
import readline from 'node:readline/promises';

export interface StartupPortOptions {
  argv?: string[];
  envPort?: string;
  askPortEnv?: string;
  isTTY?: boolean;
  promptFn?: (question: string) => Promise<string>;
}

export function validatePortNumber(raw: string | number): number {
  const text = String(raw).trim().toLowerCase();
  if (text === '' || text === 'auto' || text === 'automatique') {
    return 0;
  }
  const parsed = Number(text);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    throw new Error(
      `Port invalide (« ${raw} »). Utilisez un entier compris entre 0 et 65535.`
    );
  }
  return parsed;
}

export function parsePortFromArgs(
  argv: string[] = process.argv.slice(2),
  envPort: string | undefined = process.env.PORT
): { port: number; explicitCliPort: boolean; askPortFlag: boolean } {
  let cliPort: number | undefined;
  let askPortFlag = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--ask-port') {
      askPortFlag = true;
      continue;
    }
    if (arg.startsWith('--port=')) {
      cliPort = validatePortNumber(arg.slice('--port='.length));
      continue;
    }
    if (arg.startsWith('-p=')) {
      cliPort = validatePortNumber(arg.slice('-p='.length));
      continue;
    }
    if (arg === '--port' || arg === '-p') {
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error(`L'option ${arg} nécessite un numéro de port.`);
      }
      cliPort = validatePortNumber(next);
      i += 1;
    }
  }

  if (cliPort !== undefined) {
    return { port: cliPort, explicitCliPort: true, askPortFlag };
  }

  if (envPort !== undefined && envPort.trim() !== '') {
    return { port: validatePortNumber(envPort), explicitCliPort: false, askPortFlag };
  }

  return { port: 3000, explicitCliPort: false, askPortFlag };
}

export async function resolveStartupPort(options: StartupPortOptions = {}): Promise<number> {
  const argv = options.argv ?? process.argv.slice(2);
  const envPort = 'envPort' in options ? options.envPort ?? '' : process.env.PORT;
  const askPortEnv = 'askPortEnv' in options ? options.askPortEnv : process.env.ASK_PORT;
  const isTTY = options.isTTY ?? Boolean(input.isTTY && output.isTTY);

  const parsed = parsePortFromArgs(argv, envPort);
  const shouldPrompt =
    !parsed.explicitCliPort && isTTY && (parsed.askPortFlag || askPortEnv === 'true');

  if (!shouldPrompt) {
    return parsed.port;
  }

  const ask =
    options.promptFn ??
    (async (question: string) => {
      const rl = readline.createInterface({ input, output });
      try {
        return await rl.question(question);
      } finally {
        rl.close();
      }
    });

  while (true) {
    const answer = await ask(
      `Port du serveur [Entrée = ${parsed.port}, 0 = automatique] : `
    );
    const trimmed = answer.trim();
    if (trimmed === '') {
      return parsed.port;
    }
    try {
      return validatePortNumber(trimmed);
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
    }
  }
}
