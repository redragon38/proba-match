import { readFileSync } from 'node:fs';
import { getHeapStatistics } from 'node:v8';
export function enoughRoom(used: number, limit: number, heap: number) {
  return limit - used >= 768 * 1024 ** 2 && heap >= 384 * 1024 ** 2;
}
export function checkRoom() {
  const read = (name: string) =>
    Number(readFileSync('/sys/fs/cgroup/memory.' + name, 'utf8').trim());
  const heap = getHeapStatistics();
  if (!enoughRoom(read('current'), read('max'), heap.heap_size_limit - heap.used_heap_size))
    throw Error('MEMORY_PRESSURE');
}
export function cronHealth(value: unknown, now: number) {
  const checkedAt = typeof value === 'string' ? value : '';
  const age = now - Date.parse(checkedAt);
  const active = age >= 0 && age <= 12 * 60000;
  return {
    mode: 'cron',
    checkedAt,
    state: active ? 'active' : 'late',
    status: active ? 'RUNNING' : 'STOPPED',
  };
}
