import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import { jwtVerify, SignJWT, type JWTPayload } from 'jose';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { SessionValidityService } from '../auth/session-validity.service.js';
import { UsersService } from '../users/users.service.js';
import { IdentityService } from './identity.service.js';
import { RegulaVerificationService } from './regula-verification.service.js';
import { RegulaTransportService } from './regula-transport.service.js';
import { bindRequestPrincipal } from '../auth/auth-scope.js';

interface DocumentGrant extends JWTPayload {
  authSub: string;
  sessionId: string;
  verificationId: string;
  challengeNonce: string;
  phase: 'document';
  scope: 'document:start document:upload';
}

const grantIssuer = 'tutornearme-ekyc-upload';
const grantAudience = 'regula-document-upload-proxy';
const grantScope = 'document:start document:upload';
const uuidClaim = (value:unknown):value is string => typeof value==='string' && isUUID(value);
const uuidPath = /^\/api\/v2\/transaction\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

function invalidCredentials(): never {
  throw new UnauthorizedException({ code: 'KYC_UPLOAD_GRANT_INVALID', message: 'Upload authorization is invalid' });
}

@Injectable()
export class EkycUploadGrantService {
  constructor(private readonly config: ConfigService,
    private readonly identity: IdentityService,
    private readonly verification: RegulaVerificationService,
    private readonly transport: RegulaTransportService,
    private readonly sessions: SessionValidityService,
    private readonly users: UsersService) {}

