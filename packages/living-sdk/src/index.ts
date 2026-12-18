export { LivingClient, createLivingClient, type LivingClientConfig } from './client';
export { HttpClient, type HttpClientOptions } from './http';
export { LivingApiError } from './errors';
export {
  createLocalStorageTokenStore,
  createMemoryTokenStore,
  decodeAccessToken,
  type TokenStore,
  type StoredTokens,
} from './token-store';
export { AuthResource } from './resources/auth';
export { CommunityResource, type CommunityBranding, type CommunityFeatures, type VacateNotice } from './resources/community';
export {
  PeopleResource,
  type OwnedUnit,
  type UnitOwner,
  type OwnershipGapReport,
} from './resources/people';
export { TicketResource } from './resources/tickets';
export { ServiceRequestResource } from './resources/service-requests';
export { WorkOrderResource } from './resources/work-orders';
export { AssetResource, AssetCategoryResource } from './resources/assets';
export { MaintenanceResource } from './resources/maintenance';
export { AmcResource } from './resources/amc';
export {
  VisitorsResource, BookingsResource, AnnouncementsResource, AmenitiesResource, DocumentsResource,
} from './resources/community-ops';
export {
  PlatformResource,
  type ProvisionCommunityInput,
  type ProvisionPropertyInput,
  type ProvisionPropertyResult,
  type ProvisionCommunityResult,
  type CommunityAdminAccount,
  type CommunityRevenueRow,
} from './resources/platform';
export { CatalogResource, type CatalogKind, type CatalogOption } from './resources/catalog';
export {
  NotificationsResource, EmailAdminResource, WhatsAppAdminResource,
  NotificationPreferencesResource,
  type EmailProviderName, type NotificationChannelName, type EmailProviderInfo,
  type ChannelHealth, type ChannelInfo, type TestResult,
  type NotificationStatistics, type NotificationDeliveryRow,
  type WhatsAppSession, type WhatsAppSessionStatus, type WhatsAppSettings,
  type NotificationEventKey, type NotificationPreference,
  type CommunityNotificationTemplate,
  type NotificationTemplateDefaults,
  type NotificationTemplatePreview,
} from './resources/notifications';
export {
  PaymentConfigResource, PaymentsResource, BillingResource,
  type PaymentPurpose, type PaymentGatewayMode, type PaymentStatus,
  type BillingCycle, type InvoiceStatus,
  type PaymentConfigStatus, type PaymentConfigInput, type CheckoutSession,
  type Payment, type PaymentReceipt, type MaintenanceCharge, type MaintenanceInvoice,
  type CollectionSummary, type ResidentDues, type GenerationResult,
  type ChargeCalculationMethod, type PerSqftPreview, ALL_UNIT_TYPES,
} from './resources/payments';
export {
  PackagesResource, InsightsResource,
  type ServicePackage, type ServicePackageStatus, type PackageItem, type PackageInput,
  type PackagePurchase, type PackagePurchaseStatus, type PackageEntitlement,
  type CommunityInsights, type PlatformBusinessIntelligence,
} from './resources/packages';

// ── Gate Management + realtime (Sprint 13) ──
export {
  GateResource,
  type Gate, type GateEntry, type GateEntryType, type GateEntryStatus,
  type GateEntryAction, type GateEntryTimelineRow,
  type CreateGateEntryInput, type GateStatistics,
} from './resources/gate';
export { PushResource, type PushDevice } from './resources/push';
export {
  RealtimeClient,
  type RealtimeEvent, type RealtimeEventTypeName, type RealtimeOptions,
} from './realtime';
export {
  ProfileResource,
  type MyProfile, type UserProfileDocument, type UpdateProfileInput,
} from './resources/profile';
export {
  ExpensesResource,
  type Expense, type ExpenseCategory, type ExpenseFilters, type ExpenseInput,
  type ExpensePeriod, type ExpenseSource, type ExpenseStatus, type ExpenseSummary,
} from './resources/expenses';
export {
  VendorFinanceResource,
  type CommissionConfig, type CommissionConfigInput, type CommissionModel, type EarningPayoutStatus,
  type EarningsQuery, type PayoutFrequency, type VendorEarning, type VendorFinanceSummary,
  type VendorPayout, type VendorPayoutDetail, type VendorPayoutStatus,
} from './resources/vendor-finance';
export {
  ProcurementResource,
  type SiteVisit,
  type SiteVisitStatus,
  type Quotation,
  type QuotationStatus,
  type QuotationLine,
  type QuotationLineKind,
  type QuotationLineInput,
  type QuotationInput,
  type ProcurementJob,
  type ApprovalInboxItem,
  type OpsQueue,
  type OpsQueueItem,
  type OpsQueueTab,
} from './resources/procurement';
