import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { NoQueryDto } from '../common/read-api.js';
import { AccountSessionService } from './account-session.service.js';
import { AuthCookieService } from './auth-cookie.service.js';
import { AuthFlowService } from './auth-flow.service.js';
import { AuthTransportService } from './auth-transport.service.js';
import { NativeAuth, OptionalLinkAuth } from './native-auth.decorator.js';
import { Public } from './public.decorator.js';
import { Roles } from './roles.decorator.js';
import type { AuthenticatedRequest } from './supabase-auth.guard.js';
import {
  AuthCompleteDto,
  AuthContactAddDto,
  AuthContactRemoveDto,
  AuthCreateAccountDto,
  AuthCreateRoleFromSelectionDto,
  AuthFlowParamDto,
  AuthLoginDto,
  AuthMethodLinkDto,
  AuthMethodParamDto,
  AuthOperationDto,
  AuthPhoneDto,
  AuthPrimaryConsentDto,
  AuthPrimaryStartDto,
  AuthPrimaryVerifyDto,
  AuthProofDto,
  AuthProviderCallbackDto,
  AuthProviderParamDto,
  AuthProviderStartDto,
  AuthRefreshDto,
  AuthSelectAccountDto,
  AuthSignupDto,
  AuthSwitchDto,
} from './dto/auth-v5.dto.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly sessions: AccountSessionService,
    private readonly flows: AuthFlowService,
    private readonly cookies: AuthCookieService,
    private readonly transport: AuthTransportService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('csrf')
  getAnonymousCsrf(
    @Res({ passthrough: true }) response: Response,
    @Req() request: AuthenticatedRequest,
  ) {
    return {
      csrfToken: this.cookies.bootstrapCsrf(
        response,
        { kind: 'anonymous' },
        request.cookies,
      ),
    };
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('csrf/session')
  getSessionCsrf(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const principal = this.transport.principal(request);
    return {
      csrfToken: this.cookies.bootstrapCsrf(
        response,
        { kind: 'authenticated', sessionId: principal.sessionId },
        request.cookies,
      ),
    };
  }

  @Public()
  @NativeAuth()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() input: AuthLoginDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const native = this.transport.native(request);
    if (request.get('authorization') !== undefined)
      throw new UnauthorizedException({
        code: 'AUTH_MIXED_CREDENTIALS',
        message: 'Use explicit login credentials',
      });
    const staff = input.role === 'admin' || input.role === 'super_admin';
    if (!native && !staff) {
      const selection = await this.flows.webPasswordLogin(input, this.transport.client(request));
      if (selection) return this.transport.flow(selection, request, response);
    }
    const result = await this.sessions.login(input, !native);
    if (result.state !== 'authenticated') {
      response.setHeader('Cache-Control', 'no-store');
      return result;
    }
    try {
      await this.sessions.authenticate(
        result.tokens.accessToken,
        result.context,
      );
      return this.transport.session(result, request, response);
    } catch (error) {
      this.cookies.clearSession(response);
      // A fresh V5 session must not survive an unsuccessful login response.
      try {
        await this.sessions.revokeIssued(result);
      } catch (cleanup) {
        throw new ServiceUnavailableException(
          {
            code: 'AUTH_LOGIN_CLEANUP_UNCONFIRMED',
            message: 'Login could not be completed safely',
          },
          {
            cause: new AggregateError(
              [error, cleanup],
              'Application session cleanup unconfirmed',
            ),
          },
        );
      }
      throw error;
    }
  }

  @Public()
  @NativeAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() input: AuthRefreshDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.sessions.refresh(
      this.transport.refreshToken(request, input),
      input.operationId,
      this.transport.expected(request, true),
    );
    return this.transport.session(result, request, response);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Body() _body: NoQueryDto = {},
  ) {
    await this.sessions.revoke(this.transport.claims(request));
    this.cookies.clearSession(response);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  async logoutAll(
    @Body() input: AuthOperationDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.sessions.revoke(
      this.transport.claims(request),
      true,
      input.operationId,
    );
    this.cookies.clearSession(response);
    return { state: 'signed_out', operationId: input.operationId };
  }

  @Get('me')
  getMe(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const principal = this.transport.principal(request);
    response.setHeader('Cache-Control', 'no-store');
    return {
      user: { id: principal.userId, role: principal.role },
      context: { accountId: principal.userId, context: principal.context },
      ...(principal.accessScope ? { accessScope: principal.accessScope } : {}),
    };
  }

  @Get('restrictions')
  @Roles('learner', 'tutor')
  disciplineHistory(@Req() request: AuthenticatedRequest, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'private, no-store');
    return this.sessions.disciplineHistory(this.transport.principal(request));
  }

  @Get('accounts')
  async accounts(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return this.flows.accounts(this.transport.principal(request));
  }

  @Post('accounts')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  createAccount(
    @Body() input: AuthCreateAccountDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.createAccount(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Post('account/switch')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async switchAccount(
    @Body() input: AuthSwitchDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.sessions.switchAccount(
      this.transport.claims(request),
      input.accountId,
      input.password,
      input.operationId,
    );
    return this.transport.session(result, request, response);
  }

  @Public()
  @NativeAuth()
  @Post('signup')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  signup(
    @Body() input: AuthSignupDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.signup(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Public()
  @NativeAuth()
  @Post('signup/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  verify(
    @Body() input: AuthProofDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.verify(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Public()
  @NativeAuth()
  @Post('signup/phone')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  setPhone(
    @Body() input: AuthPhoneDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.setPhone(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Public()
  @NativeAuth()
  @Post('signup/complete')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  complete(
    @Body() input: AuthCompleteDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.complete(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Public()
  @Get('flows/:id')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  getFlow(
    @Param() params: AuthFlowParamDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.getFlow(
        params.id,
        this.transport.client(request, { flowId: params.id }),
      ),
      request,
      response,
    );
  }

  @Public()
  @NativeAuth()
  @OptionalLinkAuth()
  @Post('providers/:provider/start')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  providerStart(
    @Param() params: AuthProviderParamDto,
    @Body() input: AuthProviderStartDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const client = this.transport.client(request, input);
    if (input.channel && input.channel !== (client.native ? 'native' : 'web'))
      throw new UnauthorizedException({
        code: 'AUTH_CHANNEL_INVALID',
        message: 'Invalid authentication channel',
      });
    return this.transport.flow(
      this.flows.providerStart(params.provider, input, client),
      request,
      response,
    );
  }

  @Public()
  @NativeAuth()
  @Post('providers/callback')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  providerCallback(
    @Body() input: AuthProviderCallbackDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.providerCallback(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Public()
  @NativeAuth()
  @Post('account/select')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  selectAccount(
    @Body() input: AuthSelectAccountDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.selectAccount(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Public()
  @Post('account/select/create-role')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  createRoleFromSelection(
    @Body() input: AuthCreateRoleFromSelectionDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.createRoleFromSelection(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Get('methods')
  methods(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return this.flows.methods(this.transport.principal(request));
  }

  @Post('methods/:method/link')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  linkMethod(
    @Param() params: AuthMethodParamDto,
    @Body() input: AuthMethodLinkDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.linkMethod(
        params.method,
        input,
        this.transport.client(request, input),
      ),
      request,
      response,
    );
  }

  @Delete('methods/:method')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  unlinkMethod(
    @Param() params: AuthMethodParamDto,
    @Body() input: AuthOperationDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.unlinkMethod(
        params.method,
        input,
        this.transport.principal(request),
      ),
      request,
      response,
    );
  }

  @Post('contacts')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  contactsAdd(
    @Body() input: AuthContactAddDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.contactsAdd(input, this.transport.principal(request)),
      request,
      response,
    );
  }

  @Delete('contacts')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  contactsRemove(
    @Body() input: AuthContactRemoveDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.contactsRemove(input, this.transport.principal(request)),
      request,
      response,
    );
  }

  @Post('primary/start')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  primaryStart(
    @Body() input: AuthPrimaryStartDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.primaryStart(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Post('primary/consent')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  primaryConsent(
    @Body() input: AuthPrimaryConsentDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.primaryConsent(input, this.transport.client(request, input)),
      request,
      response,
    );
  }

  @Public()
  @NativeAuth()
  @Post('primary/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  primaryVerify(
    @Body() input: AuthPrimaryVerifyDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.transport.flow(
      this.flows.primaryVerify(input, this.transport.client(request, input)),
      request,
      response,
    );
  }
}
