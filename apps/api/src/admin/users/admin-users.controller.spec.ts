import { Test, type TestingModule } from '@nestjs/testing';
import { AdminUsersController } from './admin-users.controller.js';
import { AdminUsersService } from './admin-users.service.js';
import { AdminDataService } from '../admin-data.service.js';

describe('AdminUsersController', () => {
  let controller: AdminUsersController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminUsersController],
      providers: [{provide:AdminDataService,useValue:{history:vi.fn()}},{ provide: AdminUsersService, useValue: {
        getUsers: vi.fn(),
        getUserDetails: vi.fn(),
        updateUserStatus: vi.fn(),
      } }],
    }).compile();

    controller = module.get(AdminUsersController);
  });

  it('is registered with its service dependency', () => {
    expect(controller).toBeDefined();
  });
});
