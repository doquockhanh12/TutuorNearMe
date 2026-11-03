/** One process only: keep a slot until the entire resource/stream is released. */
export class ResourceBulkhead {
  private active = 0;
  private readonly queue: Array<{ grant: () => void }> = [];

  constructor(private readonly limit: number, private readonly queueLimit: number, private readonly waitMs: number) {
    if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(queueLimit) || queueLimit < 0
      || !Number.isSafeInteger(waitMs) || waitMs < 1) throw new Error('Invalid resource concurrency limits');
  }

  get counts() { return { active: this.active, waiting: this.queue.length }; }

  async acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) throw new Error('Resource wait aborted');
    if (this.active < this.limit) {
      this.active++;
      return this.releaseOnce();
    }
    if (this.queue.length >= this.queueLimit) throw new Error('Resource queue full');
    return new Promise((resolve, reject) => {
      const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); };
      const remove = (error: Error) => {
        const index = this.queue.indexOf(waiter);
        if (index < 0) return;
        this.queue.splice(index, 1);
        cleanup();
        reject(error);
      };
      const abort = () => remove(new Error('Resource wait aborted'));
      const waiter = {
        grant: () => { cleanup(); resolve(this.releaseOnce()); },
      };
      const timer = setTimeout(() => remove(new Error('Resource wait timed out')), this.waitMs);
      timer.unref();
      signal?.addEventListener('abort', abort, { once: true });
      this.queue.push(waiter);
    });
  }

  private releaseOnce() {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.queue.shift();
      if (next) next.grant();
      else this.active--;
    };
  }
}
