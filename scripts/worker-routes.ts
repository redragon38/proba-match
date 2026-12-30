import { GET as health } from '../src/app/api/health/route';
import { GET as route0 } from '../src/app/api/cron/api-football/route';
import { GET as route1 } from '../src/app/api/cron/espn-details/route';
import { GET as route2 } from '../src/app/api/cron/espn-players/route';
import { GET as route3 } from '../src/app/api/cron/espn/route';
import { GET as route4 } from '../src/app/api/cron/fixtures/route';
import { GET as route5 } from '../src/app/api/cron/fotmob/route';
import { GET as route6 } from '../src/app/api/cron/live/route';
import { GET as route7 } from '../src/app/api/cron/match-window/route';
import { GET as route8 } from '../src/app/api/cron/openfootball/route';
import { GET as route9 } from '../src/app/api/cron/players/route';
import { GET as route10 } from '../src/app/api/cron/predictions/route';
import { GET as route11 } from '../src/app/api/cron/realtime/route';
import { POST as route12 } from '../src/app/api/cron/recover/route';
import { GET as route13 } from '../src/app/api/cron/standings/route';
import { GET as route14 } from '../src/app/api/cron/statsbomb/route';
import { GET as route15 } from '../src/app/api/cron/sync/route';

export const routes = new Map<string, (request: Request) => Promise<Response>>([
  ['GET /api/health', health],
  ['GET /api/cron/api-football', route0],
  ['GET /api/cron/espn-details', route1],
  ['GET /api/cron/espn-players', route2],
  ['GET /api/cron/espn', route3],
  ['GET /api/cron/fixtures', route4],
  ['GET /api/cron/fotmob', route5],
  ['GET /api/cron/live', route6],
  ['GET /api/cron/match-window', route7],
  ['GET /api/cron/openfootball', route8],
  ['GET /api/cron/players', route9],
  ['GET /api/cron/predictions', route10],
  ['GET /api/cron/realtime', route11],
  ['POST /api/cron/recover', route12],
  ['GET /api/cron/standings', route13],
  ['GET /api/cron/statsbomb', route14],
  ['GET /api/cron/sync', route15],
]);
