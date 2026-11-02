import { Module } from '@nestjs/common';

import { UsersService } from './users.service.js';
import { UsersController } from './users.controller.js';
import { AvatarsController } from './avatars.controller.js';
import { AvatarsService } from './avatars.service.js';

@Module({
  controllers: [UsersController, AvatarsController],
  providers: [UsersService, AvatarsService],
  exports: [UsersService],
})
export class UsersModule {}
