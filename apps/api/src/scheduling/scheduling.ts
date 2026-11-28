export class SchedulingError extends Error {
  constructor(public readonly code: 'INVALID_SCHEDULE' | 'TRAVEL_DATA_UNAVAILABLE' | 'SCHEDULING_TIMEOUT' | 'SCHEDULING_RESOURCE_LIMIT' | 'BATCH_NOT_READY' | 'BATCH_OUT_OF_ORDER', message: string) {
    super(message);
    this.name = 'SchedulingError';
  }
}

export interface WeeklySlot {
  weekday: number;
  startsAt: string;
  sessionMinutes: number;
  sourceId?: string;
}

export interface TimeInterval { startsAt: Date; endsAt: Date }
export interface SchedulingSession extends TimeInterval {
  locationId: string | null;
  online?: boolean;
}
export interface SchedulingCandidate {
  id: string;
  learnerId: string;
  expectedTutorNetIncome: bigint;
  sessions: SchedulingSession[];
}

const DAY = 86_400_000;
const invalid = (message: string): never => { throw new SchedulingError('INVALID_SCHEDULE', message); };
const timestamp = (value: Date) => {
  const result = value instanceof Date ? value.getTime() : NaN;
  if (!Number.isFinite(result)) invalid('A valid server timestamp is required');
  return result;
};
const overlaps = (a: TimeInterval, b: TimeInterval) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;
const validateInterval = (slot: TimeInterval) => {
  if (timestamp(slot.endsAt) <= timestamp(slot.startsAt)) invalid('Session end must follow its start');
};

function localParts(formatter: Intl.DateTimeFormat, instant: number) {
  const parts = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second) };
}

function localInstant(formatter: Intl.DateTimeFormat, date: Date, hour: number, minute: number): Date {
  const naive = date.getTime() + hour * 3_600_000 + minute * 60_000;
  const offsets = new Set<number>();
  for (const days of [-2, -1, 0, 1, 2]) {
    const sample = naive + days * DAY;
    const local = localParts(formatter, sample);
    offsets.add(Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second) - sample);
  }
  const matches = [...offsets].map(offset => naive - offset).filter(candidate => {
    const local = localParts(formatter, candidate);
    return local.year === date.getUTCFullYear() && local.month === date.getUTCMonth() + 1 && local.day === date.getUTCDate() && local.hour === hour && local.minute === minute;
  });
  if (matches.length !== 1) invalid('Weekly time is ambiguous or nonexistent in its timezone');
  return new Date(matches[0]);
}

/** Client calendar dates never choose the first lesson; only the server clock does. */
export function expandFourWeekSchedule(input: { timezone: string; weeklySlots: WeeklySlot[] }, serverNow: Date): Array<TimeInterval & { sourceId?: string }> {
  timestamp(serverNow);
  if (typeof input.timezone !== 'string' || !input.timezone.trim() || !Array.isArray(input.weeklySlots) || !input.weeklySlots.length) invalid('Timezone and at least one weekly slot are required');
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone: input.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  } catch { return invalid('A valid IANA timezone is required'); }
  const todayParts = localParts(formatter, serverNow.getTime());
  const today = new Date(Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day));
  const todayWeekday = today.getUTCDay() || 7;
  const result = input.weeklySlots.flatMap(slot => {
    if (!Number.isInteger(slot.weekday) || slot.weekday < 1 || slot.weekday > 7 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.startsAt) || !Number.isSafeInteger(slot.sessionMinutes) || slot.sessionMinutes <= 0 || slot.sessionMinutes >= 7 * 24 * 60) invalid('Invalid weekly slot');
    const [hour, minute] = slot.startsAt.split(':').map(Number);
    let firstDate = new Date(today.getTime() + ((slot.weekday - todayWeekday + 7) % 7) * DAY);
    if (localInstant(formatter, firstDate, hour, minute) <= serverNow) firstDate = new Date(firstDate.getTime() + 7 * DAY);
    return Array.from({ length: 4 }, (_, week) => {
      const startsAt = localInstant(formatter, new Date(firstDate.getTime() + week * 7 * DAY), hour, minute);
      return { startsAt, endsAt: new Date(startsAt.getTime() + slot.sessionMinutes * 60_000), ...(slot.sourceId ? { sourceId: slot.sourceId } : {}) };
    });
  }).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  for (let i = 1; i < result.length; i++) if (overlaps(result[i - 1], result[i])) invalid('Weekly slots overlap');
  return result;
}

