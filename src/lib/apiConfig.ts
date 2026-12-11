import type { VehicleType } from '@/src/types/app';

export const GITHUB_RAW_CONFIG_URL =
  'https://gist.githubusercontent.com/samerkhalafalla/0d5a0ea9de3e38e0809b614cbc651672/raw/village-api.json';
export const REMOTE_CONFIG_URL = GITHUB_RAW_CONFIG_URL;
export const CUSTOM_API_URL_KEY = 'VILLAGE_API_URL';
export const CUSTOM_CONFIG_JSON_URL_KEY = 'VILLAGE_CONFIG_JSON_URL';
export const REMOTE_OPS_CONFIG_KEY = 'VILLAGE_REMOTE_OPS_CONFIG';
export const GITHUB_POLL_INTERVAL_MS = 15_000;

export type ApiUrlSource = 'remote' | 'localStorage' | 'manual' | 'none';

export interface ResolvedApiUrl {
  url: string;
  source: ApiUrlSource;
}

export interface ServerOperationalConfig {
  negotiationEnabled?: boolean;
  minFares?: Partial<Record<VehicleType, number>>;
  fetchedAt?: number;
}

export interface RemoteSyncResult {
  ok: boolean;
  syncedAt: number;
  url?: string;
  operationalConfig?: ServerOperationalConfig;
  message: string;
}

export interface HealthCheckResult {
  ok: boolean;
  checkedAt: number;
  url: string;
  status?: number;
  coordinates?: {
    lat?: number;
    lng?: number;
    label?: string;
  };
  message: string;
}

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeApiUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function getActiveRemoteConfigJsonUrl(): string {
  try {
    const custom = localStorage.getItem(CUSTOM_CONFIG_JSON_URL_KEY);
    if (custom && isValidHttpUrl(custom)) {
      return custom.trim();
    }
  } catch {
    // Ignore storage read error
  }
  return GITHUB_RAW_CONFIG_URL;
}

export function saveRemoteConfigJsonUrl(rawUrl: string): void {
  try {
    if (!rawUrl.trim()) {
      localStorage.removeItem(CUSTOM_CONFIG_JSON_URL_KEY);
      return;
    }
    if (isValidHttpUrl(rawUrl)) {
      localStorage.setItem(CUSTOM_CONFIG_JSON_URL_KEY, rawUrl.trim());
    }
  } catch {
    // Ignore storage write error
  }
}

export function getStoredApiConfig(): ResolvedApiUrl {
  try {
    const saved = localStorage.getItem(CUSTOM_API_URL_KEY);
    if (saved && isValidHttpUrl(saved)) {
      return { url: normalizeApiUrl(saved), source: 'localStorage' };
    }
  } catch {
    // Ignore storage read error
  }
  return { url: '', source: 'none' };
}

export function saveCustomApiUrl(rawUrl: string): string {
  const normalized = normalizeApiUrl(rawUrl);
  try {
    localStorage.setItem(CUSTOM_API_URL_KEY, normalized);
  } catch {
    // Ignore storage write error
  }
  return normalized;
}

export function clearCustomApiUrl(): void {
  try {
    localStorage.removeItem(CUSTOM_API_URL_KEY);
  } catch {
    // Ignore storage remove error
  }
}

