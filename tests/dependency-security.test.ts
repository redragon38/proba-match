import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('locks the supported framework and validator beyond the audited vulnerable versions', () => {
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const next = lock.packages['node_modules/next'].version.split('.').map(Number);
  const zod = lock.packages['node_modules/zod'].version.split('.').map(Number);
  expect(next[0]).toBe(16);
  expect(next[1] > 4 || (next[1] === 4 && next[2] >= 1)).toBe(true);
  expect(zod[0]).toBe(4);
  expect(zod[1] > 6 || (zod[1] === 6 && zod[2] >= 6)).toBe(true);
  expect(lock.packages['node_modules/eslint-config-next'].version).toBe(
    lock.packages['node_modules/next'].version,
  );
});

it('does not retain the vulnerable glob implementation in development tools', () => {
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path.endsWith('/minimatch')) continue;
    const version = (entry as { version: string }).version.split('.').map(Number);
    expect(
      version[0] < 7 ||
        version[0] > 11 ||
        (version[0] === 11 && (version[1] > 0 || version[2] >= 1)),
    ).toBe(true);
  }
});

it('uses the patched Vitest mocker and matching coverage plugin', () => {
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const v = lock.packages['node_modules/@vitest/mocker'].version.split('.').map(Number);
  expect(v[0] > 4 || (v[0] === 4 && (v[1] > 1 || (v[1] === 1 && v[2] >= 12)))).toBe(true);
  expect(lock.packages['node_modules/@vitest/coverage-v8'].version).toBe(
    lock.packages['node_modules/vitest'].version,
  );
});
