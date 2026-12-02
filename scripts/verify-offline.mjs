import { spawnSync } from 'node:child_process';

const root = process.cwd();
const commands = [
  ['schema', 'npx', ['prisma', 'validate'], { DATABASE_URL: 'postgresql://user:pass@localhost:5432/mtc_global' }],
  ['host-script', 'bash', ['-n', 'scripts/setup-host.sh']],
  ['ai-boundary', 'npm', ['run', 'ai:smoke']],
  ['build', 'npm', ['run', 'build']],
  ['tests', 'npm', ['test', '--', '--runInBand']],
  ['contracts-export', 'npm', ['run', 'postman:export']],
  ['contracts', 'npm', ['run', 'contracts:verify']],
];

for (const [name, command, args, extraEnv] of commands) {
  process.stdout.write(`\n[offline:${name}] ${command} ${args.join(' ')}\n`);
  const result = spawnSync(command, args, {
    cwd: root,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stderr.write(`[offline:${name}] FAILED with exit code ${result.status ?? 1}\n`);
    process.exit(result.status ?? 1);
  }
}

console.log('\nOFFLINE_BACKEND_VERIFICATION_OK live_runtime=NOT_EXECUTED');
