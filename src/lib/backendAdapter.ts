import type {
  AdminAccount,
  Coordinates,
  Driver,
  DriverOffer,
  Landmark,
  LandmarkCategory,
  LiveLocation,
  Order,
  OrderStatus,
  PricingSettings,
  ServiceType,
  VehicleType,
  ZoneId,
} from '@/src/types/app';
import type { FareEstimate } from '@/src/lib/pricing';

type AnyRecord = Record<string, unknown>;

function str(val: unknown, fallback = ''): string {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed ? trimmed : fallback;
  }
  if (val !== undefined && val !== null) {
    const s = String(val).trim();
    return s ? s : fallback;
  }
  return fallback;
}

function num(val: unknown, fallback = 0): number {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') {
    return fallback;
  }
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function posNum(val: unknown, fallback = 0): number {
  const n = num(val, fallback);
  return n > 0 ? n : fallback;
}

function bool(val: unknown, fallback = false): boolean {
  if (typeof val === 'boolean') return val;
  if (val === 1 || val === '1' || val === 'true') return true;
  if (val === 0 || val === '0' || val === 'false') return false;
  return fallback;
}

export function extractArray<T>(payload: unknown, keys: string[]): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === 'object') {
    const obj = payload as AnyRecord;
    for (const k of keys) {
      if (Array.isArray(obj[k])) return obj[k] as T[];
    }
    if (obj.result && Array.isArray(obj.result)) return obj.result as T[];
  }
  return [];
}

export function normalizeLandmarkFromApi(raw: AnyRecord): Landmark {
  const rawKeywords = raw.keywords;
  let keywords: string[] = [];
  if (Array.isArray(rawKeywords)) {
    keywords = rawKeywords.map((k) => String(k).trim()).filter(Boolean);
  } else if (typeof rawKeywords === 'string') {
    keywords = rawKeywords
      .split(/[،,]/)
      .map((k) => k.trim())
      .filter(Boolean);
  }

  return {
    id: str(raw.id, `lm-${Date.now()}`),
    name: str(raw.name, 'معلم'),
    zone_id: (str(raw.zone_id, 'village_center') as ZoneId) || 'village_center',
    category: (str(raw.category, 'hub') as LandmarkCategory) || 'hub',
    lat: num(raw.lat),
    lng: num(raw.lng),
    is_partner: bool(raw.is_partner ?? raw.isPartner, false),
    keywords,
  };
}

function parseLiveLocation(rawObj: unknown, latVal?: unknown, lngVal?: unknown): LiveLocation | undefined {
  const obj = rawObj && typeof rawObj === 'object' ? (rawObj as AnyRecord) : null;
  const lat = num(obj?.lat ?? latVal, 0);
  const lng = num(obj?.lng ?? lngVal, 0);
  if (!lat || !lng) return undefined;
  const rawTs = obj?.updated_at ?? obj?.updatedAt;
  const updatedAt =
    typeof rawTs === 'number'
      ? rawTs
      : typeof rawTs === 'string' && !Number.isNaN(Date.parse(rawTs))
      ? Date.parse(rawTs)
      : Date.now();
  return { lat, lng, updatedAt };
}

export function normalizeDriverFromApi(raw: AnyRecord): Driver {
  const username = str(raw.username ?? raw.user_name);
  const rawMapAllowed = raw.map_allowed ?? raw.mapAllowed;
  const isActive = bool(raw.is_active ?? raw.isActive, true);
  const rawVerif = str(raw.verification_status ?? raw.verificationStatus, '');
  const verificationStatus =
    rawVerif === 'pending' || rawVerif === 'approved' || rawVerif === 'suspended' || rawVerif === 'banned'
      ? rawVerif
      : isActive
      ? 'approved'
      : 'pending';
  return {
    id: str(raw.id, `drv-${Date.now()}`),
    name: str(raw.name, 'سائق'),
    username: username || undefined,
    phone: str(raw.phone, ''),
    nationalId: str(raw.national_id ?? raw.nationalId) || undefined,
    documentName: str(raw.document_name ?? raw.documentName) || undefined,
    documentPreview: str(raw.document_preview ?? raw.documentPreview) || undefined,
    vehicleType: (str(raw.vehicle_type ?? raw.vehicleType, 'tuktuk') as VehicleType) || 'tuktuk',
    plateNumber: str(raw.plate_number ?? raw.plateNumber, 'بدون لوحة'),
    verificationStatus,
    isActive,
    isAvailable: bool(raw.is_available ?? raw.isAvailable, true),
    mapAllowed: rawMapAllowed !== undefined ? bool(rawMapAllowed, false) : undefined,
    walletBalance: num(raw.wallet_balance ?? raw.walletBalance, 0),
    liveLocation: parseLiveLocation(
      raw.live_location ?? raw.liveLocation ?? raw.location,
      raw.lat ?? raw.current_lat,
      raw.lng ?? raw.current_lng
    ),
  };
}

