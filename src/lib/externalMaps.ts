import type { Coordinates } from '@/src/types/app';

export function getGoogleMapsUrl(
  pickup: Coordinates | null,
  dropoff: Coordinates | null
): string | null {
  if (pickup && dropoff) {
    return `https://www.google.com/maps/dir/?api=1&origin=${pickup.lat},${pickup.lng}&destination=${dropoff.lat},${dropoff.lng}&travelmode=driving`;
  }
  const single = dropoff ?? pickup;
  if (!single) return null;
  return `https://www.google.com/maps/search/?api=1&query=${single.lat},${single.lng}`;
}

export function getAppleMapsUrl(
  pickup: Coordinates | null,
  dropoff: Coordinates | null
): string | null {
  if (pickup && dropoff) {
    return `https://maps.apple.com/?saddr=${pickup.lat},${pickup.lng}&daddr=${dropoff.lat},${dropoff.lng}&dirflg=d`;
  }
  const single = dropoff ?? pickup;
  if (!single) return null;
  return `https://maps.apple.com/?ll=${single.lat},${single.lng}&q=${encodeURIComponent(single.label || 'الوجهة')}`;
}

export function getWazeUrl(
  pickup: Coordinates | null,
  dropoff: Coordinates | null
): string | null {
  const target = dropoff ?? pickup;
  if (!target) return null;
  return `https://waze.com/ul?ll=${target.lat},${target.lng}&navigate=yes`;
}

export function getOpenStreetMapUrl(
  pickup: Coordinates | null,
  dropoff: Coordinates | null
): string | null {
  if (pickup && dropoff) {
    return `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${pickup.lat}%2C${pickup.lng}%3B${dropoff.lat}%2C${dropoff.lng}`;
  }
  const single = dropoff ?? pickup;
  if (!single) return null;
  return `https://www.openstreetmap.org/?mlat=${single.lat}&mlon=${single.lng}#map=16/${single.lat}/${single.lng}`;
}

export function getDeviceGeoUri(
  pickup: Coordinates | null,
  dropoff: Coordinates | null
): string | null {
  const target = dropoff ?? pickup;
  if (!target) return null;
  const label = encodeURIComponent(target.label || 'الوجهة المحددة');
  return `geo:${target.lat},${target.lng}?q=${target.lat},${target.lng}(${label})`;
}
