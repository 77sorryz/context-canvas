import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testsDir = path.join(frontendDir, 'tests');
const testFiles = fs
  .readdirSync(testsDir)
  .filter((name) => name.endsWith('.test.ts'))
  .sort();

if (testFiles.length === 0) {
  console.error('No frontend test files found in tests/.');
  process.exit(1);
}

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-tests-'));
const esbuildBin = path.join(
  frontendDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'esbuild.cmd' : 'esbuild'
);

let exitCode = 0;
try {
  const outputs = [];
  for (const file of testFiles) {
    const input = path.join(testsDir, file);
    const outFile = path.join(tempDir, file.replace(/\.ts$/, '.mjs'));
    execFileSync(
      esbuildBin,
      [input, '--bundle', '--platform=node', '--format=esm', `--outfile=${outFile}`],
      { cwd: frontendDir, stdio: 'inherit', shell: process.platform === 'win32' }
    );
    outputs.push(outFile);
  }
  execFileSync(process.execPath, ['--test', ...outputs], {
    cwd: frontendDir,
    stdio: 'inherit',
  });
} catch (err) {
  exitCode = typeof err?.status === 'number' ? err.status : 1;
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}

process.exit(exitCode);
