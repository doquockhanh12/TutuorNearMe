import { Controller, Get, Header, Headers, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator.js';
import { EkycUploadGrantService } from './ekyc-upload-grant.service.js';

// This route is NOT a public API. @Public skips user JWT authentication only;
// the independent proxy-to-NestJS secret is mandatory, and network ACLs restrict callers.
@ApiExcludeController()
@Public()
@Controller('internal/ekyc/upload')
export class EkycUploadAuthController {
  constructor(private readonly grants: EkycUploadGrantService) {}

  @Get('authorize')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'no-store')
  async authorize(
    @Headers('x-ekyc-internal-key') internalKey?: string,
    @Headers('authorization') authorization?: string,
    @Headers('x-kyc-verification-id') verificationId?: string,
    @Headers('x-upload-path') uploadPath?: string,
    @Headers('x-upload-method') uploadMethod?: string,
  ) {
    await this.grants.authorize({ internalKey, authorization, verificationId, uploadPath, uploadMethod });
  }
  @Get('face/authorize')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control','no-store')
  async authorizeFace(@Headers('x-ekyc-internal-key') internalKey?:string,@Headers('authorization') authorization?:string,
    @Headers('x-kyc-verification-id') verificationId?:string,@Headers('x-upload-path') uploadPath?:string,
    @Headers('x-upload-method') uploadMethod?:string){
    await this.grants.authorizeFace({internalKey,authorization,verificationId,uploadPath,uploadMethod});
  }
}
