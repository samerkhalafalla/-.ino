export type VehicleType = 'motorcycle' | 'tuktuk' | 'car';

export type ServiceType = 'ride' | 'delivery';

export type LandmarkCategory =
  | 'mosque'
  | 'medical'
  | 'station'
  | 'school'
  | 'pharmacy'
  | 'restaurant'
  | 'hub';

export type ZoneId = 'village_center' | 'neighboring_village';

export interface Landmark {
  id: string;
  name: string;
  zone_id: ZoneId;
  category: LandmarkCategory;
  lat: number;
  lng: number;
  is_partner: boolean;
  keywords: string[];
}

export interface Coordinates {
  lat: number;
  lng: number;
  label?: string;
  landmarkId?: string;
  zone_id?: ZoneId;
}

export interface LiveLocation {
  lat: number;
  lng: number;
  updatedAt: number;
}

export interface VehiclePricingConfig {
  id: VehicleType;
  nameAr: string;
  internalFlatRate: number; // EGP inside village
  outsidePerKm: number; // EGP per km outside village
  minFare: number; // Minimum EGP fare
}

export type NightSurchargeMode = 'auto' | 'always_on' | 'off';

export interface PricingSettings {
  vehicles: Record<VehicleType, VehiclePricingConfig>;
  negotiationEnabled: boolean; // Server/Admin toggle for inDriver price negotiation
  deliveryInternalFee: number;
  deliveryExtraStopFee: number;
  maxCashOrderLimit: number;
  nightSurchargeAmount: number;
  nightSurchargeMode: NightSurchargeMode;
  nightStartHour: number; // 23
  nightEndHour: number; // 5
  commissionPercent: number; // 15%
  minDriverWalletAlert: number; // 10 EGP
  villageRadiusKm: number; // 1.6 km
  supportPhone: string; // Recharge & complaints phone number
}

export type OrderStatus =
  | 'pending'
  | 'accepted'
  | 'arrived'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export interface DriverOffer {
  id: string;
  orderId: string;
  driverId: string;
  driverName: string;
  vehicleType: VehicleType;
  offeredPrice: number;
  etaMinutes: number;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: number;
}

export interface Order {
  id: string;
  createdAt: number;
  serviceType: ServiceType;
  vehicleType: VehicleType;
  pickup: Coordinates;
  dropoff: Coordinates;
  extraStops: number;
  deliveryNotes?: string;
  cashOrderAmount?: number;
  distanceKm: number;
  estimatedTripMinutes?: number;
  isOutsideVillage: boolean;
  nightSurchargeApplied: boolean;
  rawPrice: number;
  suggestedPrice: number;
  riderOfferPrice: number;
  finalPrice: number;
  commissionAmount: number;
  driverNetAmount: number;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  driverId?: string;
  driverName?: string;
  driverLiveLocation?: LiveLocation;
  riderLiveLocation?: LiveLocation;
  offers?: DriverOffer[];
  arrivedAt?: number;
  startedAt?: number;
  completedAt?: number;
}

export interface WalletTransaction {
  id: string;
  driverId: string;
  amount: number; // positive = top-up, negative = commission deduction
  type: 'topup' | 'commission';
  note: string;
  createdAt: number;
  orderId?: string;
}

export type DriverVerificationStatus = 'pending' | 'approved' | 'suspended' | 'banned';

export interface Driver {
  id: string;
  name: string;
  username?: string;
  passwordHash?: string;
  phone: string;
  nationalId?: string;
  documentName?: string;
  documentPreview?: string;
  vehicleType: VehicleType;
  plateNumber: string;
  verificationStatus?: DriverVerificationStatus;
  isActive: boolean; // Admin/Owner enabled/disabled
  isAvailable: boolean; // Driver online/busy toggle
  mapAllowed?: boolean; // Owner permission to view maps
  walletBalance: number;
  liveLocation?: LiveLocation;
  createdAt?: number;
}

export interface AdminAccount {
  id: string;
  username: string;
  nationalId: string;
  passwordHash: string;
  isOwner: boolean;
  isActive?: boolean;
  mapAllowed?: boolean;
  createdAt: number;
}

export interface RiderAccount {
  id: string;
  phone: string;
  name: string;
  isActive: boolean;
  isBanned?: boolean;
  mapAllowed: boolean;
  createdAt: number;
}

export interface AuthSession {
  role: AppRole; // active UI mode ('customer' | 'driver' | 'admin')
  loggedInAt: number;
  riderPhone?: string;
  riderName?: string;
  driverId?: string;
  driverName?: string;
  adminId?: string;
  adminUsername?: string;
  isOwner?: boolean;
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  enabled: boolean;
}

export type AppRole = 'customer' | 'driver' | 'admin';
