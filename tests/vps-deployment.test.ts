import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('ships the VPS deployment without a competing platform scheduler', () => {
  expect(existsSync('compose.production.yml')).toBe(true);
  expect(existsSync('vercel.json')).toBe(false);
});

it('does not activate platform-specific runtime paths or cache headers', () => {
  const files = (path: string): string[] =>
    readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(path, entry.name)) : [join(path, entry.name)],
    );
  for (const path of files('src').filter((path) => /\.tsx?$/.test(path))) {
    expect(readFileSync(path, 'utf8'), path).not.toMatch(
      /process\.env\.VERCEL|Vercel-CDN-Cache-Control|https:\/\/proba-match\.vercel\.app/,
    );
  }
});
