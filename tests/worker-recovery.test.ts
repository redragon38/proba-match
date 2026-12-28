import { it, expect, vi, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
const m = vi.hoisted(() => ({ open: vi.fn(), espn: vi.fn(), memory: vi.fn() }));
vi.mock('@/services/football/openfootball-sync', () => ({
  openScopes: () => [{ league: 'fr.1', season: 2026 }],
  syncOpenFootball: m.open,
}));
vi.mock('@/services/football/espn-sync', () => ({ syncExpandedFootball: m.espn }));
vi.mock('@/services/football/providers/espn', () => ({
  expandedScopes: () => [{ league: 'por.1', season: 2026 }],
}));
vi.mock('@/services/football/recovery', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  checkRoom: m.memory,
}));
import { POST } from '@/app/api/cron/recover/route';
import { GET } from '@/app/api/cron/openfootball/route';
import { cronHealth, enoughRoom } from '@/services/football/recovery';
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
function request(query: string, auth = true) {
  const key = randomUUID();
  vi.stubEnv('CRON_SECRET', key);
  vi.stubEnv('FOOTBALL_SCHEDULER', 'cron');
  return new Request('http://localhost/api/cron/recover?' + query, {
    method: 'POST',
    headers: auth ? { Authorization: 'Bearer ' + key } : {},
  });
}
it('rejects unauthenticated, extra and invalid parameters', async () => {
  expect((await POST(request('provider=espn&league=por.1', false))).status).toBe(401);
  for (const s of [
    'provider=espn&league=constructor',
    'provider=openfootball&league=fr.1&force=true',
    'provider=espn&league=por.1&league=ned.1',
  ])
    expect((await POST(request(s))).status).toBe(400);
  expect(m.espn).not.toHaveBeenCalled();
  expect(m.open).not.toHaveBeenCalled();
});
it('limits recovery to one current source without force', async () => {
  m.open.mockResolvedValue({ status: 'success' });
  m.espn.mockResolvedValue({ status: 'success' });
  expect((await POST(request('provider=openfootball&league=fr.1'))).status).toBe(200);
  expect(m.open).toHaveBeenCalledWith({
    scopes: [{ league: 'fr.1', season: 2026 }],
    recovery: true,
  });
  expect((await POST(request('provider=espn&league=por.1'))).status).toBe(200);
  expect(m.espn).toHaveBeenCalledWith({
    leagues: ['por.1'],
    currentOnly: true,
    predictions: false,
    recovery: true,
  });
});
it('keeps failure visible and attempts the independent source', async () => {
  m.open.mockRejectedValueOnce(Error('unavailable'));
  m.espn.mockResolvedValue({ status: 'success' });
  expect((await GET(request(''))).status).toBe(503);
  expect(m.espn).toHaveBeenCalledOnce();
});
it('refuses under pressure and detects missed ticks', async () => {
  m.memory.mockImplementationOnce(() => {
    throw Error('MEMORY_PRESSURE');
  });
  expect((await POST(request('provider=espn&league=por.1'))).status).toBe(503);
  expect(m.espn).not.toHaveBeenCalled();
  expect(enoughRoom(1e9, 1.1e9, 1e9)).toBe(false);
  const t = Date.now();
  expect(cronHealth(new Date(t).toISOString(), t + 600000).state).toBe('active');
  expect(cronHealth(new Date(t).toISOString(), t + 721000).state).toBe('late');
  expect(cronHealth(null, t).state).toBe('late');
});
