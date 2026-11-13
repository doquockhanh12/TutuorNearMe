import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { describe,expect,it,vi } from 'vitest';
import { authRequestScope } from '../auth/auth-scope.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AttendanceCaptureService } from './attendance-capture.service.js';

describe('Attendance V5 request-session transaction boundary (isolated DB adapter)',()=>{
  function fixture(revoked=false){
    const actor:AuthPrincipal={userId:randomUUID(),authUserId:randomUUID(),sessionId:randomUUID(),role:'tutor',
      expiresAt:Math.floor(Date.now()/1000)+300,grantId:randomUUID(),context:randomUUID(),loginMethod:'phone_password',
      credentialRevision:'2',grantRevision:'3'};
    const lesson=randomUUID(),capture=randomUUID(),nonce=randomUUID();
    const tx={$executeRaw:vi.fn(),$queryRaw:vi.fn(async(parts:TemplateStringsArray)=>{
      const sql=parts.join('?');
      if(sql.includes('auth_v5_session_lookup'))return revoked?[]:[{account_id:actor.userId,auth_user_id:actor.authUserId,
        grant_id:actor.grantId,method:actor.loginMethod,context_id:actor.context,credential_revision:'2',grant_revision:'3'}];
      if(sql.includes('attendance_capture_command'))return[{data:{captureId:capture,lessonId:lesson,evidenceId:randomUUID(),eventType:'check_in',
        expiresAt:new Date(Date.now()+300000).toISOString(),state:'completed',attemptCount:1,gpsReady:true,geofencePassed:true,gpsAttempts:[]}}];
      return[{id:actor.userId}];
    })};
    const prisma={$transaction:vi.fn(async(work:(arg:typeof tx)=>unknown)=>work(tx))};
    return{actor,lesson,capture,nonce,tx,service:new AttendanceCaptureService(prisma as unknown as PrismaService,new ConfigService())};
  }
  it('locks the complete participant set in UUID order before revalidating the actor and invoking attendance SQL',async()=>{
    const h=fixture();
    await authRequestScope.run({principal:h.actor},()=>h.service.status(h.actor,h.lesson,h.capture,h.nonce));
    const statements=h.tx.$queryRaw.mock.calls.map(([parts])=>parts.join('?'));
    expect(statements[0]).toContain('l.learner_id');
    expect(statements[0]).toContain('ORDER BY u.id FOR UPDATE OF u');
    expect(statements[1]).toContain('public.users');
    expect(statements[2]).toContain('auth_v5_session_lookup');
    expect(statements[3]).toContain('attendance_capture_command');
  });
  it('does not mutate attendance when logout, credential change or grant revocation invalidated the in-flight request',async()=>{
    const h=fixture(true);
    await expect(authRequestScope.run({principal:h.actor},()=>h.service.status(h.actor,h.lesson,h.capture,h.nonce)))
      .rejects.toMatchObject({status:401,response:{code:'AUTH_SESSION_INVALID'}});
    expect(h.tx.$queryRaw.mock.calls.some(([parts])=>parts.join('?').includes('attendance_capture_command'))).toBe(false);
  });
});
