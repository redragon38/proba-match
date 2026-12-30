import { verifySecret } from '@/lib/auth';
import { db } from '@/database/client';
import { cronHandler } from '@/services/football/cron';
import { syncFotmobLive } from '@/services/football/fotmob-live-sync';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';
export const GET = cronHandler(
  async (req) => {
    if (
      process.env.FOOTBALL_SCHEDULER === 'cron' &&
      verifySecret(
        req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '',
        process.env.CRON_SECRET,
      )
    ) {
      const key = 'football:cron-heartbeat',
        expiresAt = new Date(Date.now() + 720000);
      const value = { payload: new Date().toISOString(), expiresAt, staleUntil: expiresAt };
      await db.cacheEntry.upsert({ where: { key }, create: { key, ...value }, update: value });
    }
    return syncFotmobLive();
  },
  {
    liveSecret: true,
    githubOidc: true,
  },
);