export function normalizeAdminFromApi(raw: AnyRecord): AdminAccount {
  const createdRaw = raw.created_at ?? raw.createdAt;
  const createdAt =
    typeof createdRaw === 'number'
      ? createdRaw
      : typeof createdRaw === 'string' && !Number.isNaN(Date.parse(createdRaw))
      ? Date.parse(createdRaw)
      : Date.now();
  const isOwner = bool(raw.is_owner ?? raw.isOwner, false);

  return {
    id: str(raw.id ?? raw.admin_id, `adm-${Date.now().toString(36)}`),
    username: str(raw.username ?? raw.user_name, 'admin'),
    nationalId: str(raw.national_id ?? raw.nationalId, ''),
    passwordHash: str(raw.password_hash ?? raw.passwordHash, ''),
    isOwner,
    isActive: isOwner ? true : bool(raw.is_active ?? raw.isActive, true),
    mapAllowed: isOwner ? true : bool(raw.map_allowed ?? raw.mapAllowed, true),
    createdAt,
  };
}

export function normalizeOfferFromApi(raw: AnyRecord): DriverOffer {
  const createdRaw = raw.created_at ?? raw.createdAt;
  const createdAt =
    typeof createdRaw === 'number'
      ? createdRaw
      : typeof createdRaw === 'string' && !Number.isNaN(Date.parse(createdRaw))
      ? Date.parse(createdRaw)
      : Date.now();

  const offeredPrice = posNum(
    raw.offered_price ??
      raw.offeredPrice ??
      raw.offer_price ??
      raw.proposed_price ??
      raw.driver_price ??
      raw.price ??
      raw.amount ??
      raw.fare,
    0
  );

  return {
    id: str(raw.id ?? raw.offer_id, `OFR-${Date.now().toString(36)}`),
    orderId: str(raw.order_id ?? raw.orderId),
    driverId: str(raw.driver_id ?? raw.driverId),
    driverName: str(raw.driver_name ?? raw.driverName, 'سائق'),
    vehicleType: (str(raw.vehicle_type ?? raw.vehicleType, 'tuktuk') as VehicleType) || 'tuktuk',
    offeredPrice,
    etaMinutes: Math.max(1, num(raw.eta_minutes ?? raw.etaMinutes ?? raw.eta ?? raw.minutes, 5)),
    status: (str(raw.status, 'pending') as DriverOffer['status']) || 'pending',
    createdAt,
  };
}

