const boundsMs = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 5000];

/** Fixed buckets retain neither individual requests nor query text/parameters. */
export class LatencyHistogram {
  private counts = Array<number>(boundsMs.length + 1).fill(0);
  private errors = 0;
  private totalMs = 0;
  private maximumMs = 0;

  observe(durationMs: number, failed = false) {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    const index = boundsMs.findIndex(bound => durationMs <= bound);
    this.counts[index < 0 ? boundsMs.length : index]++;
    this.totalMs += durationMs;
    this.maximumMs = Math.max(this.maximumMs, durationMs);
    if (failed) this.errors++;
  }

  take() {
    const result = { count: this.counts.reduce((sum, count) => sum + count, 0), errors: this.errors,
      totalMs: this.totalMs, maximumMs: this.maximumMs, boundsMs, buckets: this.counts };
    this.counts = Array<number>(boundsMs.length + 1).fill(0);
    this.errors = this.totalMs = this.maximumMs = 0;
    return result;
  }
}
