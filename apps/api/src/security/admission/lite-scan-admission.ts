import { randomUUID } from 'node:crypto';

export class AdmissionError extends Error {
  readonly retryAfterSeconds = 5;

  constructor(readonly status: 429 | 503, message: string) {
    super(message);
  }
}

// Keep one instance for every upload and download sharing this dedicated scanner.
// Cross-process capacity, verdicts, and engine supervision belong to the integration.
export type ScanPurpose = 'upload' | 'download';
export type ScanTicket = Readonly<{ id: string; userId: string; purpose: ScanPurpose; admittedAt: number }>;
export type ScanLease = Readonly<{
  ticket: ScanTicket;
  generation: string;
  attempt: 1 | 2;
  deadline: number;
  signal: AbortSignal;
}>;

// Attested by the worker/supervisor for this generation. Socket closure by itself
// does not establish engine termination. No request fields may supply this proof.
export type StopEvidence = Readonly<{
  generation: string;
  engine: 'never-dispatched' | 'confirmed-stopped' | 'dedicated-engine-reaped';
  resourcesClosed: true;
}>;

type ActiveScan = {
  lease: ScanLease;
  controller: AbortController;
  watchdog: ReturnType<typeof setTimeout>;
};

class UserTokenBucket {
  private readonly users = new Map<string, { tokens: number; updated: number }>();

  constructor(private readonly burst: number, private readonly refillMs: number) {}

  charge(userId: string, now: number) {
    // Last-touch order makes pruning amortized O(1). Fully refilled users cost no state.
    for (const [id, row] of this.users) {
      if (now - row.updated < this.burst * this.refillMs) break;
      this.users.delete(id);
    }
    const old = this.users.get(userId);
    const tokens = old ? Math.min(this.burst, old.tokens + (now - old.updated) / this.refillMs) : this.burst;
    if (tokens < 1) throw new AdmissionError(429, 'User rate limit reached');
    this.users.delete(userId);
    this.users.set(userId, { tokens: tokens - 1, updated: now });
  }
}

export class LiteScanAdmission {
  readonly instanceId = randomUUID();
  private verified = false;
  private active?: ActiveScan;
  private readonly waiting: ScanTicket[] = [];
  private readonly scans = new UserTokenBucket(2, 10_000);
  private readonly downloads = new UserTokenBucket(10, 2_000);

  get waitingCount(): number { return this.waiting.length; }

  // The supervisor must first verify exclusive ownership and absence of leftover
  // work. A replacement coordinator starts closed even after a process restart.
  confirmStartup(proof: { instanceId: string; exclusiveEngineIdle: true; resourcesClosed: true }) {
    if (proof.instanceId !== this.instanceId || proof.exclusiveEngineIdle !== true || proof.resourcesClosed !== true) {
      throw new AdmissionError(503, 'Scanner startup is unverified');
    }
    this.verified = true;
  }

  // Call once for every authorized delivery request, including a cache hit.
  chargeDownload(userId: string) {
    this.downloads.charge(userId, performance.now());
  }

  // The queue stores only these server-generated scalar fields. No callbacks,
  // streams, file bytes or request objects cross the admission boundary.
  admit(userId: string, purpose: ScanPurpose): ScanTicket {
    const now = performance.now();
    this.refresh(now);
    this.checkAvailable();
    this.scans.charge(userId, now);
    if (this.waiting.filter(ticket => ticket.userId === userId).length >= 2) {
      throw new AdmissionError(429, 'User scan queue is full');
    }
    if (this.waiting.length >= 8) throw new AdmissionError(503, 'Scan queue is full');
    const ticket = Object.freeze({ id: randomUUID(), userId, purpose, admittedAt: now });
    this.waiting.push(ticket);
    return ticket;
  }

  // A waiting caller may poll by ticket and must open file resources only after a grant.
  acquire(ticket: ScanTicket): ScanLease | undefined {
    const now = performance.now();
    this.refresh(now);
    this.checkAvailable();
    const index = this.waiting.indexOf(ticket);
    if (index < 0) throw new AdmissionError(503, 'Scan ticket expired or withdrawn');
    if (this.active || index !== 0) return undefined;
    this.waiting.shift();
    return this.start(ticket, 1, Math.min(ticket.admittedAt + 60_000, now + 45_000));
  }

  cancel(ticket: ScanTicket) {
    const index = this.waiting.indexOf(ticket);
    if (index >= 0) this.waiting.splice(index, 1);
    if (this.active?.lease.ticket === ticket) this.active.controller.abort();
  }

  // A terminal acknowledgement also releases an aborted generation. The caller
  // must discard any result for which completedWithinBudget is false.
  acknowledgeStop(lease: ScanLease, proof?: StopEvidence): { completedWithinBudget: boolean } {
    const active = this.requireStopped(lease, proof);
    const completedWithinBudget = !active.controller.signal.aborted;
    this.active = undefined;
    return { completedWithinBudget };
  }

  retryTransient(lease: ScanLease, proof: StopEvidence): ScanLease {
    const active = this.requireStopped(lease, proof);
    this.active = undefined;
    if (lease.attempt !== 1 || active.controller.signal.aborted) {
      throw new AdmissionError(503, 'Scan retry budget exhausted');
    }
    this.scans.charge(lease.ticket.userId, performance.now());
    return this.start(lease.ticket, 2, lease.deadline);
  }

  private start(ticket: ScanTicket, attempt: 1 | 2, deadline: number) {
    const controller = new AbortController();
    const lease = Object.freeze({ ticket, attempt, deadline, generation: randomUUID(), signal: controller.signal });
    const watchdog = setTimeout(() => {
      if (this.active?.lease === lease) controller.abort();
    }, Math.max(0, Math.ceil(deadline - performance.now())));
    watchdog.unref();
    this.active = { lease, controller, watchdog };
    return lease;
  }

  private requireStopped(lease: ScanLease, proof?: StopEvidence) {
    this.refresh(performance.now());
    const active = this.active;
    if (!active || active.lease !== lease) throw new AdmissionError(503, 'Stale scan generation');
    if (proof?.generation !== lease.generation || proof.resourcesClosed !== true
      || !['never-dispatched', 'confirmed-stopped', 'dedicated-engine-reaped'].includes(proof.engine)) {
      active.controller.abort();
      throw new AdmissionError(503, 'Scanner stop is unverified');
    }
    clearTimeout(active.watchdog);
    return active;
  }

  private refresh(now: number) {
    while (this.waiting.length && now - this.waiting[0].admittedAt >= 15_000) this.waiting.shift();
    if (this.active && now >= this.active.lease.deadline) this.active.controller.abort();
  }

  private checkAvailable() {
    if (!this.verified || this.active?.controller.signal.aborted) {
      throw new AdmissionError(503, 'Scanner unavailable pending verification');
    }
  }
}