export function normalizeOrderFromApi(raw: AnyRecord): Order {
  const pickupObj = (raw.pickup && typeof raw.pickup === 'object' ? raw.pickup : {}) as AnyRecord;
  const dropoffObj = (raw.dropoff && typeof raw.dropoff === 'object' ? raw.dropoff : {}) as AnyRecord;

  const pickup: Coordinates = {
    lat: num(pickupObj.lat ?? raw.pickup_lat ?? raw.pickupLat),
    lng: num(pickupObj.lng ?? raw.pickup_lng ?? raw.pickupLng),
    label: str(
      pickupObj.label ?? raw.pickup_label ?? raw.pickup_name ?? raw.pickupName,
      'نقطة الانطلاق'
    ),
    landmarkId: str(pickupObj.landmarkId ?? raw.pickup_landmark_id) || undefined,
    zone_id: (str(pickupObj.zone_id ?? raw.pickup_zone) as ZoneId) || undefined,
  };

  const dropoff: Coordinates = {
    lat: num(dropoffObj.lat ?? raw.dropoff_lat ?? raw.dropoffLat),
    lng: num(dropoffObj.lng ?? raw.dropoff_lng ?? raw.dropoffLng),
    label: str(
      dropoffObj.label ?? raw.dropoff_label ?? raw.dropoff_name ?? raw.dropoffName,
      'نقطة الوصول'
    ),
    landmarkId: str(dropoffObj.landmarkId ?? raw.dropoff_landmark_id) || undefined,
    zone_id: (str(dropoffObj.zone_id ?? raw.dropoff_zone) as ZoneId) || undefined,
  };

  const createdRaw = raw.created_at ?? raw.createdAt;
  const createdAt =
    typeof createdRaw === 'number'
      ? createdRaw
      : typeof createdRaw === 'string' && !Number.isNaN(Date.parse(createdRaw))
      ? Date.parse(createdRaw)
      : Date.now();

  const rawFinal = posNum(
    raw.final_price ?? raw.finalPrice ?? raw.agreed_price ?? raw.agreedPrice ?? raw.price ?? raw.fare,
    0
  );
  const rawSuggested = posNum(
    raw.suggested_price ??
      raw.suggestedPrice ??
      raw.estimated_price ??
      raw.estimatedPrice ??
      raw.raw_price,
    0
  );
  const rawRiderOffer = posNum(
    raw.rider_offer_price ??
      raw.riderOfferPrice ??
      raw.customer_offer ??
      raw.rider_price ??
      raw.proposed_price ??
      raw.offer_price ??
      raw.offered_price,
    0
  );

  const riderOfferPrice = rawRiderOffer || rawFinal || rawSuggested;
  const suggestedPrice = rawSuggested || rawFinal || riderOfferPrice;
  const finalPrice = rawFinal || riderOfferPrice || suggestedPrice;

  const rawOffersList = Array.isArray(raw.offers)
    ? (raw.offers as AnyRecord[])
    : Array.isArray(raw.driver_offers)
    ? (raw.driver_offers as AnyRecord[])
    : undefined;
  const rawOffers = rawOffersList ? rawOffersList.map(normalizeOfferFromApi) : undefined;

  return {
    id: str(raw.id, `ORD-${Math.floor(1000 + Math.random() * 9000)}`),
    createdAt,
    serviceType: (str(raw.service_type ?? raw.serviceType, 'ride') as ServiceType) || 'ride',
    vehicleType: (str(raw.vehicle_type ?? raw.vehicleType, 'tuktuk') as VehicleType) || 'tuktuk',
    pickup,
    dropoff,
    extraStops: num(raw.extra_stops ?? raw.extraStops, 0),
    deliveryNotes: str(raw.delivery_notes ?? raw.deliveryNotes) || undefined,
    cashOrderAmount:
      raw.cash_order_amount !== undefined || raw.cashOrderAmount !== undefined
        ? num(raw.cash_order_amount ?? raw.cashOrderAmount)
        : undefined,
    distanceKm: num(raw.distance_km ?? raw.distanceKm, 0),
    isOutsideVillage: bool(raw.is_outside_village ?? raw.isOutsideVillage, false),
    nightSurchargeApplied: bool(
      raw.night_surcharge_applied ?? raw.nightSurchargeApplied,
      false
    ),
    rawPrice: posNum(raw.raw_price ?? raw.rawPrice, suggestedPrice),
    suggestedPrice,
    riderOfferPrice,
    finalPrice,
    commissionAmount: num(raw.commission_amount ?? raw.commissionAmount, 0),
    driverNetAmount: num(raw.driver_net_amount ?? raw.driverNetAmount, 0),
    status: (str(raw.status, 'pending') as OrderStatus) || 'pending',
    customerName: str(
      raw.customer_name ?? raw.customerName ?? raw.rider_name ?? raw.riderName,
      ''
    ),
    customerPhone: str(
      raw.customer_phone ?? raw.customerPhone ?? raw.rider_phone ?? raw.riderPhone,
      ''
    ),
    driverId: str(raw.driver_id ?? raw.driverId) || undefined,
    driverName: str(raw.driver_name ?? raw.driverName) || undefined,
    driverLiveLocation: parseLiveLocation(
      raw.driver_live_location ?? raw.driverLiveLocation ?? raw.driver_location,
      raw.driver_lat,
      raw.driver_lng
    ),
    riderLiveLocation: parseLiveLocation(
      raw.rider_live_location ?? raw.riderLiveLocation ?? raw.rider_location,
      raw.rider_lat,
      raw.rider_lng
    ),
    offers: rawOffers,
    arrivedAt: raw.arrived_at ?? raw.arrivedAt ? num(raw.arrived_at ?? raw.arrivedAt) : undefined,
    startedAt: raw.started_at ?? raw.startedAt ? num(raw.started_at ?? raw.startedAt) : undefined,
    completedAt: raw.completed_at ?? raw.completedAt ? num(raw.completed_at ?? raw.completedAt) : undefined,
  };
}

