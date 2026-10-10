import { IsIn } from 'class-validator';
import { PageQueryDto } from '../common/read-api.js';

export class NotificationsQueryDto extends PageQueryDto {
  @IsIn(['all', 'read', 'unread'])
  status: 'all' | 'read' | 'unread' = 'all';

  @IsIn(['created_at'])
  sort = 'created_at';
}
