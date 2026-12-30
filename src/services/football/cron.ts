import { verifySecret } from '@/lib/auth';
import { verifyGithubActionsOidc } from '@/services/github-oidc';
type CronAuthorization = { liveSecret?: boolean; githubOidc?: boolean };

export function cronHandler(
  work: (request: Request) => Promise<unknown>,
  authorization: CronAuthorization = {},
) {
  return async (request: Request) => {
    const supplied = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
    if (
      !verifySecret(supplied, process.env.CRON_SECRET) &&
      !(authorization.liveSecret && verifySecret(supplied, process.env.LIVE_SYNC_SECRET)) &&
      !(authorization.githubOidc && (await verifyGithubActionsOidc(supplied)))
    )
      return Response.json({ error: 'Non autorisé' }, { status: 401 });
    try {
      return Response.json(await work(request));
    } catch (error) {
      if (
        error instanceof Error &&
        ['INVALID_SCOPE', 'MEMORY_PRESSURE', 'SYNC_ALREADY_RUNNING', 'RECOVERY_DISABLED'].includes(
          error.message,
        )
      )
        return Response.json(
          { error: error.message },
          {
            status:
              error.message === 'INVALID_SCOPE'
                ? 400
                : error.message === 'SYNC_ALREADY_RUNNING'
                  ? 409
                  : 503,
          },
        );
      if (error instanceof Error && error.message === 'FOTMOB_ACCESS_PAUSED')
        return Response.json(
          { error: 'Accès FotMob refusé, synchronisation suspendue.' },
          { status: 503, headers: { 'Cache-Control': 'no-store' } },
        );
      return Response.json(
        { error: 'Synchronisation indisponible. Consultez le journal.' },
        { status: 503 },
      );
    }
  };
}
