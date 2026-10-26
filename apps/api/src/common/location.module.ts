import { Module } from '@nestjs/common';
import { HereLocationService } from './here-location.service.js';
import { MarketplaceDistanceService } from './marketplace-distance.service.js';
@Module({
  providers: [HereLocationService, MarketplaceDistanceService],
  exports: [HereLocationService, MarketplaceDistanceService],
})
export class LocationModule {}
