import { Module } from '@nestjs/common';
import { AdminUsersController } from './users/admin-users.controller.js';
import { AdminUsersService } from './users/admin-users.service.js';
import { AdminTutorsController } from './tutors/admin-tutors.controller.js';
import { AdminTutorsService } from './tutors/admin-tutors.service.js';
import { AdminIdentityController } from './identity/admin-identity.controller.js';
import { AdminIdentityService } from './identity/admin-identity.service.js';
import { AdminReportsController } from './reports/admin-reports.controller.js';
import { AdminReportsService } from './reports/admin-reports.service.js';
import { AdminFinanceController } from './finance/admin-finance.controller.js';
import { AdminFinanceService } from './finance/admin-finance.service.js';
import { AdminDashboardController } from './dashboard/admin-dashboard.controller.js';
import { AdminDashboardService } from './dashboard/admin-dashboard.service.js';
import { AdminDataService } from './admin-data.service.js';
import { AdminRecordsController } from './admin-records.controller.js';
import { AdminRecordsService } from './admin-records.service.js';
import { IdentityModule } from '../identity/identity.module.js';

@Module({
  imports: [IdentityModule],
  controllers: [
    AdminRecordsController,
    AdminUsersController,
    AdminTutorsController,
    AdminIdentityController,
    AdminReportsController,
    AdminFinanceController,
    AdminDashboardController,
  ],
  providers: [
    AdminDataService,
    AdminRecordsService,
    AdminUsersService,
    AdminTutorsService,
    AdminIdentityService,
    AdminReportsService,
    AdminFinanceService,
    AdminDashboardService,
  ],
})
export class AdminModule {}
