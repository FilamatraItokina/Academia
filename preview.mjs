import { spawn } from 'node:child_process';

const port = String(process.env.PORT || '3000');
const child = spawn(
  'python3',
  ['-u', 'main.py', '--browser', '--no-open', '--host', '0.0.0.0', '--port', port],
  { stdio: 'inherit' },
);

const forwardSignal = (signal) => {
  if (!child.killed) {
    child.kill(signal);
  }
};

process.on('SIGINT', () => forwardSignal('SIGINT'));
process.on('SIGTERM', () => forwardSignal('SIGTERM'));

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