export interface MicrobatchWindow { openedAt: Date; closesAt: Date }

/** Persist the returned window under a per-tutor admission lock; never extend closesAt. */
export function microbatchForArrival(arrivedAt: Date, existing: MicrobatchWindow | null): MicrobatchWindow & { joinsExisting: boolean } {
  const arrived = timestamp(arrivedAt);
  if (existing) {
    const opened = timestamp(existing.openedAt);
    if (timestamp(existing.closesAt) - opened !== 1000 || arrived < opened) invalid('Invalid microbatch window or arrival ordering');
    if (arrived < existing.closesAt.getTime()) return { ...existing, joinsExisting: true };
  }
  return { openedAt: new Date(arrived), closesAt: new Date(arrived + 1000), joinsExisting: false };
}

export function assertMicrobatchReady(batch: MicrobatchWindow, serverNow: Date, hasOlderUnfinishedBatch: boolean): void {
  if (timestamp(batch.closesAt) - timestamp(batch.openedAt) !== 1000) invalid('Invalid microbatch window');
  if (hasOlderUnfinishedBatch) throw new SchedulingError('BATCH_OUT_OF_ORDER', 'Earlier tutor batches must finalize first');
  if (timestamp(serverNow) < batch.closesAt.getTime()) throw new SchedulingError('BATCH_NOT_READY', 'The fixed admission window is still open');
}

export interface SchedulingBatchInput {
  candidates: SchedulingCandidate[];
  tutorCommitments: SchedulingSession[];
  learnerCommitments: Readonly<Record<string, readonly TimeInterval[]>>;
  /** Routing is fetched before solving. Undefined, negative and nonfinite results fail closed. */
  travelSeconds: (fromLocationId: string, toLocationId: string, departureAt?: Date) => number | undefined;
  timeoutMs?: number;
  maxNodes?: number;
  maxCandidates?: number;
  maxSessions?: number;
  now?: () => number;
}

