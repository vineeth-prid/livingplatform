import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { OccupancyType, OwnershipType, UnitStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

import { ListQueryDto } from '../../../common/dto/list-query.dto';

export class CreateUnitDto {
  @ApiProperty({ example: 'A-1203' })
  @IsString() @MinLength(1) @MaxLength(40)
  unitNumber!: string;

  @ApiPropertyOptional({ example: '3BHK', description: 'Configurable unit type' })
  @IsOptional() @IsString() @MaxLength(40)
  type?: string;

  // Flexible placement — set whichever levels the community's shape uses.
  @ApiPropertyOptional() @IsOptional() @IsString() phaseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() blockId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() floorId?: string;

  @ApiPropertyOptional({ example: 1180 })
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  carpetArea?: number;

  @ApiPropertyOptional({ example: 1450 })
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  builtUpArea?: number;

  @ApiPropertyOptional({ default: 'sqft' })
  @IsOptional() @IsString() @MaxLength(12)
  areaUnit?: string;

  @ApiPropertyOptional({ example: 3 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(0)
  bedrooms?: number;

  @ApiPropertyOptional({ example: 3 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(0)
  bathrooms?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(0)
  parkingSlots?: number;

  @ApiPropertyOptional({ enum: UnitStatus })
  @IsOptional() @IsEnum(UnitStatus)
  status?: UnitStatus;

  @ApiPropertyOptional({ enum: OwnershipType })
  @IsOptional() @IsEnum(OwnershipType)
  ownership?: OwnershipType;

  @ApiPropertyOptional({ enum: OccupancyType, description: 'Standalone properties (P1-06)' })
  @IsOptional() @IsEnum(OccupancyType)
  occupancyType?: OccupancyType;

  /** Every unit has an owner: they are recorded (with a login) when the unit is created. */
  @ApiProperty({ description: 'Owner name — required; the owner is billed for maintenance' })
  @IsString() @MinLength(1) @MaxLength(120) ownerName!: string;

  @ApiProperty({ description: 'Owner mobile — required; becomes their login username' })
  @IsString() @MinLength(6) @MaxLength(40) ownerPhone!: string;

  @ApiPropertyOptional()
  @IsOptional()
  metadata?: Record<string, unknown>;
}

export class UpdateUnitDto extends PartialType(CreateUnitDto) {}

/** One row of a bulk unit upload. Block/floor referenced by name/level — the
 *  service resolves them within the community, creating any that are missing. */
export class BulkUnitRowDto {
  @ApiProperty({ example: 'A-1203' })
  @IsString() @MinLength(1) @MaxLength(40)
  unitNumber!: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) type?: string;
  @ApiPropertyOptional({ description: 'Block name or code (created if missing)' })
  @IsOptional() @IsString() @MaxLength(80) block?: string;
  @ApiPropertyOptional({ description: 'Phase name or code (created if missing)' })
  @IsOptional() @IsString() @MaxLength(80) phase?: string;
  @ApiPropertyOptional({ description: 'Floor level (integer)' })
  @IsOptional() @Type(() => Number) @IsInt() floorLevel?: number;

  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) bedrooms?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) bathrooms?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) parkingSlots?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) builtUpArea?: number;
  @ApiPropertyOptional({ enum: OwnershipType }) @IsOptional() @IsEnum(OwnershipType) ownership?: OwnershipType;
  /**
   * Per-row occupancy status. The importer had no way to state this, so every
   * imported unit landed on the VACANT default — including flats whose owner
   * details were in the same row.
   */
  @ApiPropertyOptional({ enum: UnitStatus }) @IsOptional() @IsEnum(UnitStatus) status?: UnitStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) ownerName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) ownerPhone?: string;
}

export class BulkUnitUploadDto {
  @ApiProperty({ type: [BulkUnitRowDto] })
  @ValidateNested({ each: true }) @Type(() => BulkUnitRowDto) @IsArray()
  rows!: BulkUnitRowDto[];
}

export class QueryUnitDto extends ListQueryDto {
  @ApiPropertyOptional({ enum: UnitStatus })
  @IsOptional() @IsEnum(UnitStatus)
  status?: UnitStatus;

  @ApiPropertyOptional({ enum: OwnershipType })
  @IsOptional() @IsEnum(OwnershipType)
  ownership?: OwnershipType;

  @ApiPropertyOptional() @IsOptional() @IsString() blockId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() floorId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() type?: string;
}
