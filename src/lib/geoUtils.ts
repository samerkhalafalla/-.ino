import * as turf from '@turf/turf';
import { MAP_CENTER } from '@/src/lib/constants';
import type { Coordinates, LiveLocation } from '@/src/types/app';

export interface LegMetrics {
  distanceKm: number;
  etaMinutes: number;
}

/**
 * Computes road-adjusted distance (km) and ETA (minutes) between two coordinates.
 * Typical village road speed defaults to 22 km/h (~2.7 min/km).
 */
export function computeLegMetrics(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  speedKmh = 22
): LegMetrics {
  const straightKm = turf.distance(
    turf.point([from.lng, from.lat]),
    turf.point([to.lng, to.lat]),
    { units: 'kilometers' }
  );
  // Apply mild road-winding factor (1.18x) while keeping realistic minimum 0.2 km
  const adjustedKm = Math.max(0.2, Number((straightKm * 1.18).toFixed(2)));
  const etaMinutes = Math.max(2, Math.round((adjustedKm / speedKmh) * 60));
  return {
    distanceKm: adjustedKm,
    etaMinutes,
  };
}

/**
 * Computes BOTH legs for a driver ride request:
 * 1) Driver -> Customer pickup ("الوصول للعميل")
 * 2) Customer pickup -> Dropoff ("إتمام المشوار")
 */
export function computeDriverTripBreakdown(params: {
  driverLocation?: LiveLocation | null;
  pickup: Coordinates;
  dropoff: Coordinates;
  orderDistanceKm?: number;
}) {
  const origin = params.driverLocation
    ? { lat: params.driverLocation.lat, lng: params.driverLocation.lng }
    : { lat: MAP_CENTER.lat, lng: MAP_CENTER.lng };

  const toPickup = computeLegMetrics(origin, params.pickup, 22);
  const computedTrip = computeLegMetrics(params.pickup, params.dropoff, 24);

  const tripDistanceKm =
    params.orderDistanceKm && params.orderDistanceKm > 0
      ? Number(params.orderDistanceKm.toFixed(2))
      : computedTrip.distanceKm;
  const tripEtaMinutes = Math.max(3, Math.round((tripDistanceKm / 24) * 60));

  return {
    pickupDistanceKm: toPickup.distanceKm,
    pickupEtaMinutes: toPickup.etaMinutes,
    tripDistanceKm,
    tripEtaMinutes,
    usingLiveGps: Boolean(params.driverLocation),
  };
}
