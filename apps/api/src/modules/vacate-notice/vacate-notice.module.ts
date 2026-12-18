import { Body, Controller, Get, Module, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import { PERMISSIONS } from '../rbac/rbac.constants';
import { VacateNoticeService } from './vacate-notice.service';

class RaiseVacateNoticeDto {
  @ApiProperty({ type: String, format: 'date-time' })
  @Type(() => Date) @IsDate()
  intendedMoveOutDate!: Date;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}

class ListVacateNoticesQuery {
  @ApiPropertyOptional({ enum: ['OPEN', 'WITHDRAWN'] })
  @IsOptional() @IsIn(['OPEN', 'WITHDRAWN'])
  status?: 'OPEN' | 'WITHDRAWN';
}

@ApiTags('Vacate notices')
@ApiBearerAuth()
@Controller('communities/:communityId/vacate-notices')
export class VacateNoticeController {
  constructor(private readonly notices: VacateNoticeService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.VACATE_NOTICE_CREATE)
  raise(
    @Param('communityId') communityId: string,
    @Body() dto: RaiseVacateNoticeDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.notices.raise(communityId, dto, user);
  }

  @Get()
  @RequirePermissions(PERMISSIONS.VACATE_NOTICE_READ)
  list(@Param('communityId') communityId: string, @Query() query: ListVacateNoticesQuery) {
    return this.notices.list(communityId, query.status);
  }

  @Get('mine')
  @RequirePermissions(PERMISSIONS.VACATE_NOTICE_CREATE)
  mine(@Param('communityId') communityId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.notices.mine(communityId, user);
  }

  @Post(':id/withdraw')
  @RequirePermissions(PERMISSIONS.VACATE_NOTICE_CREATE)
  withdraw(
    @Param('communityId') communityId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.notices.withdraw(communityId, id, user);
  }
}

/** Standalone P1-08: an occupant's notice to vacate. */
@Module({
  controllers: [VacateNoticeController],
  providers: [VacateNoticeService],
})
export class VacateNoticeModule {}
