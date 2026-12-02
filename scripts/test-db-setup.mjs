import { spawn } from 'node:child_process';

const databaseUrl = process.env.TEST_DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error('TEST_DB_BLOCKED TEST_DATABASE_URL is not configured');
  process.exit(2);
}

function run(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });
    child.on('error', (error) => {
      console.error(`TEST_DB_BLOCKED ${error.message}`);
      resolve(2);
    });
    child.on('exit', (code, signal) => {
      if (signal) {
        console.error(`TEST_DB_BLOCKED command terminated by ${signal}`);
        resolve(2);
      } else {
        resolve(code ?? 1);
      }
    });
  });
}

const migrationExit = await run('npx', ['prisma', 'migrate', 'deploy']);
if (migrationExit !== 0) {
  console.error(`TEST_DB_BLOCKED migration deployment failed with exit code ${migrationExit}`);
  process.exit(2);
}

if (process.env.TEST_DB_SEED === '1') {
  const seedExit = await run('npx', ['tsx', 'prisma/seed.ts']);
  if (seedExit !== 0) {
    console.error(`TEST_DB_BLOCKED seed failed with exit code ${seedExit}`);
    process.exit(2);
  }
}

console.log('TEST_DB_READY migrations applied');
