export interface AuthSnapshotComparison {
  result: 'PASS' | 'FAIL';
  scope: 'migration_integrity_only';
  checks: Array<{ name: string; result: 'PASS' | 'FAIL' }>;
}
/** Invalid or incomplete snapshots are rejected before comparison. */
export function compareAuthSnapshots(before: unknown, after: unknown): AuthSnapshotComparison;
