import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { QuotationLineKind, QuotationStatus, SiteVisitStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsDate,
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  Max,
  ValidateNested,
} from 'class-validator';

export class EscalateDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}

export class ScheduleVisitDto {
  @ApiProperty() @IsString() @MinLength(1)
  vendorId!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  @Type(() => Date) @IsDate()
  scheduledAt!: Date;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
  notes?: string;
}

export class RescheduleVisitDto {
  @ApiProperty({ type: String, format: 'date-time' })
  @Type(() => Date) @IsDate()
  scheduledAt!: Date;
}

export class CompleteVisitDto {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(2000)
  findings!: string;
}

export class ListVisitsQuery {
  @ApiPropertyOptional({ enum: SiteVisitStatus }) @IsOptional() @IsEnum(SiteVisitStatus)
  status?: SiteVisitStatus;

  @ApiPropertyOptional() @IsOptional() @IsString()
  workOrderId?: string;
}

export class QuotationLineDto {
  @ApiProperty({ enum: QuotationLineKind }) @IsEnum(QuotationLineKind)
  kind!: QuotationLineKind;

  @ApiProperty() @IsString() @MinLength(1) @MaxLength(300)
  description!: string;

  @ApiProperty() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(100000)
  qty!: number;

  @ApiProperty() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000000)
  unitPrice!: number;

  @ApiPropertyOptional({ description: 'Percent, e.g. 18' })
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(50)
  taxRate?: number;
}

export class SubmitQuotationDto {
  @ApiPropertyOptional({ description: 'Ops desk quoting on a vendor’s behalf; a vendor quotes as themselves.' })
  @IsOptional() @IsString()
  vendorId?: string;

  @ApiProperty({ type: String, format: 'date-time' })
  @Type(() => Date) @IsDate()
  validUntil!: Date;

  @ApiProperty({ type: [QuotationLineDto] })
  @ValidateNested({ each: true }) @Type(() => QuotationLineDto)
  @ArrayMinSize(1) @ArrayMaxSize(50)
  lines!: QuotationLineDto[];

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;
}

export class ReviseQuotationDto {
  @ApiProperty({ type: String, format: 'date-time' })
  @Type(() => Date) @IsDate()
  validUntil!: Date;

  @ApiProperty({ type: [QuotationLineDto] })
  @ValidateNested({ each: true }) @Type(() => QuotationLineDto)
  @ArrayMinSize(1) @ArrayMaxSize(50)
  lines!: QuotationLineDto[];

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;
}

export class ListQuotationsQuery {
  @ApiPropertyOptional({ enum: QuotationStatus }) @IsOptional() @IsEnum(QuotationStatus)
  status?: QuotationStatus;

  @ApiPropertyOptional() @IsOptional() @IsString()
  workOrderId?: string;
}

export class AcceptQuotationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
  remarks?: string;
}

export class DecisionReasonDto {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(500)
  reason!: string;
}

export class OpsQueueQuery {
  @ApiPropertyOptional({ enum: ['escalated', 'inspections', 'awaiting-quotes', 'awaiting-owner'] })
  @IsOptional() @IsIn(['escalated', 'inspections', 'awaiting-quotes', 'awaiting-owner'])
  tab?: 'escalated' | 'inspections' | 'awaiting-quotes' | 'awaiting-owner';
}
