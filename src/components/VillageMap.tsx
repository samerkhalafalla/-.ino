import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import {
  Check,
  Compass,
  Download,
  Layers,
  LocateFixed,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Navigation,
  Plus,
  Satellite,
  Search,
  X,
} from 'lucide-react';
import * as turf from '@turf/turf';
import { CATEGORY_LABELS, MAP_CENTER, MAP_CONFIG } from '@/src/lib/constants';
import { computeLegMetrics } from '@/src/lib/geoUtils';
import { fetchRealRoadRoute, getCachedRoadRoute } from '@/src/lib/roadRouting';
import {
  getCachedTile,
  getTileCacheCount,
  precacheVillageTiles,
  putCachedTile,
} from '@/src/lib/tileCache';
import type { Coordinates, Landmark, LandmarkCategory } from '@/src/types/app';

// Ensure Leaflet default marker icons resolve properly in Vite production builds
delete (L.Icon.Default.prototype as unknown as { _getIconUrl?: unknown })._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

export type MapStyleMode = 'streets' | 'satellite' | 'osm';

const FALLBACK_TILE_SVG =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
      <rect width="256" height="256" fill="#f1f5f9"/>
      <path d="M0 64H256M0 128H256M0 192H256M64 0V256M128 0V256M192 0V256" stroke="#e2e8f0" stroke-width="1"/>
      <text x="128" y="132" text-anchor="middle" font-size="11" fill="#94a3b8" font-family="sans-serif">خريطة القرية</text>
    </svg>`
  );

class CachedVillageTileLayer extends L.TileLayer {
  private layerStyle: MapStyleMode;

  constructor(style: MapStyleMode, options?: L.TileLayerOptions) {
    super('', options);
    this.layerStyle = style;
  }

  private buildTileUrl(coords: L.Coords): string {
    const subs = ['a', 'b', 'c', 'd'];
    const sub4 = subs[Math.abs(coords.x + coords.y) % 4];
    const sub3 = subs[Math.abs(coords.x + coords.y) % 3];

    if (this.layerStyle === 'streets') {
      // Crisp Google-Maps-like Carto Voyager vector-style street tiles
      return `https://${sub4}.basemaps.cartocdn.com/rastertiles/voyager/${coords.z}/${coords.x}/${coords.y}@2x.png`;
    }
    if (this.layerStyle === 'satellite') {
      // High-resolution Esri World Imagery
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${coords.z}/${coords.y}/${coords.x}`;
    }
    return `https://${sub3}.tile.openstreetmap.org/${coords.z}/${coords.x}/${coords.y}.png`;
  }

  override createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const tile = document.createElement('img');
    tile.alt = '';
    tile.setAttribute('role', 'presentation');
    tile.crossOrigin = 'anonymous';

    const cachePrefix = this.layerStyle === 'osm' ? '' : `${this.layerStyle}/`;
    const key = `${cachePrefix}${coords.z}/${coords.x}/${coords.y}`;
    const remoteUrl = this.buildTileUrl(coords);

    getCachedTile(key)
      .then(async (cachedBlob) => {
        if (cachedBlob) {
          const objectUrl = URL.createObjectURL(cachedBlob);
          tile.onload = () => {
            URL.revokeObjectURL(objectUrl);
            done(undefined, tile);
          };
          tile.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            tile.src = FALLBACK_TILE_SVG;
            done(undefined, tile);
          };
          tile.src = objectUrl;
          return;
        }

        try {
          const response = await fetch(remoteUrl);
          if (!response.ok) throw new Error('Tile fetch failed');
          const blob = await response.blob();
          void putCachedTile(key, blob);
          const objectUrl = URL.createObjectURL(blob);
          tile.onload = () => {
            URL.revokeObjectURL(objectUrl);
            done(undefined, tile);
          };
          tile.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            tile.src = FALLBACK_TILE_SVG;
            done(undefined, tile);
          };
          tile.src = objectUrl;
        } catch {
          // If Voyager/Satellite failed online, try cached OSM or SVG fallback
          if (this.layerStyle !== 'osm') {
            const osmFallback = await getCachedTile(`${coords.z}/${coords.x}/${coords.y}`);
            if (osmFallback) {
              const objectUrl = URL.createObjectURL(osmFallback);
              tile.onload = () => {
                URL.revokeObjectURL(objectUrl);
                done(undefined, tile);
              };
              tile.src = objectUrl;
              return;
            }
          }
          tile.onload = () => done(undefined, tile);
          tile.src = FALLBACK_TILE_SVG;
        }
      })
      .catch(() => {
        tile.onload = () => done(undefined, tile);
        tile.src = FALLBACK_TILE_SVG;
      });

    return tile;
  }
}