  private secret(name: string): Uint8Array {
    const encoded = this.config.get<string>(name);
    if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
      throw new ServiceUnavailableException({ code: 'KYC_UPLOAD_AUTH_NOT_CONFIGURED', message: 'Upload authorization unavailable' });
    }
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.length !== 32 || bytes.toString('base64') !== encoded) {
      throw new ServiceUnavailableException({ code: 'KYC_UPLOAD_AUTH_NOT_CONFIGURED', message: 'Upload authorization unavailable' });
    }
    return bytes;
  }

  private lifetimeSeconds(): number {
    const raw = this.config.get<string>('EKYC_UPLOAD_GRANT_TTL_SECONDS');
    const ttl = Number(raw);
    if (!raw || !/^\d+$/.test(raw) || !Number.isInteger(ttl) || ttl < 30 || ttl > 600) {
      throw new ServiceUnavailableException({ code: 'KYC_UPLOAD_AUTH_NOT_CONFIGURED', message: 'Upload authorization unavailable' });
    }
    return ttl;
  }

  private signingKey(): Uint8Array {
    const signingKey = this.secret('EKYC_UPLOAD_GRANT_SIGNING_KEY');
    if (timingSafeEqual(signingKey, this.secret('EKYC_PROXY_AUTH_SECRET'))) {
      throw new ServiceUnavailableException({ code: 'KYC_UPLOAD_AUTH_NOT_CONFIGURED', message: 'Upload authorization unavailable' });
    }
    return signingKey;
  }

  private internalKeyMatches(value: string | undefined): boolean {
    const expected = Buffer.from(this.secret('EKYC_PROXY_AUTH_SECRET'));
    if (!value || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return false;
    const supplied = Buffer.from(value, 'base64');
    // Fixed-length digests avoid leaking key-length information to callers.
    return timingSafeEqual(createHash('sha256').update(expected).digest(), createHash('sha256').update(supplied).digest())
      && supplied.length === expected.length;
  }

  uploadOrigin(): string {
    let url: URL;
    try { url = new URL(this.config.get<string>('EKYC_DOCUMENT_UPLOAD_GATEWAY_URL') ?? ''); }
    catch { throw new ServiceUnavailableException({ code: 'KYC_MOBILE_GATEWAY_NOT_CONFIGURED', message: 'Secure upload gateway unavailable' }); }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
      throw new ServiceUnavailableException({ code: 'KYC_MOBILE_GATEWAY_NOT_CONFIGURED', message: 'Secure upload gateway unavailable' });
    }
    return url.origin;
  }

  async issue(principal: AuthPrincipal, verificationId: string, challengeNonce: string, expiresAt: string) {
    if (!isUUID(principal.userId) || !isUUID(principal.authUserId) || !isUUID(principal.sessionId)
      || !Number.isSafeInteger(principal.expiresAt) || !isUUID(verificationId) || !isUUID(challengeNonce)
      || !['learner', 'tutor'].includes(principal.role)) invalidCredentials();
    const serviceUrl = this.uploadOrigin();
    const signingKey = this.signingKey();
    const now = Math.floor(Date.now() / 1000);
    const expiry = Math.min(now + this.lifetimeSeconds(), Math.floor(Date.parse(expiresAt) / 1000), principal.expiresAt);
    if (!Number.isFinite(expiry) || expiry <= now + 1) invalidCredentials();
    const uploadGrant = await new SignJWT({ authSub: principal.authUserId, sessionId: principal.sessionId,
      verificationId: verificationId.toLowerCase(), challengeNonce: challengeNonce.toLowerCase(),
      phase: 'document', scope: grantScope })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(grantIssuer).setAudience(grantAudience).setSubject(principal.userId.toLowerCase())
      .setJti(randomUUID()).setIssuedAt(now).setNotBefore(now).setExpirationTime(expiry)
      .sign(signingKey);
    return { serviceUrl,
      httpHeaders: { Authorization: `Bearer ${uploadGrant}`, 'X-Kyc-Verification-Id': verificationId.toLowerCase() },
      grantExpiresAt: new Date(expiry * 1000).toISOString() };
  }

  async authorize(headers: {
    internalKey?: string; authorization?: string; verificationId?: string; uploadPath?: string; uploadMethod?: string;
  }): Promise<void> {
    if (!this.internalKeyMatches(headers.internalKey)) invalidCredentials();
    const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(headers.authorization ?? '');
    if (!match || match[1]!.length > 8192 || headers.uploadMethod !== 'POST') invalidCredentials();
    const signingKey = this.signingKey();
    let claims: DocumentGrant;
    try {
      const result = await jwtVerify(match[1]!, signingKey, {
        issuer: grantIssuer, audience: grantAudience, algorithms: ['HS256'], clockTolerance: 0,
        typ: 'JWT', requiredClaims: ['sub', 'jti', 'iat', 'nbf', 'exp'], maxTokenAge: 600,
      });
      claims = result.payload as DocumentGrant;
    } catch { return invalidCredentials(); }
    if (!isUUID(String(claims.sub ?? '')) || !isUUID(claims.verificationId)
      || !isUUID(claims.challengeNonce) || !isUUID(claims.authSub) || !isUUID(claims.sessionId)
      || !isUUID(String(claims.jti ?? '')) || claims.phase !== 'document' || claims.scope !== grantScope
      || !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.nbf) || !Number.isSafeInteger(claims.exp)
      || claims.exp! <= claims.iat! || claims.exp! - claims.iat! > 600 || claims.nbf !== claims.iat
      || claims.verificationId !== headers.verificationId?.toLowerCase()) invalidCredentials();

    // The signed subject pins this upload to one V5 account, including after role switches.
    bindRequestPrincipal(await this.sessions.resolveAccountPrincipal(
      { accountId: claims.sub!, authUserId: claims.authSub, sessionId: claims.sessionId }, claims.exp!));
    const account = await this.users.findAccountByAuthUserId(claims.sub!, claims.authSub);
    if (!account || account.id.toLowerCase() !== claims.sub!.toLowerCase()
      || account.status !== 'active' || !['learner', 'tutor'].includes(account.role)) {
      throw new ForbiddenException({ code: 'KYC_UPLOAD_ACCESS_DENIED', message: 'Upload not authorized' });
    }
    const challenge = await this.identity.getVerificationChallenge(claims.sub!);
    if (challenge.verificationId !== claims.verificationId || challenge.challengeNonce !== claims.challengeNonce) {
      throw new ForbiddenException({ code: 'KYC_UPLOAD_SESSION_CHANGED', message: 'Upload session changed' });
    }
    const status = await this.identity.getVerificationStatus(claims.sub!);
    if (status.session?.verificationId !== claims.verificationId || status.session.documentCompleted
      || status.verificationStatus !== 'in_progress') {
      throw new ForbiddenException({ code: 'KYC_UPLOAD_SESSION_CLOSED', message: 'Document capture is closed' });
    }

    if (headers.uploadPath === '/api/v2/transaction/start') return;
    const transactionId = uuidPath.exec(headers.uploadPath ?? '')?.[1]?.toLowerCase();
    if (!transactionId || transactionId === '00000000-0000-0000-0000-000000000000') {
      throw new ForbiddenException({ code: 'KYC_UPLOAD_PATH_FORBIDDEN', message: 'Upload path forbidden' });
    }
    const metadata = await this.transport.request('REGULA_DOCUMENT_URL', `/api/v2/transaction/${transactionId}`);
    const m = metadata !== null && typeof metadata === 'object' && !Array.isArray(metadata)
      ? metadata as Record<string, unknown> : {};
    if (typeof m.transactionId !== 'string' || typeof m.tag !== 'string'
      || m.transactionId.toLowerCase() !== transactionId || m.tag.toLowerCase() !== claims.challengeNonce) {
      throw new ForbiddenException({ code: 'KYC_UPLOAD_TRANSACTION_BINDING_INVALID', message: 'Transaction is not owned by this session' });
    }
    await this.verification.bindTransaction(claims.sub!, claims.verificationId, 'document', transactionId);
  }
  async issueFace(principal: AuthPrincipal, verificationId: string, challengeNonce: string, expiresAt: string) {
    if (!isUUID(principal.userId)||!isUUID(principal.authUserId)||!isUUID(principal.sessionId)||!isUUID(verificationId)||!isUUID(challengeNonce)||!Number.isSafeInteger(principal.expiresAt)||!['learner','tutor'].includes(principal.role)) invalidCredentials();
    const serviceUrl=this.uploadOrigin(),now=Math.floor(Date.now()/1000);
    const expiry=Math.min(now+this.lifetimeSeconds(),Math.floor(Date.parse(expiresAt)/1000),principal.expiresAt);
    if (!Number.isFinite(expiry)||expiry<=now+1) invalidCredentials();
    const token=await new SignJWT({authSub:principal.authUserId,sessionId:principal.sessionId,verificationId:verificationId.toLowerCase(),challengeNonce:challengeNonce.toLowerCase(),phase:'face',scope:'face:start face:upload'})
      .setProtectedHeader({alg:'HS256',typ:'JWT'}).setIssuer(grantIssuer).setAudience('regula-face-upload-proxy')
      .setSubject(principal.userId.toLowerCase()).setJti(randomUUID()).setIssuedAt(now).setNotBefore(now).setExpirationTime(expiry).sign(this.signingKey());
    return {serviceUrl,httpHeaders:{Authorization:'Bearer '+token,'X-Kyc-Verification-Id':verificationId.toLowerCase()},grantExpiresAt:new Date(expiry*1000).toISOString()};
  }
  async authorizeFace(headers:{internalKey?:string;authorization?:string;verificationId?:string;uploadPath?:string;uploadMethod?:string}) {
    if(!this.internalKeyMatches(headers.internalKey)) invalidCredentials();
    const token=/^Bearer ([A-Za-z0-9._~-]+)$/.exec(headers.authorization??'');
    if(!token||token[1]!.length>8192||headers.uploadMethod!=='POST') invalidCredentials();
    if(!['/api/v2/liveness/start','/api/v2/liveness','/api/v2/liveness/video'].includes(headers.uploadPath??'')) throw new ForbiddenException({code:'KYC_UPLOAD_PATH_FORBIDDEN',message:'Face path forbidden'});
    let claims:JWTPayload&Record<string,unknown>;
    try {claims=(await jwtVerify(token[1]!,this.signingKey(),{issuer:grantIssuer,audience:'regula-face-upload-proxy',algorithms:['HS256'],typ:'JWT',requiredClaims:['sub','jti','iat','nbf','exp'],maxTokenAge:600,clockTolerance:0})).payload;}
    catch{return invalidCredentials();}
    if(!uuidClaim(claims.sub)||!uuidClaim(claims.authSub)||!uuidClaim(claims.sessionId)||!uuidClaim(claims.verificationId)||!uuidClaim(claims.challengeNonce)||!uuidClaim(claims.jti)||claims.phase!=='face'||claims.scope!=='face:start face:upload'||!Number.isSafeInteger(claims.iat)||!Number.isSafeInteger(claims.nbf)||!Number.isSafeInteger(claims.exp)||claims.exp!<=claims.iat!||claims.exp!-claims.iat!>600||claims.nbf!==claims.iat||claims.verificationId!==headers.verificationId?.toLowerCase()) invalidCredentials();
    bindRequestPrincipal(await this.sessions.resolveAccountPrincipal(
      {accountId:claims.sub,authUserId:claims.authSub,sessionId:claims.sessionId},claims.exp!));
    const account=await this.users.findAccountByAuthUserId(claims.sub,claims.authSub);
    if(!account||account.id.toLowerCase()!==claims.sub.toLowerCase()||account.status!=='active'||!['learner','tutor'].includes(account.role)) throw new ForbiddenException({code:'KYC_UPLOAD_ACCESS_DENIED',message:'Face access denied'});
    const challenge=await this.identity.getVerificationChallenge(claims.sub);
    if(challenge.verificationId!==claims.verificationId||challenge.challengeNonce!==claims.challengeNonce) throw new ForbiddenException({code:'KYC_UPLOAD_SESSION_CHANGED',message:'Face session changed'});
    await this.verification.captureIntent(claims.sub,claims.verificationId,'face');
  }
}