export function normalizeFareEstimateFromApi(
  raw: AnyRecord,
  fallback: FareEstimate,
  maxCashOrderLimit: number,
  serviceType: ServiceType,
  cashOrderAmount = 0
): FareEstimate {
  const finalPrice = posNum(
    raw.final_price ??
      raw.finalPrice ??
      raw.suggested_price ??
      raw.suggestedPrice ??
      raw.estimated_price ??
      raw.estimatedPrice ??
      raw.price ??
      raw.fare ??
      raw.total,
    fallback.finalPrice
  );
  const commissionAmount = num(
    raw.commission_amount ?? raw.commissionAmount ?? raw.commission,
    fallback.commissionAmount
  );
  const driverNetAmount = num(
    raw.driver_net_amount ?? raw.driverNetAmount,
    Number((finalPrice - commissionAmount).toFixed(2))
  );
  const nightSurcharge = num(raw.night_surcharge ?? raw.nightSurcharge, fallback.nightSurcharge);

  return {
    distanceKm: posNum(raw.distance_km ?? raw.distanceKm, fallback.distanceKm),
    isOutsideVillage: bool(
      raw.is_outside_village ?? raw.isOutsideVillage,
      fallback.isOutsideVillage
    ),
    baseFare: posNum(raw.base_fare ?? raw.baseFare, fallback.baseFare),
    extraStopsFee: num(raw.extra_stops_fee ?? raw.extraStopsFee, fallback.extraStopsFee),
    nightSurcharge,
    nightSurchargeActive: bool(
      raw.night_surcharge_active ?? raw.nightSurchargeActive,
      nightSurcharge > 0 || fallback.nightSurchargeActive
    ),
    rawPrice: posNum(raw.raw_price ?? raw.rawPrice, finalPrice),
    finalPrice,
    commissionAmount,
    driverNetAmount,
    exceedsCashLimit:
      serviceType === 'delivery' && cashOrderAmount > maxCashOrderLimit,
  };
}

export function buildCalculateFarePayload(params: {
  pickup: Coordinates;
  dropoff: Coordinates;
  serviceType: ServiceType;
  vehicleType: VehicleType;
  extraStops: number;
  cashOrderAmount?: number;
  settings: PricingSettings;
}) {
  return {
    service_type: params.serviceType,
    vehicle_type: params.vehicleType,
    pickup_lat: params.pickup.lat,
    pickup_lng: params.pickup.lng,
    pickup_label: params.pickup.label,
    pickup_zone: params.pickup.zone_id ?? 'village_center',
    dropoff_lat: params.dropoff.lat,
    dropoff_lng: params.dropoff.lng,
    dropoff_label: params.dropoff.label,
    dropoff_zone: params.dropoff.zone_id ?? 'village_center',
    extra_stops: params.extraStops,
    cash_order_amount: params.cashOrderAmount ?? 0,
    pickup: params.pickup,
    dropoff: params.dropoff,
  };
}