const CATEGORY_COLORS: Record<LandmarkCategory, string> = {
  hub: '#047857',
  mosque: '#0f766e',
  medical: '#dc2626',
  station: '#d97706',
  school: '#2563eb',
  pharmacy: '#16a34a',
  restaurant: '#ea580c',
};

const CATEGORY_GLYPHS: Record<LandmarkCategory, string> = {
  hub: '★',
  mosque: '🕌',
  medical: '+',
  station: '⚑',
  school: '✎',
  pharmacy: '⚕',
  restaurant: '☕',
};

export type MapPickTarget = 'pickup' | 'dropoff' | 'admin_landmark' | null;

export interface TrackedDriverDisplay {
  lat: number;
  lng: number;
  driverName?: string;
  updatedAt?: number;
  targetCoord?: Coordinates | null;
}

export interface TrackedRiderDisplay {
  lat: number;
  lng: number;
  riderName?: string;
  updatedAt?: number;
}

interface VillageMapProps {
  landmarks: Landmark[];
  pickup: Coordinates | null;
  dropoff: Coordinates | null;
  villageRadiusKm: number;
  pickTarget: MapPickTarget;
  onMapClick: (coords: Coordinates, matchedLandmark?: Landmark) => void;
  onDragPickup?: (coords: Coordinates) => void;
  onDragDropoff?: (coords: Coordinates) => void;
  trackedDriverLocation?: TrackedDriverDisplay | null;
  trackedRiderLocation?: TrackedRiderDisplay | null;
  focusDriverTrigger?: number;
  className?: string;
}

