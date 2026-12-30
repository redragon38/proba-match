# Future worker only

Build Dockerfile.worker explicitly. Run one private PID 1 with no ports published,
no other processes writing data, no docker exec jobs, no Next supervisor and no
Compose command or entrypoint override. Keep the existing authorized connection
configuration and TLS verification. The worker serves the existing cron handlers,
including aliases, recovery POST, predictions, and authenticated health.
Administrative and unrecognized routes are denied. The default Dockerfile, web,
separate CLIs and other containers are outside this process. Never apply these
signals to the legacy Next process (USR2 can terminate an unprepared process).

Before maintenance confirm the exact image, entrypoint and container incarnation,
a restart policy compatible with voluntary exit, and exclusive ownership of all
job producers. Coordinate scheduler and other callers separately. A client may
observe 503 during maintenance. Do not retry automatically or infer job success
from admission state. Send SIGUSR2 to hold admission, SIGHUP to resume before
terminal shutdown. Verify fresh WORKER_ADMISSION events from that incarnation.
A held worker with active=0 remains closed to new work. The snapshot covers
this process only. If any other writer, state or response is unknown, stop here.
For final stop send SIGTERM directly with no forced deadline. An automatic
restart policy may immediately start a different process, so never rely on
a signal alone to keep the service stopped. Check WORKER_DRAIN_COMPLETE,
exit code zero, unchanged restart count and no OOM. No automatic restart,
deployment or maintenance command is supplied.

The gate covers the whole handler including auth, transactions, renewals,
prediction repair and publication even after a client disconnect. A rejected
parallel operation waits for its siblings. Pending tasks have no forced timeout.
An unexpected process fault or disconnect failure latches unknown. Recovery
requires investigation. Do not force termination. Closure proves local settlement,
not remote database state after a network failure or a successful import.

The standalone CLI worker finishes its admitted open/secondary phase and waits
for any active heartbeat. One-shot import and Elo commands retain their full
operation until cleanup. Backfill and bootstrap check stop between iterations.
Use direct Node processes, with signals sent to the Node PID. Independent CLI
commands, other hosts, web admin, migrations and manual scripts must be excluded
or separately confirmed finished. They are absent from the dedicated image.
Test with node 24, npm test, and scripts/test-worker-drain.sh on GitHub-hosted
disposable infrastructure only. No production data or certificates are needed.