/** Search within the budget, retaining only complete subsets that pass the feasibility checks. */
export function solveSchedulingBatch(input: SchedulingBatchInput) {
  const clock = input.now ?? (() => performance.now());
  const started = clock();
  const timeoutMs = input.timeoutMs ?? 1000;
  const maxNodes = input.maxNodes ?? 1_000_000;
  const maxCandidates = input.maxCandidates ?? 32;
  const maxSessions = input.maxSessions ?? 4096;
  if (![timeoutMs, maxNodes, maxCandidates, maxSessions].every(value => Number.isSafeInteger(value) && value > 0)) invalid('Positive resource limits are required');
  let nodesVisited = 0;
  const checkBudget = () => {
    if (clock() - started >= timeoutMs) throw new SchedulingError('SCHEDULING_TIMEOUT', 'Exact scheduling proof exceeded its deadline');
    if (++nodesVisited > maxNodes) throw new SchedulingError('SCHEDULING_RESOURCE_LIMIT', 'Exact scheduling proof exceeded its node budget');
  };
  checkBudget();
  const sessionCount = input.candidates.reduce((sum, item) => sum + item.sessions.length, input.tutorCommitments.length)
    + Object.values(input.learnerCommitments).reduce((sum, slots) => sum + slots.length, 0);
  if (input.candidates.length > maxCandidates || sessionCount > maxSessions) throw new SchedulingError('SCHEDULING_RESOURCE_LIMIT', 'Scheduling input exceeds bounded solver capacity');
  const candidates = [...input.candidates].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (new Set(candidates.map(item => item.id)).size !== candidates.length) invalid('Candidate IDs must be unique');
  for (const slot of input.tutorCommitments) validateInterval(slot);
  for (const slots of Object.values(input.learnerCommitments)) for (const slot of slots) validateInterval(slot);
  for (const item of candidates) {
    if (!item.id || !item.learnerId || typeof item.expectedTutorNetIncome !== 'bigint' || item.expectedTutorNetIncome < 0n || !item.sessions.length) invalid('Candidate identity, net income and sessions are required');
    item.sessions.forEach(validateInterval);
  }
  const available = candidates.filter(item => {
    checkBudget();
    const own = [...item.sessions].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    return !own.some((slot, index) => (index > 0 && overlaps(own[index - 1], slot)) || input.tutorCommitments.some(other => overlaps(slot, other)) || (input.learnerCommitments[item.learnerId] ?? []).some(other => overlaps(slot, other)));
  });
  const suffix = Array<bigint>(available.length + 1).fill(0n);
  for (let i = available.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + available[i].expectedTutorNetIncome;
  let best: SchedulingCandidate[] = [];
  let bestIncome = -1n;
  const routeCache = new Map<string, number>();
  const travelFeasible = (selected: SchedulingCandidate[]) => {
    const inserted = new Set(selected.flatMap(item => item.sessions));
    for (const slot of inserted) {
      if (!slot.online && !slot.locationId) throw new SchedulingError('TRAVEL_DATA_UNAVAILABLE', 'Physical lesson locations are required for travel feasibility');
    }
    const timeline = [...input.tutorCommitments, ...inserted].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    for (let i = 1; i < timeline.length; i++) {
      checkBudget();
      const from = timeline[i - 1]; const to = timeline[i];
      if (overlaps(from, to)) return false;
      // Existing bookings keep their approved transitions; only insertion edges need routing.
      if (!inserted.has(from) && !inserted.has(to)) continue;
      if (from.online || to.online) {
        if (to.startsAt.getTime() - from.endsAt.getTime() < 15 * 60_000) return false;
        continue;
      }
      if (!from.locationId || !to.locationId) throw new SchedulingError('TRAVEL_DATA_UNAVAILABLE', 'Physical lesson locations are required for travel feasibility');
      let seconds = 0;
      if (from.locationId !== to.locationId) {
        const key = JSON.stringify([from.locationId, to.locationId, from.endsAt.toISOString()]);
        const cached = routeCache.get(key);
        const result = cached ?? input.travelSeconds(from.locationId, to.locationId, from.endsAt);
        if (result === undefined || !Number.isFinite(result) || result < 0) throw new SchedulingError('TRAVEL_DATA_UNAVAILABLE', 'Trusted travel time is missing or invalid');
        seconds = result;
        routeCache.set(key, result);
      }
      if (from.endsAt.getTime() + seconds * 1000 > to.startsAt.getTime()) return false;
    }
    return true;
  };
  const visit = (index: number, selected: SchedulingCandidate[], income: bigint) => {
    checkBudget();
    if (income + suffix[index] < bestIncome) return;
    if (index === available.length) {
      if (income > bestIncome || (income === bestIncome && !best.length && selected.length > 0)) {
        if (travelFeasible(selected)) {
          best = [...selected];
          bestIncome = income;
        }
      }
      return;
    }
    const candidate = available[index];
    if (!selected.some(other => candidate.sessions.some(slot => other.sessions.some(otherSlot => overlaps(slot, otherSlot))))) visit(index + 1, [...selected, candidate], income + candidate.expectedTutorNetIncome);
    visit(index + 1, selected, income);
  };
  let provenOptimal = true;
  try {
    visit(0, [], 0n);
  } catch (error) {
    const budgetExhausted = error instanceof SchedulingError &&
      (error.code === 'SCHEDULING_TIMEOUT' || error.code === 'SCHEDULING_RESOURCE_LIMIT');
    if (!budgetExhausted || best.length === 0) throw error;
    provenOptimal = false;
  }
  if (bestIncome < 0n) invalid('Existing tutor commitments are infeasible');
  return { winnerIds: best.map(item => item.id), totalExpectedTutorNetIncome: bestIncome, provenOptimal, nodesVisited };
}
