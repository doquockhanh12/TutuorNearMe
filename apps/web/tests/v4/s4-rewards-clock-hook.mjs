import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
if(process.env.TNM_S4_SIMULATED!=='1'||!process.env.S1_API_DIST) throw new Error('Rewards clock requires explicit isolated S4 profile');
const target=pathToFileURL(resolve(process.env.S1_API_DIST,'classes/classes.service.js')).href;
const paymentsTarget=pathToFileURL(resolve(process.env.S1_API_DIST,'payments/payments.service.js')).href;
const flag=Symbol.for('tnm.s4.rewards.clock.hook');
globalThis[flag]=true;
registerHooks({load(url,context,nextLoad){
 const result=nextLoad(url,context);if(url!==target && url!==paymentsTarget)return result;
 let source=String(result.source);
 if (url === paymentsTarget) {
  const needle='const code = databaseErrorCode(error);';
  if(source.split(needle).length!==2)throw new Error('Rewards payment diagnostic anchor mismatch');
  source=source.replace(needle, `${needle}\n            console.error('S4_PAYMENT_DIAGNOSTIC', typeof code === 'string' && /^[A-Z0-9_]{1,30}$/.test(code) ? code : 'NO_CODE');`);
  return {...result,source};
 }
 const anchor='return expandFourWeekSchedule({ timezone: proposal.data.timezone, weeklySlots: selected.map(slot => ({ ...slot, sourceId: slot.id })) }, new Date());';
 if(source.split(anchor).length!==2)throw new Error('Rewards schedule clock anchor mismatch');
 const replacement=`const s4Clock = globalThis[Symbol.for('tnm.s4.rewards.schedule.now')];
 if (s4Clock !== undefined && (!globalThis[Symbol.for('tnm.s4.simulated.profile')] || !Number.isSafeInteger(s4Clock))) throw new Error('Rewards clock denied outside isolated profile');
 return expandFourWeekSchedule({ timezone: proposal.data.timezone, weeklySlots: selected.map(slot => ({ ...slot, sourceId: slot.id })) }, new Date(s4Clock ?? Date.now()));`;
 source=source.replace(anchor,replacement);
 const createAnchor=/request_schedule_slots\s*:\s*\{\s*create\s*:\s*slots\.map\(\s*(?:\(\s*slot\s*\)|slot)\s*=>\s*\(\{\s*starts_at\s*:\s*slot\.startsAt\s*,\s*ends_at\s*:\s*slot\.endsAt\s*\}\)\s*\)\s*\}/g;
 const createMatches=source.match(createAnchor);
 if(!createMatches||createMatches.length!==1)throw new Error('Rewards request create clock anchor mismatch');
 source=source.replace(createAnchor,(match)=>`...((s4Clock) => { if (s4Clock === undefined) return {}; if (!globalThis[Symbol.for('tnm.s4.simulated.profile')] || !Number.isSafeInteger(s4Clock)) throw new Error('Rewards clock denied outside isolated profile'); return { created_at: new Date(s4Clock) }; })(globalThis[Symbol.for('tnm.s4.rewards.schedule.now')]), ${match}`);
 const failure="throw new ServiceUnavailableException('Class operation unavailable', { cause: error });";
 if(source.split(failure).length!==2)throw new Error('Rewards diagnostic anchor mismatch');
 source=source.replace(failure, `const s4Message = String(error?.cause?.originalMessage ?? '');
 const s4Constraint = s4Message.match(/constraint "([A-Za-z0-9_]{1,100})"/)?.[1] ?? 'NO_CONSTRAINT_NAME';
 const s4Tag = /immutable/i.test(s4Message) ? 'IMMUTABLE' : /snapshot/i.test(s4Message) ? 'SNAPSHOT' : /overlap/i.test(s4Message) ? 'OVERLAP' : /schedule/i.test(s4Message) ? 'SCHEDULE' : 'OTHER';
 console.error('S4_CLASS_DIAGNOSTIC', typeof code === 'string' && /^[A-Z0-9_]{1,30}$/.test(code) ? code : 'NO_CODE', typeof error?.name === 'string' && /^[A-Za-z][A-Za-z0-9_]{1,64}$/.test(error.name) ? error.name : 'OTHER', /^[A-Z0-9]{5}$/.test(error?.cause?.originalCode ?? '') ? error.cause.originalCode : 'NO_SQLSTATE', s4Constraint, s4Tag);
 ${failure}`);
 return {...result,source};
}});
