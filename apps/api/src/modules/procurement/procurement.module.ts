import { Body, Controller, Get, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireCommunityModule } from '../../common/guards/module-enabled.guard';
import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import { PERMISSIONS as P } from '../rbac/rbac.constants';
import { WorkOrderModule } from '../work-order/work-order.module';
import {
  AcceptQuotationDto,
  CompleteVisitDto,
  DecisionReasonDto,
  EscalateDto,
  ListQuotationsQuery,
  ListVisitsQuery,
  OpsQueueQuery,
  RescheduleVisitDto,
  ReviseQuotationDto,
  ScheduleVisitDto,
  SubmitQuotationDto,
} from './procurement.dto';
import { ProcurementService } from './procurement.service';
import { QuotationDecisionService } from './quotation-decision.service';

type User = AuthenticatedUser;

/** Inspect → quote → decide on a standalone property's pending work (P2). */
@ApiTags('Procurement')
@ApiBearerAuth()
@RequireCommunityModule('procurement')
@Controller('communities/:communityId')
export class ProcurementController {
  constructor(
    private readonly procurement: ProcurementService,
    private readonly decisions: QuotationDecisionService,
  ) {}

  @Post('work-orders/:workOrderId/escalate')
  @RequirePermissions(P.PROCUREMENT_ESCALATE)
  escalate(@Param('communityId') c: string, @Param('workOrderId') wo: string, @Body() dto: EscalateDto, @CurrentUser() u: User) {
    return this.procurement.escalate(c, wo, dto, u);
  }

  @Get('procurement/jobs/:workOrderId')
  @RequirePermissions(P.QUOTATION_READ)
  job(@Param('communityId') c: string, @Param('workOrderId') wo: string, @CurrentUser() u: User) {
    return this.procurement.job(c, wo, u);
  }

  @Get('procurement/approvals')
  @RequirePermissions(P.QUOTATION_APPROVE)
  inbox(@Param('communityId') c: string, @CurrentUser() u: User) {
    return this.decisions.inbox(c, u);
  }

  // ── Site visits ──
  @Post('work-orders/:workOrderId/site-visits')
  @RequirePermissions(P.SITE_VISIT_SCHEDULE)
  schedule(@Param('communityId') c: string, @Param('workOrderId') wo: string, @Body() dto: ScheduleVisitDto, @CurrentUser() u: User) {
    return this.procurement.scheduleVisit(c, wo, dto, u);
  }

  @Get('site-visits')
  @RequirePermissions(P.SITE_VISIT_READ)
  visits(@Param('communityId') c: string, @Query() q: ListVisitsQuery, @CurrentUser() u: User) {
    return this.procurement.listVisits(c, q, u);
  }

  @Post('site-visits/:id/confirm')
  @RequirePermissions(P.SITE_VISIT_UPDATE)
  confirm(@Param('communityId') c: string, @Param('id') id: string, @CurrentUser() u: User) {
    return this.procurement.confirmVisit(c, id, u);
  }

  @Post('site-visits/:id/complete')
  @RequirePermissions(P.SITE_VISIT_UPDATE)
  complete(@Param('communityId') c: string, @Param('id') id: string, @Body() dto: CompleteVisitDto, @CurrentUser() u: User) {
    return this.procurement.completeVisit(c, id, dto, u);
  }

  @Post('site-visits/:id/cancel')
  @RequirePermissions(P.SITE_VISIT_SCHEDULE)
  cancel(@Param('communityId') c: string, @Param('id') id: string, @CurrentUser() u: User) {
    return this.procurement.cancelVisit(c, id, u);
  }

  @Patch('site-visits/:id')
  @RequirePermissions(P.SITE_VISIT_SCHEDULE)
  reschedule(@Param('communityId') c: string, @Param('id') id: string, @Body() dto: RescheduleVisitDto, @CurrentUser() u: User) {
    return this.procurement.rescheduleVisit(c, id, dto.scheduledAt, u);
  }

  // ── Quotations ──
  @Post('work-orders/:workOrderId/quotations')
  @RequirePermissions(P.QUOTATION_SUBMIT)
  submit(@Param('communityId') c: string, @Param('workOrderId') wo: string, @Body() dto: SubmitQuotationDto, @CurrentUser() u: User) {
    return this.procurement.submitQuotation(c, wo, dto, u);
  }

  @Get('quotations')
  @RequirePermissions(P.QUOTATION_READ)
  quotations(@Param('communityId') c: string, @Query() q: ListQuotationsQuery, @CurrentUser() u: User) {
    return this.procurement.listQuotations(c, q, u);
  }

  @Post('quotations/:id/revise')
  @RequirePermissions(P.QUOTATION_SUBMIT)
  revise(@Param('communityId') c: string, @Param('id') id: string, @Body() dto: ReviseQuotationDto, @CurrentUser() u: User) {
    return this.procurement.reviseQuotation(c, id, dto, u);
  }

  @Post('quotations/:id/withdraw')
  @RequirePermissions(P.QUOTATION_SUBMIT)
  withdraw(@Param('communityId') c: string, @Param('id') id: string, @CurrentUser() u: User) {
    return this.procurement.withdrawQuotation(c, id, u);
  }

  // ── Decision ──
  @Post('quotations/:id/accept')
  @RequirePermissions(P.QUOTATION_APPROVE)
  accept(@Param('communityId') c: string, @Param('id') id: string, @Body() dto: AcceptQuotationDto, @CurrentUser() u: User) {
    return this.decisions.accept(c, id, dto, u);
  }

  @Post('work-orders/:workOrderId/quotations/reject-all')
  @RequirePermissions(P.QUOTATION_APPROVE)
  rejectAll(@Param('communityId') c: string, @Param('workOrderId') wo: string, @Body() dto: DecisionReasonDto, @CurrentUser() u: User) {
    return this.decisions.rejectAll(c, wo, dto, u);
  }

  @Post('work-orders/:workOrderId/quotations/requote')
  @RequirePermissions(P.QUOTATION_APPROVE)
  requote(@Param('communityId') c: string, @Param('workOrderId') wo: string, @Body() dto: DecisionReasonDto, @CurrentUser() u: User) {
    return this.decisions.requestRequote(c, wo, dto, u);
  }
}

/** Living's ops desk across every property (P2-03, P2-10). */
@ApiTags('Procurement')
@ApiBearerAuth()
@Controller('admin/operations')
export class OpsDeskController {
  constructor(private readonly procurement: ProcurementService) {}

  @Get('queue')
  @RequirePermissions(P.PROCUREMENT_DISPATCH)
  queue(@Query() q: OpsQueueQuery) {
    return this.procurement.opsQueue(q);
  }
}

@Module({
  imports: [WorkOrderModule],
  controllers: [ProcurementController, OpsDeskController],
  providers: [ProcurementService, QuotationDecisionService],
})
export class ProcurementModule {}
