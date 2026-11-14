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
  expect(lock.packages['node_modules/eslint-config-next'].version).toBe(lock.packages['node_modules/next'].version);
});
