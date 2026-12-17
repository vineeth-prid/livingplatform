import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsHexColor,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { WorkBillingMode } from '@prisma/client';

/** Fonts the apps bundle (self-hosted) — a theme can only pick one of these. */
export const THEME_FONTS = ['geist', 'lexend'] as const;
const WEIGHTS = [300, 400, 500, 600, 700, 800];

/** A community's app theme. Every field optional; a missing one keeps Living's. */
export class CommunityThemeDto {
  @ApiPropertyOptional({ example: '#012B45' }) @IsOptional() @IsHexColor() primary?: string;
  @ApiPropertyOptional({ example: '#2BB5E8' }) @IsOptional() @IsHexColor() secondary?: string;
  @ApiPropertyOptional({ example: '#E3262F' }) @IsOptional() @IsHexColor() accent?: string;
  @ApiPropertyOptional({ example: '#F7F9FB' }) @IsOptional() @IsHexColor() background?: string;
  @ApiPropertyOptional({ example: '#FFFFFF' }) @IsOptional() @IsHexColor() surface?: string;
  @ApiPropertyOptional({ example: '#0B1F2C' }) @IsOptional() @IsHexColor() textPrimary?: string;
  @ApiPropertyOptional({ example: '#5A6B78' }) @IsOptional() @IsHexColor() textSecondary?: string;
  @ApiPropertyOptional({ enum: THEME_FONTS }) @IsOptional() @IsIn(THEME_FONTS) fontFamily?: (typeof THEME_FONTS)[number];
  @ApiPropertyOptional({ enum: WEIGHTS }) @IsOptional() @IsIn(WEIGHTS) headingWeight?: number;
  @ApiPropertyOptional({ enum: WEIGHTS }) @IsOptional() @IsIn(WEIGHTS) bodyWeight?: number;
}

/** One slide in the resident home hero carousel. */
export class HomeBannerDto {
  @ApiProperty({ description: 'Stable id — used as the React key and for ordering' })
  @IsString() @MaxLength(64)
  id!: string;

  @ApiProperty()
  @IsString() @MaxLength(120)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(200)
  subtitle?: string;

  @ApiPropertyOptional({ description: 'Storage key resolved through StorageService — never a raw URL' })
  @IsOptional() @IsString() @MaxLength(300)
  imageKey?: string;

  @ApiPropertyOptional({ description: 'In-app route the slide opens, e.g. /services' })
  @IsOptional() @IsString() @MaxLength(300)
  actionUrl?: string;

  @ApiPropertyOptional({ enum: ['announcement', 'ad'], default: 'ad' })
  @IsOptional() @IsIn(['announcement', 'ad'])
  kind?: 'announcement' | 'ad';

  @ApiPropertyOptional()
  @IsOptional() @IsInt()
  sortOrder?: number;
}

/**
 * Community settings are a single upsertable document. Structured config lives
 * in JSON columns; a few typed toggles/colors the UI binds directly.
 */
export class UpdateCommunitySettingsDto {
  @ApiPropertyOptional({ description: '{ mon: { open, close, closed }, … }' })
  @IsOptional()
  workingHours?: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Scheduled maintenance windows' })
  @IsOptional()
  maintenanceWindows?: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Support desks / helplines' })
  @IsOptional()
  supportContacts?: Record<string, unknown>;

  @ApiPropertyOptional({ example: '#234B39' })
  @IsOptional() @IsString() @IsHexColor()
  primaryColor?: string;

  @ApiPropertyOptional({ example: '#B96A43' })
  @IsOptional() @IsString() @IsHexColor()
  secondaryColor?: string;

  @ApiPropertyOptional({ type: CommunityThemeDto, nullable: true, description: 'App theme; null restores the Living theme' })
  @IsOptional() @ValidateNested() @Type(() => CommunityThemeDto)
  theme?: CommunityThemeDto | null;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() emailEnabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() smsEnabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() whatsappEnabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() pushEnabled?: boolean;

  // ── Module toggles ──
  @ApiPropertyOptional({
    description:
      'Whether Living collects maintenance charges for this community. OFF disables ' +
      'invoice generation, maintenance payments and every maintenance surface.',
  })
  @IsOptional() @IsBoolean() maintenanceBillingEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Whether residents can browse and buy Service Packages.' })
  @IsOptional() @IsBoolean() servicePackagesEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Master switch for the whole Services section. Each service keeps its own ON/OFF.' })
  @IsOptional() @IsBoolean() servicesEnabled?: boolean;

  // ── Gate Management (Sprint 13) ──
  @ApiPropertyOptional({
    description:
      'Master switch for Gate Management. OFF stops delivery entries and gate notifications; ' +
      'existing entries and their history are kept.',
  })
  @IsOptional() @IsBoolean() gateManagementEnabled?: boolean;

  @ApiPropertyOptional({
    description: 'Whether a gate entry waits for the resident to Approve or Reject.',
  })
  @IsOptional() @IsBoolean() gateApprovalEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Send gate notifications as Web Push.' })
  @IsOptional() @IsBoolean() gatePushEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Also send gate notifications over WhatsApp.' })
  @IsOptional() @IsBoolean() gateWhatsappEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Also send gate notifications by email.' })
  @IsOptional() @IsBoolean() gateEmailEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Play a chime and vibrate for the resident gate popup.' })
  @IsOptional() @IsBoolean() gateSoundEnabled?: boolean;

  // ── Standalone Property (P0-04) ──
  @ApiPropertyOptional({ description: 'Amenities and bookings. OFF hides them and their routes return 404.' })
  @IsOptional() @IsBoolean() amenitiesEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Site inspection and quotations around a pending work order.' })
  @IsOptional() @IsBoolean() procurementEnabled?: boolean;

  @ApiPropertyOptional({
    description: 'A quotation at or under this total may be accepted by the property manager. Null = owner decides all.',
    nullable: true,
  })
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(9_999_999_999)
  ownerApprovalLimit?: number | null;

  @ApiPropertyOptional({ enum: WorkBillingMode, description: 'Only VENDOR_DIRECT is supported.' })
  @IsOptional() @IsIn([WorkBillingMode.VENDOR_DIRECT])
  billingMode?: WorkBillingMode;

  @ApiPropertyOptional({
    description:
      'Rotating hero banners on the resident home. Each: { id, title, subtitle?, ' +
      'imageKey?, actionUrl?, kind: "announcement" | "ad", sortOrder? }.',
    type: 'array',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => HomeBannerDto)
  homeBanners?: HomeBannerDto[];

  @ApiPropertyOptional({ description: 'Pet policy (structured)' })
  @IsOptional()
  petPolicy?: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Parking policy (structured)' })
  @IsOptional()
  parkingPolicy?: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Escape hatch for tenant-specific settings' })
  @IsOptional()
  customSettings?: Record<string, unknown>;
}
