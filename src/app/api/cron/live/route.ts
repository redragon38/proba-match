import { cronHandler } from '@/services/football/cron';
import { syncSecondary } from '@/services/football/secondary';
import { syncExpandedMatchDetails } from '@/services/football/espn-sync';
import { syncFotmobAdvancedDetails } from '@/services/football/fotmob-sync';
import { syncStatsbombAdvancedDetails } from '@/services/football/statsbomb-sync';
import { syncFotmobLive } from '@/services/football/fotmob-live-sync';
import { runLiveSources } from '@/services/football/live-sources';
export const maxDuration = 300;
export const GET = cronHandler(() => runLiveSources({
  realtime: () => syncFotmobLive(),
  espn: () => syncExpandedMatchDetails(3),
  fotmob: () => syncFotmobAdvancedDetails(3),
  statsbomb: () => syncStatsbombAdvancedDetails(3),
  secondary: () => syncSecondary({ enrich: true }),
}));
