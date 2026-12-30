// One-shot commands own their whole operation, including cleanup. A repeated
// signal does not cut a transaction short. No admission across OS processes.
let stopping = false;
function requestStop() {
  stopping = true;
  process.exitCode = 1;
}
process.on('SIGTERM', requestStop);
process.on('SIGINT', requestStop);
export function beforeNextCommand() {
  if (stopping) throw new Error('COMMAND_DRAINING');
}
