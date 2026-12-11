import type { Coordinates } from '@/src/types/app';

export interface RoadRouteResult {
  points: Array<[number, number]>; // [lat, lng]
  distanceKm: number;
  durationMin: number;
  isRoadRoute: boolean;
}

const ROUTE_CACHE_STORAGE_KEY = 'tawsila_road_routes_v1';
const MAX_CACHED_ROUTES = 40;

const memoryCache = new Map<string, RoadRouteResult>();
let storageHydrated = false;

function bucketCoord(n: number): string {
  return n.toFixed(4);
}

function makeRouteKey(from: { lat: number; lng: number }, to: { lat: number; lng: number }): string {
  return `${bucketCoord(from.lat)},${bucketCoord(from.lng)}->${bucketCoord(to.lat)},${bucketCoord(to.lng)}`;
}

function hydrateStorageCache() {
  if (storageHydrated) return;
  storageHydrated = true;
  try {
    const raw = localStorage.getItem(ROUTE_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, RoadRouteResult>;
    Object.entries(parsed).forEach(([k, v]) => {
      if (v && Array.isArray(v.points) && v.points.length >= 2) {
        memoryCache.set(k, v);
      }
    });
  } catch {
    // Ignore storage read errors
  }
}

function persistStorageCache() {
  try {
    const entries = Array.from(memoryCache.entries()).slice(-MAX_CACHED_ROUTES);
    localStorage.setItem(ROUTE_CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore quota errors
  }
}

async function queryOsrmEndpoint(
  baseUrl: string,
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  signal: AbortSignal
): Promise<RoadRouteResult | null> {
  const url = `${baseUrl}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=true`;
  const res = await fetch(url, { signal });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    routes?: Array<{
      distance: number;
      duration: number;
      geometry?: { coordinates?: Array<[number, number]> };
    }>;
  };
  const route = data.routes?.[0];
  const coords = route?.geometry?.coordinates;
  if (!coords || coords.length < 2) return null;

  const points: Array<[number, number]> = coords.map(([lng, lat]) => [lat, lng]);
  return {
    points,
    distanceKm: Number((route.distance / 1000).toFixed(2)),
    durationMin: Math.max(1, Math.round(route.duration / 60)),
    isRoadRoute: true,
  };
}

export function getCachedRoadRoute(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }
): RoadRouteResult | null {
  hydrateStorageCache();
  return memoryCache.get(makeRouteKey(from, to)) ?? null;
}

/**
 * Fetches an actual street-following driving route from multiple OSRM providers
 * with persistent caching so routes follow real roads rather than cutting across buildings.
 */
export async function fetchRealRoadRoute(
  from: Pick<Coordinates, 'lat' | 'lng'>,
  to: Pick<Coordinates, 'lat' | 'lng'>,
  externalSignal?: AbortSignal
): Promise<RoadRouteResult | null> {
  hydrateStorageCache();
  const key = makeRouteKey(from, to);
  const cached = memoryCache.get(key);
  if (cached) return cached;

  const providers = [
    'https://router.project-osrm.org/route/v1/driving',
    'https://routing.openstreetmap.de/routed-car/route/v1/driving',
  ];

  for (const baseUrl of providers) {
    if (externalSignal?.aborted) return null;

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
    const timeoutId = window.setTimeout(() => controller.abort(), 7000);

    try {
      const result = await queryOsrmEndpoint(baseUrl, from, to, controller.signal);
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);

      if (result) {
        memoryCache.set(key, result);
        persistStorageCache();
        return result;
      }
    } catch {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  return null;
}
