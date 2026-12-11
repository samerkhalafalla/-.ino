import * as turf from '@turf/turf';
import { MAP_CENTER } from '@/src/lib/constants';
import type {
  Coordinates,
  PricingSettings,
  ServiceType,
  VehicleType,
} from '@/src/types/app';

export interface FareEstimate {
  distanceKm: number;
  isOutsideVillage: boolean;
  baseFare: number;
  extraStopsFee: number;
  nightSurcharge: number;
  nightSurchargeActive: boolean;
  rawPrice: number;
  finalPrice: number;
  commissionAmount: number;
  driverNetAmount: number;
  exceedsCashLimit: boolean;
}

export function isNightHours(
  date: Date = new Date(),
  startHour = 23,
  endHour = 5
): boolean {
  const hour = date.getHours();
  if (startHour > endHour) {
    return hour >= startHour || hour < endHour;
  }
  return hour >= startHour && hour < endHour;
}

export function checkIsOutsideVillage(
  coord: Coordinates,
  villageRadiusKm: number
): boolean {
  if (coord.zone_id === 'neighboring_village') {
    return true;
  }
  const distFromCenter = turf.distance(
    turf.point([MAP_CENTER.lng, MAP_CENTER.lat]),
    turf.point([coord.lng, coord.lat]),
    { units: 'kilometers' }
  );
  return distFromCenter > villageRadiusKm;
}

export function roundToNearest5EGP(amount: number, minFare: number): number {
  const rounded = Math.round(amount / 5) * 5;
  return Math.max(minFare, rounded);
}

export function calculateFare(params: {
  pickup: Coordinates;
  dropoff: Coordinates;
  serviceType: ServiceType;
  vehicleType: VehicleType;
  extraStops: number;
  cashOrderAmount?: number;
  settings: PricingSettings;
  now?: Date;
}): FareEstimate {
  const {
    pickup,
    dropoff,
    serviceType,
    vehicleType,
    extraStops,
    cashOrderAmount = 0,
    settings,
    now = new Date(),
  } = params;

  const distanceKm = Number(
    turf
      .distance(
        turf.point([pickup.lng, pickup.lat]),
        turf.point([dropoff.lng, dropoff.lat]),
        { units: 'kilometers' }
      )
      .toFixed(2)
  );

  const pickupOutside = checkIsOutsideVillage(pickup, settings.villageRadiusKm);
  const dropoffOutside = checkIsOutsideVillage(dropoff, settings.villageRadiusKm);
  const isOutsideVillage = pickupOutside || dropoffOutside;

  const vehicleConfig = settings.vehicles[vehicleType];
  let baseFare = 0;
  let extraStopsFee = 0;
  let minFare = vehicleConfig.minFare;

  if (serviceType === 'ride') {
    if (!isOutsideVillage) {
      baseFare = vehicleConfig.internalFlatRate;
    } else {
      baseFare = Math.max(vehicleConfig.minFare, distanceKm * vehicleConfig.outsidePerKm);
    }
  } else {
    // Delivery service
    minFare = settings.deliveryInternalFee;
    if (!isOutsideVillage) {
      baseFare = settings.deliveryInternalFee;
    } else {
      baseFare = Math.max(
        settings.deliveryInternalFee,
        distanceKm * vehicleConfig.outsidePerKm
      );
    }
    extraStopsFee = Math.max(0, extraStops) * settings.deliveryExtraStopFee;
  }

  let nightSurchargeActive = false;
  if (settings.nightSurchargeMode === 'always_on') {
    nightSurchargeActive = true;
  } else if (settings.nightSurchargeMode === 'auto') {
    nightSurchargeActive = isNightHours(
      now,
      settings.nightStartHour,
      settings.nightEndHour
    );
  }

  const nightSurcharge = nightSurchargeActive ? settings.nightSurchargeAmount : 0;
  const rawPrice = Number((baseFare + extraStopsFee + nightSurcharge).toFixed(2));
  const finalPrice = roundToNearest5EGP(rawPrice, minFare);
  const commissionAmount = Number(
    ((finalPrice * settings.commissionPercent) / 100).toFixed(2)
  );
  const driverNetAmount = Number((finalPrice - commissionAmount).toFixed(2));
  const exceedsCashLimit =
    serviceType === 'delivery' && cashOrderAmount > settings.maxCashOrderLimit;

  return {
    distanceKm,
    isOutsideVillage,
    baseFare: Number(baseFare.toFixed(2)),
    extraStopsFee,
    nightSurcharge,
    nightSurchargeActive,
    rawPrice,
    finalPrice,
    commissionAmount,
    driverNetAmount,
    exceedsCashLimit,
  };
}