export function getStoredOperationalConfig(): ServerOperationalConfig | null {
  try {
    const raw = localStorage.getItem(REMOTE_OPS_CONFIG_KEY);
    if (raw) {
      return JSON.parse(raw) as ServerOperationalConfig;
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

function saveOperationalConfig(cfg: ServerOperationalConfig): void {
  try {
    localStorage.setItem(REMOTE_OPS_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore write error
  }
}

function parseOperationalConfig(data: Record<string, unknown>, syncedAt: number): ServerOperationalConfig {
  const cfg: ServerOperationalConfig = { fetchedAt: syncedAt };

  const rawNeg =
    data.negotiationEnabled ??
    data.negotiation_enabled ??
    data.allowNegotiation ??
    data.allow_negotiation ??
    data.enable_negotiation;
  if (typeof rawNeg === 'boolean') {
    cfg.negotiationEnabled = rawNeg;
  } else if (rawNeg === 1 || rawNeg === 'true') {
    cfg.negotiationEnabled = true;
  } else if (rawNeg === 0 || rawNeg === 'false') {
    cfg.negotiationEnabled = false;
  }

  const minFaresObj =
    (data.minFares as Record<string, unknown> | undefined) ??
    (data.min_fares as Record<string, unknown> | undefined);
  const minFares: Partial<Record<VehicleType, number>> = {};

  if (minFaresObj && typeof minFaresObj === 'object') {
    const m = Number(minFaresObj.motorcycle);
    const t = Number(minFaresObj.tuktuk);
    const c = Number(minFaresObj.car);
    if (Number.isFinite(m) && m > 0) minFares.motorcycle = m;
    if (Number.isFinite(t) && t > 0) minFares.tuktuk = t;
    if (Number.isFinite(c) && c > 0) minFares.car = c;
  } else {
    const singleMin = Number(data.minFare ?? data.min_fare);
    if (Number.isFinite(singleMin) && singleMin > 0) {
      minFares.motorcycle = singleMin;
      minFares.tuktuk = singleMin;
      minFares.car = singleMin;
    }
  }

  if (Object.keys(minFares).length > 0) {
    cfg.minFares = minFares;
  }

  return cfg;
}

export async function fetchRemoteApiConfig(): Promise<RemoteSyncResult> {
  const syncedAt = Date.now();
  const baseConfigUrl = getActiveRemoteConfigJsonUrl();
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const separator = baseConfigUrl.includes('?') ? '&' : '?';
  const requestUrl = `${baseConfigUrl}${separator}_=${syncedAt}_${randomSuffix}`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(requestUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (!res.ok) {
      console.warn('[API Config] تعذر جلب ملف village-api.json:', res.status, requestUrl);
      return {
        ok: false,
        syncedAt,
        message: `تعذر جلب ملف الإعدادات (${res.status}) — تم الإبقاء على آخر رابط محفوظ.`,
      };
    }

    const data = (await res.json()) as Record<string, unknown>;
    const rawApiUrl =
      typeof data?.apiUrl === 'string'
        ? data.apiUrl
        : typeof data?.baseApiUrl === 'string'
        ? data.baseApiUrl
        : typeof data?.base_url === 'string'
        ? data.base_url
        : '';

    const operationalConfig = parseOperationalConfig(data, syncedAt);
    if (
      operationalConfig.negotiationEnabled !== undefined ||
      operationalConfig.minFares !== undefined
    ) {
      saveOperationalConfig(operationalConfig);
    }

    if (!isValidHttpUrl(rawApiUrl)) {
      console.warn('[API Config] قيمة apiUrl داخل village-api.json غير صالحة:', rawApiUrl);
      return {
        ok: false,
        syncedAt,
        operationalConfig,
        message: 'حقل apiUrl داخل ملف الإعدادات غير صالح (يجب أن يبدأ بـ http:// أو https://).',
      };
    }

    const normalized = saveCustomApiUrl(rawApiUrl);
    console.log('[API Config] الرابط الذي تم جلبه من village-api.json:', normalized);
    return {
      ok: true,
      syncedAt,
      url: normalized,
      operationalConfig,
      message: `تم التحديث من ملف الإعدادات بنجاح: ${normalized}`,
    };
  } catch (err) {
    window.clearTimeout(timer);
    console.warn('[API Config] فشل الاتصال بملف الإعدادات عن بُعد:', err);
    return {
      ok: false,
      syncedAt,
      message: 'تعذر الوصول لملف village-api.json حالياً — يعتمد التطبيق على آخر رابط محفوظ.',
    };
  }
}

export function watchGitHubForNewApiUrl(options: {
  onUrlResolved: (url: string, syncResult: RemoteSyncResult) => void | Promise<void>;
  onSyncFailed?: (syncResult: RemoteSyncResult) => void;
  intervalMs?: number;
}): () => void {
  let disposed = false;
  let inFlight = false;

  const checkNow = async () => {
    if (disposed || inFlight) return;
    inFlight = true;
    try {
      const syncRes = await fetchRemoteApiConfig();
      if (disposed) return;
      if (syncRes.ok && syncRes.url) {
        await options.onUrlResolved(syncRes.url, syncRes);
      } else {
        options.onSyncFailed?.(syncRes);
      }
    } finally {
      inFlight = false;
    }
  };

  const handleFocus = () => {
    void checkNow();
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      void checkNow();
    }
  };

  // Run immediately on startup
  void checkNow();

  // Re-check when user returns to the window/tab and every 15 seconds
  window.addEventListener('focus', handleFocus);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  const timerId = window.setInterval(() => {
    void checkNow();
  }, options.intervalMs ?? GITHUB_POLL_INTERVAL_MS);

  return () => {
    disposed = true;
    window.removeEventListener('focus', handleFocus);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.clearInterval(timerId);
  };
}

function extractCoordinates(payload: unknown): HealthCheckResult['coordinates'] | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const obj = payload as Record<string, unknown>;

  const center =
    obj.center && typeof obj.center === 'object'
      ? (obj.center as Record<string, unknown>)
      : obj.coordinates && typeof obj.coordinates === 'object'
      ? (obj.coordinates as Record<string, unknown>)
      : obj;

  const lat =
    typeof center.lat === 'number'
      ? center.lat
      : typeof center.latitude === 'number'
      ? center.latitude
      : undefined;
  const lng =
    typeof center.lng === 'number'
      ? center.lng
      : typeof center.lon === 'number'
      ? center.lon
      : typeof center.longitude === 'number'
      ? center.longitude
      : undefined;

  const label =
    typeof obj.village === 'string'
      ? obj.village
      : typeof obj.location === 'string'
      ? obj.location
      : undefined;

  if (lat !== undefined || lng !== undefined || label) {
    return { lat, lng, label };
  }
  return undefined;
}

export async function checkBackendHealth(baseUrl: string): Promise<HealthCheckResult> {
  const normalized = normalizeApiUrl(baseUrl);
  const checkedAt = Date.now();

  if (!isValidHttpUrl(normalized)) {
    return {
      ok: false,
      checkedAt,
      url: normalized,
      message: 'لا يوجد رابط سيرفر نشط حالياً — يعمل التطبيق بوضع المحاكاة المحلي.',
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(`${normalized}/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (!res.ok) {
      return {
        ok: false,
        checkedAt,
        url: normalized,
        status: res.status,
        message: `السيرفر استجاب برمز خطأ (${res.status})`,
      };
    }

    let coordinates: HealthCheckResult['coordinates'] | undefined;
    try {
      const json: unknown = await res.json();
      coordinates = extractCoordinates(json);
    } catch {
      // Plain text OK response
    }

    return {
      ok: true,
      checkedAt,
      url: normalized,
      status: res.status,
      coordinates,
      message: 'متصل بالسيرفر بنجاح',
    };
  } catch (err) {
    window.clearTimeout(timer);
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      checkedAt,
      url: normalized,
      message: isAbort
        ? 'انتهت مهلة الاتصال بالسيرفر (Timeout) — يعمل التطبيق بوضع المحاكاة المحلي'
        : 'تعذر الوصول إلى السيرفر (يعمل التطبيق بوضع المحاكاة المحلي)',
    };
  }
}
