type Weight = 0 | 1 | 2; // half-units of a verified, non-exempt absence
export interface CloseoutLesson {
  id: string;
  requestId: string;
  feeHundredths: bigint;
  outcome: 'taught' | 'refundable' | 'terminated';
  tutorAbsence: Weight;
  learnerAbsence: Weight;
}

interface CloseoutInput {
  requestId: string;
  expectedCount: number;
  reservedHundredths: bigint;
  platformFeeBps: number;
  chargeableTerminationBy: 'learner' | 'tutor' | null;
  lessons: readonly CloseoutLesson[];
}

const reconcile = (): never => { throw new Error('CLASS_CLOSEOUT_RECONCILIATION_REQUIRED'); };
const halfUp = (numerator: bigint, denominator: bigint) =>
  (numerator * 2n + denominator) / (2n * denominator);

function absencePenalty(weights: readonly Weight[], base: bigint) {
  const violations = weights.filter(weight => weight !== 0);
  const count = violations.length;
  if (count < 3) return 0n;
  const halfUnits = violations.reduce<number>((sum, weight) => sum + weight, 0);
  const percent = count >= 5 ? 50n : 10n;
  return halfUp(base * percent * BigInt(halfUnits), 200n * BigInt(count));
}

/** Input is a final, adjudicated set for one class. All output amounts are hundredths of VND. */
export function calculateClassCloseout(input: CloseoutInput) {
  const { lessons, expectedCount, platformFeeBps, reservedHundredths, chargeableTerminationBy } = input;
  if (!input.requestId || !Number.isSafeInteger(expectedCount) || expectedCount <= 0 ||
      lessons.length !== expectedCount || !Number.isInteger(platformFeeBps) || platformFeeBps < 0 || platformFeeBps > 10000 ||
      ![null, 'learner', 'tutor'].includes(chargeableTerminationBy)) reconcile();
  const ids = new Set<string>();
  let gross = 0n, refundable = 0n, learnerAbsenceBase = 0n, terminated = 0n;
  for (const lesson of lessons) {
    if (lesson.requestId !== input.requestId || !lesson.id || ids.has(lesson.id) || lesson.feeHundredths <= 0n ||
        ![0,1,2].includes(lesson.tutorAbsence) || ![0,1,2].includes(lesson.learnerAbsence) ||
        !['taught','refundable','terminated'].includes(lesson.outcome)) reconcile();
    ids.add(lesson.id);
    if (lesson.outcome === 'taught') {
      if (lesson.learnerAbsence || lesson.tutorAbsence) reconcile();
      gross += lesson.feeHundredths;
    } else {
      refundable += lesson.feeHundredths;
      if (lesson.learnerAbsence) learnerAbsenceBase += lesson.feeHundredths;
      if (lesson.outcome === 'terminated') {
        if (lesson.learnerAbsence || lesson.tutorAbsence) reconcile();
        terminated += lesson.feeHundredths;
      }
    }
  }
  if (gross + refundable !== reservedHundredths) reconcile();

  const tutorAbsence = absencePenalty(lessons.map(l => l.tutorAbsence), gross);
  const learnerAbsence = absencePenalty(lessons.map(l => l.learnerAbsence), learnerAbsenceBase);
  const tutorTermination = chargeableTerminationBy === 'tutor' ? halfUp(gross < terminated ? gross : terminated, 5n) : 0n;
  const learnerTermination = chargeableTerminationBy === 'learner' ? halfUp(terminated, 5n) : 0n;
  const tutorCompensation = learnerAbsence + learnerTermination;
  const learnerCompensation = tutorAbsence + tutorTermination;
  const feeBase = gross - learnerCompensation;
  if (feeBase < 0n || refundable < tutorCompensation) reconcile();
  const platformFee = halfUp(feeBase * BigInt(platformFeeBps), 10000n);
  const teachingIncome = feeBase - platformFee;
  const refund = refundable - tutorCompensation;
  if (teachingIncome + refund + platformFee + tutorCompensation + learnerCompensation !== reservedHundredths) reconcile();
  return { gross, refundable, tutorAbsence, learnerAbsence, tutorTermination, learnerTermination,
    tutorCompensation, learnerCompensation, platformFee, teachingIncome, refund };
}
