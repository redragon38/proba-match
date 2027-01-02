export const fixture = {
  fixture: {
    id: 123,
    date: new Date(Number(process.env.LAB_START) - 1800000).toISOString(),
    status: { short: '1H', elapsed: 30 },
    venue: { name: 'Test Arena' },
    referee: 'Test Referee',
  },
  league: { id: 61, name: 'Test League', country: 'Test', season: 2026, round: '1' },
  teams: { home: { id: 1, name: 'Test Home' }, away: { id: 2, name: 'Test Away' } },
  goals: { home: 1, away: 0 },
};
