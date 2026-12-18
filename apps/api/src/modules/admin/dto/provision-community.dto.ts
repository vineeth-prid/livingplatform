import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CommunityType } from '@prisma/client';
import {
  IsEmail, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength,
} from 'class-validator';

/**
 * Platform-Admin provisioning: create a community (its own tenant, under the
 * hood) AND its Association Admin in one atomic operation. The association then
 * signs in and builds the community out (blocks, units, villas, amenities…).
 */
export class ProvisionCommunityDto {
  // ── Community ──
  @ApiProperty({ example: 'The Arbour' })
  @IsString() @MinLength(2) @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'ARB', description: 'Short admin code' })
  @IsString() @MinLength(2) @MaxLength(32)
  code!: string;

  @ApiProperty({ enum: CommunityType, default: CommunityType.APARTMENT })
  @IsEnum(CommunityType)
  type!: CommunityType;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) city?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) state?: string;

  // ── Association Admin (the customer who will run this community) ──
  @ApiProperty({ example: 'admin@thearbour.com' })
  @IsEmail()
  adminEmail!: string;

  // The admin account is the community's own login, so it defaults to the
  // community's name ("Skyline Admin") rather than a person's.
  @ApiPropertyOptional({ example: 'Skyline' })
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80)
  adminFirstName?: string;

  @ApiPropertyOptional({ example: 'Admin' })
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80)
  adminLastName?: string;
}

/**
 * Platform-Admin provisioning of a STANDALONE property (P1-01): one building,
 * one owner. The owner signs in with their mobile number. A number that
 * already owns a property adds this one to the same portfolio (P1-03).
 */
export class ProvisionPropertyDto {
  @ApiProperty({ example: 'Sai Residency' })
  @IsString() @MinLength(2) @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'SAI', description: 'Short admin code' })
  @IsString() @MinLength(2) @MaxLength(32)
  code!: string;

  @ApiPropertyOptional({ enum: CommunityType, default: CommunityType.APARTMENT })
  @IsOptional() @IsEnum(CommunityType)
  type?: CommunityType;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) addressLine1?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) city?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) state?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(12) pincode?: string;

  // ── Owner ──
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(80) ownerFirstName!: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(80) ownerLastName!: string;
  @ApiProperty({ example: '9876543210', description: 'Becomes the login username' })
  @IsString() @MinLength(10) @MaxLength(20)
  ownerPhone!: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() ownerEmail?: string;

  // ── Optional floor and unit generator ──
  @ApiPropertyOptional({ description: 'Number of floors to create', example: 4 })
  @IsOptional() @IsInt() @Min(1) @Max(100)
  floors?: number;

  @ApiPropertyOptional({ description: 'Units on each floor', example: 2 })
  @IsOptional() @IsInt() @Min(1) @Max(50)
  unitsPerFloor?: number;

  @ApiPropertyOptional({ description: 'Lowest floor: 0 = ground (G01…), 1 = first (101…)', default: 1 })
  @IsOptional() @IsInt() @Min(0) @Max(1)
  startFloor?: number;

  @ApiPropertyOptional({ description: 'Prefix for every unit number, e.g. "A-"' })
  @IsOptional() @IsString() @MaxLength(8)
  unitPrefix?: string;
}
