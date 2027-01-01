import { expect, it } from 'vitest';
import { dateKey, dayLabel, time } from '@/lib/format';
import { documentedResultIds } from '@/lib/seo';
import { createDemoDataset } from '@/services/football/providers/mock';
import { validResult } from '@/prediction-engine/availability';

it('preserves Paris daylight transitions and independent caller zones', () => {
  for (const iso of [
    '2026-03-29T00:59Z',
    '2026-03-29T01:00Z',
    '2026-10-25T01:00Z',
    '2026-12-31T23:30Z',
  ]) {
    const d = new Date(iso);
    for (const timeZone of ['Europe/Paris', 'America/Toronto', 'UTC', 'Europe/Paris'])
      expect(dateKey(d, timeZone)).toBe(
        new Intl.DateTimeFormat('en-CA', {
          timeZone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(d),
      );
    expect(time(iso)).toBe(
      new Intl.DateTimeFormat('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Paris',
      }).format(d),
    );
    expect(dayLabel(iso)).toBe(
      new Intl.DateTimeFormat('fr-FR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Europe/Paris',
      }).format(d),
    );
  }
  expect(() => dateKey(new Date(), 'invalid/zone')).toThrow(RangeError);
});

it('keeps sitemap eligibility and order at tied and malformed kickoffs', () => {
  const data = createDemoDataset(new Date('2026-12-01T00:00Z'));
  data.matches[0].kickoff = 'invalid';
  data.matches[2].kickoff = data.matches[1].kickoff;
  const original = [...data.matches];
  const sorted = [...original].sort(
    (a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff) || a.id.localeCompare(b.id),
  );
  const counts = new Map<string, number>();
  const ids = new Set<string>();
  for (let i = 0; i < sorted.length;) {
    let end = i + 1;
    while (end < sorted.length && Date.parse(sorted[end].kickoff) === Date.parse(sorted[i].kickoff))
      end++;
    const group = sorted.slice(i, end);
    for (const m of group)
      if ([m.homeId, m.awayId].every((id) => (counts.get(id) ?? 0) >= 5)) ids.add(m.id);
    for (const m of group.filter((m) => validResult(m)))
      for (const id of [m.homeId, m.awayId]) counts.set(id, (counts.get(id) ?? 0) + 1);
    i = end;
  }
  expect([...documentedResultIds(data)]).toEqual([...ids]);
  expect(data.matches).toEqual(original);
});
