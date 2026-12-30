import { log } from '@/lib/logger';

// Writers share the football lease. Run sequentially and report failure only
// after independent sources have had their turn.
export async function runLiveSources(sources: Record<string, () => Promise<unknown>>) {
  const results: Record<string, unknown> = {};
  let failed = false;
  for (const [operation, run] of Object.entries(sources)) {
    try {
      results[operation] = await run();
    } catch (error) {
      failed = true;
      const code = error instanceof Error && error.message === 'FOTMOB_ACCESS_PAUSED'
        ? 'FOTMOB_ACCESS_PAUSED' : 'SYNC_FAILED';
      log('LIVE_SOURCE_FAILED', { operation, code });
    }
  }
  if (failed) throw new Error('LIVE_SOURCE_FAILED');
  return results;
}
