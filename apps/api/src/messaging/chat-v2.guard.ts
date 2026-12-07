import { CanActivate, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class ChatV2Guard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(): boolean {
    if (this.config.get<string>('CHAT_V2_ENABLED') === 'true') return true;
    throw new ForbiddenException({
      code: 'CHAT_V2_DEFERRED',
      message: 'Messaging is reserved for a later release',
    });
  }
}