export const VillageMap: React.FC<VillageMapProps> = ({
  landmarks,
  pickup,
  dropoff,
  villageRadiusKm,
  pickTarget,
  onMapClick,
  onDragPickup,
  onDragDropoff,
  trackedDriverLocation = null,
  trackedRiderLocation = null,
  focusDriverTrigger = 0,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.Layer | null>(null);
  const labelsOverlayRef = useRef<L.TileLayer | null>(null);
  const landmarksLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const userLocationLayerRef = useRef<L.LayerGroup | null>(null);
  const driverMarkerLayerRef = useRef<L.LayerGroup | null>(null);
  const driverRoadLineRef = useRef<L.Polyline | null>(null);
  const driverRoadCasingRef = useRef<L.Polyline | null>(null);
  const boundaryCircleRef = useRef<L.Circle | null>(null);
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;
  const onDragPickupRef = useRef(onDragPickup);
  onDragPickupRef.current = onDragPickup;
  const onDragDropoffRef = useRef(onDragDropoff);
  onDragDropoffRef.current = onDragDropoff;

  const [mapStyle, setMapStyle] = useState<MapStyleMode>('streets');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [routeRetryNonce, setRouteRetryNonce] = useState(0);
  const [routeMetrics, setRouteMetrics] = useState<{
    distanceKm: number;
    durationMin: number;
    status: 'loading' | 'road' | 'unavailable';
  } | null>(null);
  const [cachedTileCount, setCachedTileCount] = useState<number>(0);
  const [cachingProgress, setCachingProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [cacheFinished, setCacheFinished] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  // Initialize Leaflet map once with flexible bounds and smooth dragging
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const bounds = L.latLngBounds(
      [MAP_CENTER.lat - 0.12, MAP_CENTER.lng - 0.12],
      [MAP_CENTER.lat + 0.12, MAP_CENTER.lng + 0.12]
    );

    const map = L.map(containerRef.current, {
      center: [MAP_CENTER.lat, MAP_CENTER.lng],
      zoom: MAP_CONFIG.defaultZoom,
      minZoom: 12,
      maxZoom: MAP_CONFIG.maxZoom,
      maxBounds: bounds,
      maxBoundsViscosity: 0.2,
      zoomControl: false,
      zoomSnap: 0.25,
      wheelDebounceTime: 35,
      inertia: true,
      attributionControl: false,
    });

    const landmarksLayer = L.layerGroup().addTo(map);
    const routeLayer = L.layerGroup().addTo(map);
    const userLocationLayer = L.layerGroup().addTo(map);
    const driverMarkerLayer = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onMapClickRef.current({
        lat: Number(e.latlng.lat.toFixed(5)),
        lng: Number(e.latlng.lng.toFixed(5)),
        label: `موقع محدد (${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)})`,
      });
    });

    mapRef.current = map;
    landmarksLayerRef.current = landmarksLayer;
    routeLayerRef.current = routeLayer;
    userLocationLayerRef.current = userLocationLayer;
    driverMarkerLayerRef.current = driverMarkerLayer;

    void getTileCacheCount().then(setCachedTileCount);

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Recompute Leaflet viewport when toggling fullscreen + support Escape key
  useEffect(() => {
    const t = window.setTimeout(() => {
      mapRef.current?.invalidateSize({ animate: true });
    }, 120);

    if (!isFullscreen) {
      return () => window.clearTimeout(t);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  // Switch tile layers cleanly between Google-like Streets, Satellite Hybrid, and OSM
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }
    if (labelsOverlayRef.current) {
      map.removeLayer(labelsOverlayRef.current);
      labelsOverlayRef.current = null;
    }

    const baseLayer = new CachedVillageTileLayer(mapStyle, {
      minZoom: MAP_CONFIG.minZoom,
      maxZoom: MAP_CONFIG.maxZoom,
    });
    baseLayer.addTo(map);
    baseLayerRef.current = baseLayer;

    if (mapStyle === 'satellite') {
      const labelsOverlay = L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}@2x.png',
        {
          subdomains: 'abcd',
          minZoom: MAP_CONFIG.minZoom,
          maxZoom: MAP_CONFIG.maxZoom,
          pane: 'overlayPane',
        }
      );
      labelsOverlay.addTo(map);
      labelsOverlayRef.current = labelsOverlay;
    }
  }, [mapStyle]);

  // Update village boundary circle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (boundaryCircleRef.current) {
      boundaryCircleRef.current.remove();
    }

    boundaryCircleRef.current = L.circle([MAP_CENTER.lat, MAP_CENTER.lng], {
      radius: villageRadiusKm * 1000,
      color: mapStyle === 'satellite' ? '#34d399' : '#047857',
      weight: 1.75,
      dashArray: '6 6',
      fillColor: '#10b981',
      fillOpacity: mapStyle === 'satellite' ? 0.08 : 0.04,
      interactive: false,
    }).addTo(map);
  }, [villageRadiusKm, mapStyle]);

  // Render Google-style landmarks pins with crisp labels
  useEffect(() => {
    const layer = landmarksLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    landmarks.forEach((lm) => {
      const color = CATEGORY_COLORS[lm.category] || '#047857';
      const glyph = lm.is_partner ? '★' : CATEGORY_GLYPHS[lm.category] || '•';
      const textShadow =
        mapStyle === 'satellite'
          ? '0 1px 3px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.9)'
          : '0 1px 2px rgba(255,255,255,0.95), 0 0 4px rgba(255,255,255,0.95)';
      const labelColor = mapStyle === 'satellite' ? '#ffffff' : '#0f172a';

      const icon = L.divIcon({
        className: 'custom-landmark-pin',
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);pointer-events:auto;">
            <div style="width:28px;height:28px;border-radius:9999px;background:${color};border:2.5px solid #fff;box-shadow:0 3px 8px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:700;">
              ${glyph}
            </div>
            <div style="margin-top:2px;font-family:'IBM Plex Sans Arabic',sans-serif;font-size:10.5px;font-weight:700;color:${labelColor};text-shadow:${textShadow};white-space:nowrap;max-width:110px;overflow:hidden;text-overflow:ellipsis;">
              ${lm.name}
            </div>
          </div>
        `,
        iconSize: [28, 42],
        iconAnchor: [14, 28],
      });

      const marker = L.marker([lm.lat, lm.lng], { icon });
      marker.bindTooltip(
        `<div style="font-family:'IBM Plex Sans Arabic',sans-serif;direction:rtl;font-weight:700;font-size:12px;">${lm.name}<div style="font-weight:500;color:#64748b;font-size:11px;">${CATEGORY_LABELS[lm.category]} · اضغط للتحديد</div></div>`,
        { direction: 'top', offset: [0, -28] }
      );
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onMapClickRef.current(
          {
            lat: lm.lat,
            lng: lm.lng,
            label: lm.name,
            landmarkId: lm.id,
            zone_id: lm.zone_id,
          },
          lm
        );
      });
      marker.addTo(layer);
    });
  }, [landmarks, mapStyle]);

  // Render pickup, dropoff teardrop pins, real road route (OSRM with straight fallback) & auto-fit bounds
  useEffect(() => {
    const layer = routeLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;

    let cancelled = false;
    layer.clearLayers();

    if (pickup) {
      const canDragPickup = Boolean(onDragPickupRef.current);
      const pickupIcon = L.divIcon({
        className: 'custom-route-pin',
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);cursor:${canDragPickup ? 'grab' : 'pointer'};">
            <div style="background:#047857;color:#fff;padding:3px 9px;border-radius:9999px;border:2px solid #fff;box-shadow:0 4px 12px rgba(4,120,87,0.45);font-family:'IBM Plex Sans Arabic',sans-serif;font-size:11px;font-weight:800;white-space:nowrap;">انطلاق${canDragPickup ? ' ✥' : ''}</div>
            <div style="width:12px;height:12px;margin-top:2px;border-radius:9999px;background:#047857;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>
          </div>
        `,
        iconSize: [78, 42],
        iconAnchor: [39, 36],
      });
      const pickupMarker = L.marker([pickup.lat, pickup.lng], {
        icon: pickupIcon,
        zIndexOffset: 600,
        draggable: canDragPickup,
      }).addTo(layer);
      if (canDragPickup) {
        pickupMarker.bindTooltip('اسحب الدبوس لتحريك نقطة الانطلاق', {
          direction: 'top',
          offset: [0, -34],
        });
        pickupMarker.on('dragend', () => {
          const pos = pickupMarker.getLatLng();
          onDragPickupRef.current?.({
            lat: Number(pos.lat.toFixed(5)),
            lng: Number(pos.lng.toFixed(5)),
            label: `نقطة انطلاق (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`,
          });
        });
      }
    }

    if (dropoff) {
      const canDragDropoff = Boolean(onDragDropoffRef.current);
      const dropoffIcon = L.divIcon({
        className: 'custom-route-pin',
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);cursor:${canDragDropoff ? 'grab' : 'pointer'};">
            <div style="background:#dc2626;color:#fff;padding:3px 9px;border-radius:9999px;border:2px solid #fff;box-shadow:0 4px 12px rgba(220,38,38,0.45);font-family:'IBM Plex Sans Arabic',sans-serif;font-size:11px;font-weight:800;white-space:nowrap;">وصول${canDragDropoff ? ' ✥' : ''}</div>
            <div style="width:12px;height:12px;margin-top:2px;border-radius:9999px;background:#dc2626;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>
          </div>
        `,
        iconSize: [78, 42],
        iconAnchor: [39, 36],
      });
      const dropoffMarker = L.marker([dropoff.lat, dropoff.lng], {
        icon: dropoffIcon,
        zIndexOffset: 600,
        draggable: canDragDropoff,
      }).addTo(layer);
      if (canDragDropoff) {
        dropoffMarker.bindTooltip('اسحب الدبوس لتحريك نقطة الوصول', {
          direction: 'top',
          offset: [0, -34],
        });
        dropoffMarker.on('dragend', () => {
          const pos = dropoffMarker.getLatLng();
          onDragDropoffRef.current?.({
            lat: Number(pos.lat.toFixed(5)),
            lng: Number(pos.lng.toFixed(5)),
            label: `نقطة وصول (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`,
          });
        });
      }
    }

    if (!pickup || !dropoff) {
      setRouteMetrics(null);
      if (pickup && !dropoff) {
        map.panTo([pickup.lat, pickup.lng], { animate: true });
      } else if (!pickup && dropoff) {
        map.panTo([dropoff.lat, dropoff.lng], { animate: true });
      }
      return;
    }

    const roadFallbackCalc = computeLegMetrics(pickup, dropoff, 24);

    const drawRoadPolyline = (latLngs: L.LatLngExpression[]) => {
      if (cancelled) return;
      L.polyline(latLngs, {
        color: '#ffffff',
        weight: 8,
        opacity: 0.92,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);

      L.polyline(latLngs, {
        color: '#1a73e8',
        weight: 5,
        opacity: 0.96,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);
    };

    // Smoothly fit route points on screen
    const routeBounds = L.latLngBounds(
      [pickup.lat, pickup.lng],
      [dropoff.lat, dropoff.lng]
    );
    map.fitBounds(routeBounds, { padding: [52, 52], maxZoom: 17, animate: true });

    // Check cached actual road path synchronously first
    const cachedRoute = getCachedRoadRoute(pickup, dropoff);
    if (cachedRoute) {
      drawRoadPolyline(cachedRoute.points);
      setRouteMetrics({
        distanceKm: cachedRoute.distanceKm,
        durationMin: cachedRoute.durationMin,
        status: 'road',
      });
      return () => {
        cancelled = true;
      };
    }

    setRouteMetrics({
      distanceKm: roadFallbackCalc.distanceKm,
      durationMin: roadFallbackCalc.etaMinutes,
      status: 'loading',
    });

    const controller = new AbortController();
    void fetchRealRoadRoute(pickup, dropoff, controller.signal).then((route) => {
      if (cancelled) return;
      if (route) {
        drawRoadPolyline(route.points);
        setRouteMetrics({
          distanceKm: route.distanceKm,
          durationMin: route.durationMin,
          status: 'road',
        });
      } else {
        // Never draw a straight line cutting across buildings when road routing is unreachable
        setRouteMetrics({
          distanceKm: roadFallbackCalc.distanceKm,
          durationMin: roadFallbackCalc.etaMinutes,
          status: 'unavailable',
        });
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [pickup, dropoff, routeRetryNonce]);

  // Render BOTH live Driver & Rider locations + real road route between driver and target
  useEffect(() => {
    const layer = driverMarkerLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;

    let cancelled = false;
    layer.clearLayers();

    if (trackedRiderLocation) {
      const riderIcon = L.divIcon({
        className: 'tracked-rider-pin',
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
            <div style="background:#1d4ed8;color:#fff;padding:4px 10px;border-radius:9999px;border:2px solid #fff;box-shadow:0 6px 14px rgba(29,78,216,0.45);font-family:'IBM Plex Sans Arabic',sans-serif;font-size:11px;font-weight:800;white-space:nowrap;">
              🧍 الراكب: ${trackedRiderLocation.riderName || 'العميل'}
            </div>
            <div style="width:15px;height:15px;margin-top:3px;border-radius:9999px;background:#2563eb;border:3px solid #fff;box-shadow:0 0 0 6px rgba(37,99,235,0.25);"></div>
          </div>
        `,
        iconSize: [140, 48],
        iconAnchor: [70, 42],
      });

      L.marker([trackedRiderLocation.lat, trackedRiderLocation.lng], {
        icon: riderIcon,
        zIndexOffset: 840,
      }).addTo(layer);
    }

    if (!trackedDriverLocation) {
      driverRoadCasingRef.current?.remove();
      driverRoadLineRef.current?.remove();
      driverRoadCasingRef.current = null;
      driverRoadLineRef.current = null;
      return;
    }

    const driverIcon = L.divIcon({
      className: 'tracked-driver-pin',
      html: `
        <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
          <div style="background:#0f172a;color:#fff;padding:4px 10px;border-radius:9999px;border:2px solid #34d399;box-shadow:0 6px 16px rgba(15,23,42,0.45);font-family:'IBM Plex Sans Arabic',sans-serif;font-size:11px;font-weight:800;white-space:nowrap;">
            🚕 السائق: ${trackedDriverLocation.driverName || 'في الطريق'}
          </div>
          <div style="width:16px;height:16px;margin-top:3px;border-radius:9999px;background:#10b981;border:3px solid #fff;box-shadow:0 0 0 6px rgba(16,185,129,0.28);"></div>
        </div>
      `,
      iconSize: [145, 48],
      iconAnchor: [72, 42],
    });

    L.marker([trackedDriverLocation.lat, trackedDriverLocation.lng], {
      icon: driverIcon,
      zIndexOffset: 860,
    }).addTo(layer);

    if (!trackedDriverLocation.targetCoord) {
      driverRoadCasingRef.current?.remove();
      driverRoadLineRef.current?.remove();
      driverRoadCasingRef.current = null;
      driverRoadLineRef.current = null;
      return;
    }

    // Keep existing road line mounted while refreshing so it never flashes straight lines across houses
    if (driverRoadCasingRef.current) {
      driverRoadCasingRef.current.addTo(layer);
    }
    if (driverRoadLineRef.current) {
      driverRoadLineRef.current.addTo(layer);
    }

    const controller = new AbortController();
    void fetchRealRoadRoute(
      trackedDriverLocation,
      trackedDriverLocation.targetCoord,
      controller.signal
    ).then((road) => {
      if (cancelled || !road) return;
      driverRoadCasingRef.current?.remove();
      driverRoadLineRef.current?.remove();

      driverRoadCasingRef.current = L.polyline(road.points, {
        color: '#ffffff',
        weight: 7,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);

      driverRoadLineRef.current = L.polyline(road.points, {
        color: '#059669',
        weight: 4.5,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [trackedDriverLocation, trackedRiderLocation]);

  useEffect(() => {
    if (!focusDriverTrigger || !mapRef.current) return;
    const map = mapRef.current;
    const pts: Array<[number, number]> = [];
    if (trackedDriverLocation) {
      pts.push([trackedDriverLocation.lat, trackedDriverLocation.lng]);
      if (trackedDriverLocation.targetCoord) {
        pts.push([trackedDriverLocation.targetCoord.lat, trackedDriverLocation.targetCoord.lng]);
      }
    }
    if (trackedRiderLocation) {
      pts.push([trackedRiderLocation.lat, trackedRiderLocation.lng]);
    }
    if (pts.length >= 2) {
      map.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 17, animate: true });
    } else if (pts.length === 1) {
      map.setView(pts[0], 16.5, { animate: true });
    }
  }, [focusDriverTrigger, trackedDriverLocation, trackedRiderLocation]);

  const handleRecenter = () => {
    mapRef.current?.setView([MAP_CENTER.lat, MAP_CENTER.lng], MAP_CONFIG.defaultZoom, {
      animate: true,
    });
  };

  const handleLocateMe = () => {
    if (!navigator.geolocation || !mapRef.current) {
      setGpsError('تحديد الموقع غير مدعوم في هذا المتصفح.');
      window.setTimeout(() => setGpsError(null), 3000);
      return;
    }

    setLocatingGps(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const { latitude, longitude } = pos.coords;
        const map = mapRef.current;
        const locLayer = userLocationLayerRef.current;
        if (!map || !locLayer) return;

        locLayer.clearLayers();
        const bounds = L.latLngBounds(
          [MAP_CENTER.lat - 0.12, MAP_CENTER.lng - 0.12],
          [MAP_CENTER.lat + 0.12, MAP_CENTER.lng + 0.12]
        );
        const targetLatLng = L.latLng(latitude, longitude);

        if (!bounds.contains(targetLatLng)) {
          setGpsError('موقعك الحالي خارج نطاق القرية — تم التوجيه لمركز القرية.');
          window.setTimeout(() => setGpsError(null), 3500);
          handleRecenter();
          return;
        }

        const blueDot = L.divIcon({
          className: 'user-gps-dot',
          html: `<div style="width:16px;height:16px;border-radius:9999px;background:#1a73e8;border:3px solid #fff;box-shadow:0 0 0 6px rgba(26,115,232,0.22);"></div>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        });
        L.marker([latitude, longitude], { icon: blueDot, zIndexOffset: 700 }).addTo(locLayer);
        map.setView([latitude, longitude], 16, { animate: true });
      },
      () => {
        setLocatingGps(false);
        setGpsError('تعذر قراءة موقعك الحالي (تأكد من تفعيل GPS).');
        window.setTimeout(() => setGpsError(null), 3500);
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  const handlePrecache = async () => {
    if (cachingProgress) return;
    setCacheFinished(false);
    await precacheVillageTiles((done, total) => {
      setCachingProgress({ done, total });
    });
    const count = await getTileCacheCount();
    setCachedTileCount(count);
    setCachingProgress(null);
    setCacheFinished(true);
    window.setTimeout(() => setCacheFinished(false), 3500);
  };

  const filteredLandmarks = searchQuery.trim()
    ? landmarks.filter(
        (lm) =>
          lm.name.includes(searchQuery.trim()) ||
          lm.keywords.some((k) => k.includes(searchQuery.trim()))
      )
    : landmarks.slice(0, 6);

  const driverEtaBadge =
    trackedDriverLocation && trackedDriverLocation.targetCoord
      ? computeLegMetrics(trackedDriverLocation, trackedDriverLocation.targetCoord, 22)
      : null;

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[900] h-[100dvh] w-screen overflow-hidden bg-slate-100'
          : `relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm ${className}`
      }
    >
      <div
        ref={containerRef}
        className={`h-full w-full ${pickTarget ? 'cursor-crosshair' : 'cursor-grab'}`}
      />

      {/* Active map picking instruction */}
      {pickTarget && (
        <div className="pointer-events-none absolute top-3 right-3 left-16 z-[400] flex justify-start">
          <div className="rounded-xl bg-slate-900/90 px-3.5 py-2 text-xs font-semibold text-white shadow-md backdrop-blur-sm">
            {pickTarget === 'pickup' && 'اضغط على الخريطة أو اسحب الدبوس لتحديد نقطة الانطلاق'}
            {pickTarget === 'dropoff' && 'اضغط على الخريطة أو اسحب الدبوس لتحديد نقطة الوصول'}
            {pickTarget === 'admin_landmark' && 'اضغط على الخريطة لتحديد إحداثيات المعلم الجديد'}
          </div>
        </div>
      )}

      {/* Top-Left Google-style Controls: Fullscreen, Search, Zoom +/-, Locate Me */}
      <div className="absolute top-3 left-3 z-[400] flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setIsFullscreen((v) => !v)}
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white/95 text-slate-800 shadow-md backdrop-blur-sm hover:bg-slate-50 active:scale-[0.97]"
          title={isFullscreen ? 'تصغير الخريطة' : 'ملء الشاشة'}
          aria-label={isFullscreen ? 'تصغير الخريطة' : 'ملء الشاشة'}
        >
          {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={() => setSearchOpen((v) => !v)}
          className={`flex h-10 w-10 items-center justify-center rounded-xl border shadow-md backdrop-blur-sm transition active:scale-[0.97] ${
            searchOpen
              ? 'border-emerald-700 bg-emerald-700 text-white'
              : 'border-slate-200 bg-white/95 text-slate-800 hover:bg-slate-50'
          }`}
          title="بحث سريع في المعالم"
          aria-label="بحث سريع في المعالم"
        >
          <Search className="h-4 w-4" />
        </button>

        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-md backdrop-blur-sm">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            className="flex h-10 w-10 items-center justify-center border-b border-slate-100 text-slate-800 hover:bg-slate-50 active:bg-slate-100"
            title="تكبير"
            aria-label="تكبير الخريطة"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            className="flex h-10 w-10 items-center justify-center text-slate-800 hover:bg-slate-50 active:bg-slate-100"
            title="تصغير"
            aria-label="تصغير الخريطة"
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleLocateMe}
          disabled={locatingGps}
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white/95 text-blue-600 shadow-md backdrop-blur-sm hover:bg-slate-50 active:scale-[0.97] disabled:opacity-60"
          title="تحديد موقعي الحالي"
          aria-label="تحديد موقعي الحالي"
        >
          <LocateFixed className={`h-4 w-4 ${locatingGps ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Quick In-Map Landmark Search Popover */}
      {searchOpen && (
        <div className="absolute top-3 right-3 left-16 z-[450] max-w-sm rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-xl backdrop-blur-md">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن معلم للانتقال إليه..."
              autoFocus
              className="min-h-[36px] w-full bg-transparent text-xs font-semibold text-slate-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 max-h-44 divide-y divide-slate-100 overflow-y-auto">
            {filteredLandmarks.map((lm) => (
              <button
                key={lm.id}
                type="button"
                onClick={() => {
                  mapRef.current?.setView([lm.lat, lm.lng], 16.5, { animate: true });
                  onMapClickRef.current(
                    {
                      lat: lm.lat,
                      lng: lm.lng,
                      label: lm.name,
                      landmarkId: lm.id,
                      zone_id: lm.zone_id,
                    },
                    lm
                  );
                  setSearchOpen(false);
                  setSearchQuery('');
                }}
                className="flex w-full items-center justify-between py-2 text-right text-xs font-semibold text-slate-800 hover:text-emerald-800"
              >
                <span>{lm.name}</span>
                <span className="text-[10px] text-slate-400">{CATEGORY_LABELS[lm.category]}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Top-Right Route Summary OR Live Tracked Driver Banner */}
      {!pickTarget && !searchOpen && (trackedDriverLocation || routeMetrics) && (
        <div className="absolute top-3 right-3 z-[400] space-y-1.5">
          {trackedDriverLocation && (
            <button
              type="button"
              onClick={() => {
                mapRef.current?.setView(
                  [trackedDriverLocation.lat, trackedDriverLocation.lng],
                  16.5,
                  { animate: true }
                );
              }}
              className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-slate-900/95 px-3 py-2 text-xs text-white shadow-md backdrop-blur-sm hover:bg-slate-900"
            >
              <Navigation className="h-3.5 w-3.5 text-emerald-400" />
              <div className="text-right">
                <div className="font-extrabold">
                  السائق: {trackedDriverLocation.driverName || 'في الطريق'}
                </div>
                {driverEtaBadge && (
                  <div className="text-[10px] text-emerald-300 tabular-nums">
                    يبعد {driverEtaBadge.distanceKm} كم · الوصول خلال {driverEtaBadge.etaMinutes} د
                  </div>
                )}
              </div>
            </button>
          )}

          {routeMetrics && (
            <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-md backdrop-blur-sm">
              <div className="flex items-center gap-2 font-extrabold text-slate-900 tabular-nums">
                <span className="text-blue-700">{routeMetrics.durationMin} دقيقة</span>
                <span className="text-slate-300">·</span>
                <span>{routeMetrics.distanceKm} كم</span>
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-[10px] font-semibold text-slate-500">
                <span>
                  {routeMetrics.status === 'road' && 'مسار الطرق الفعلي'}
                  {routeMetrics.status === 'loading' && 'جاري تحميل مسار الطرق...'}
                  {routeMetrics.status === 'unavailable' && 'تعذر تحميل مسار الطرق'}
                </span>
                {routeMetrics.status === 'unavailable' && (
                  <button
                    type="button"
                    onClick={() => setRouteRetryNonce((n) => n + 1)}
                    className="font-bold text-emerald-700 underline"
                  >
                    إعادة المحاولة
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* GPS status notice */}
      {gpsError && (
        <div className="pointer-events-none absolute bottom-16 right-3 z-[400] rounded-xl bg-slate-900/90 px-3 py-1.5 text-[11px] font-semibold text-white shadow-md">
          {gpsError}
        </div>
      )}

      {/* Map Floating Controls (bottom right & bottom left) */}
      <div className="absolute bottom-3 right-3 left-3 z-[400] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Google-like Layer Style Switcher */}
          <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-white/95 p-0.5 shadow-md backdrop-blur-sm">
            <button
              type="button"
              onClick={() => setMapStyle('streets')}
              className={`flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition ${
                mapStyle === 'streets'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              <span>خريطة</span>
            </button>
            <button
              type="button"
              onClick={() => setMapStyle('satellite')}
              className={`flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition ${
                mapStyle === 'satellite'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Satellite className="h-3.5 w-3.5" />
              <span>قمر صناعي</span>
            </button>
            <button
              type="button"
              onClick={() => setMapStyle('osm')}
              className={`flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition ${
                mapStyle === 'osm'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>تفصيلية</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleRecenter}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-2.5 text-xs font-semibold text-slate-800 shadow-md backdrop-blur-sm transition hover:bg-white active:scale-[0.98]"
            title="العودة لمركز القرية"
          >
            <Compass className="h-4 w-4 text-emerald-700" />
            <span>مركز القرية</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handlePrecache}
          disabled={!!cachingProgress}
          className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-2.5 text-xs font-semibold text-slate-800 shadow-md backdrop-blur-sm transition hover:bg-white disabled:opacity-75 active:scale-[0.98]"
        >
          {cacheFinished ? (
            <>
              <Check className="h-4 w-4 text-emerald-700" />
              <span>تم الحفظ ({cachedTileCount})</span>
            </>
          ) : cachingProgress ? (
            <>
              <Layers className="h-4 w-4 text-amber-600" />
              <span className="tabular-nums">
                {cachingProgress.done}/{cachingProgress.total}
              </span>
            </>
          ) : (
            <>
              <Download className="h-4 w-4 text-emerald-700" />
              <span>حفظ بدون نت</span>
              {cachedTileCount > 0 && (
                <span className="text-slate-500 tabular-nums">({cachedTileCount})</span>
              )}
            </>
          )}
        </button>
      </div>
    </div>
  );
};
