import { cronHandler } from '@/services/football/cron';
import { openScopes, syncOpenFootball } from '@/services/football/openfootball-sync';
import { expandedScopes } from '@/services/football/providers/espn';
import { syncExpandedFootball } from '@/services/football/espn-sync';
import { checkRoom } from '@/services/football/recovery';
export const maxDuration = 300;
export const POST = cronHandler(async (request) => {
  const params = new URL(request.url).searchParams;
  const league = params.get('league'),
    provider = params.get('provider');
  if (params.size !== 2 || !league || !provider) throw Error('INVALID_SCOPE');
  if (process.env.FOOTBALL_SCHEDULER !== 'cron') throw Error('RECOVERY_DISABLED');
  if (provider === 'openfootball') {
    const scope = openScopes().find((s) => s.league === league);
    if (scope) {
      checkRoom();
      return syncOpenFootball({ scopes: [scope], recovery: true });
    }
  }
  if (provider === 'espn') {
    const scope = expandedScopes().find((s) => s.league === league);
    if (scope) {
      checkRoom();
      return syncExpandedFootball({
        leagues: [scope.league],
        currentOnly: true,
        predictions: false,
        recovery: true,
      });
    }
  }
  throw Error('INVALID_SCOPE');
});
