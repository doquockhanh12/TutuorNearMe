import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { CurrentUser, NoQueryDto, PageQueryDto } from '../../common/read-api.js';
import { AdminDataService } from '../admin-data.service.js';
import { AdminUsersService } from './admin-users.service.js';
import { AdminUsersQueryDto } from './dto/admin-users-query.dto.js';
import { UpdateUserStatusDto } from './dto/update-user-status.dto.js';

@Controller('admin/users')
@Roles('admin')
export class AdminUsersController {
  constructor(private readonly adminUsersService: AdminUsersService, private readonly data:AdminDataService) {}

  @Get(':id/history') @Header('Cache-Control','private, no-store')
  async history(@CurrentUser() actor:AuthPrincipal,@Param('id',new ParseUUIDPipe()) id:string,@Query() query:PageQueryDto){
    await this.adminUsersService.getUserDetails(id);
    return this.data.history(actor,'users',id,query);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  getUsers(@Query() query: AdminUsersQueryDto) {
    return this.adminUsersService.getUsers(query);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  getUserDetails(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() _query: NoQueryDto,
  ) {
    return this.adminUsersService.getUserDetails(id);
  }

  // Suspends/reactivates Learner/Tutor only; Admin management belongs to Super Admin.
  @Patch(':id/status')
  @Header('Cache-Control', 'private, no-store')
  updateUserStatus(
    @CurrentUser() admin: AuthPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() updateStatusDto: UpdateUserStatusDto,
    @Query() _query: NoQueryDto,
  ) {
    return this.adminUsersService.updateUserStatus(admin, id, updateStatusDto);
  }
}
