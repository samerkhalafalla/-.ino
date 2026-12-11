/**
 * Organized Flask Backend API Service Layer (src/services/api.js)
 * Connects to Flask endpoints (/api/auth, /api/rides, /api/drivers, /api/admin/...)
 * with graceful timeout handling and localStorage fallback mock state support.
 */

const MOCK_FALLBACK_STATE_KEY = 'meshwry_mock_fallback_v1';

/**
 * Normalize & validate an HTTP(S) base URL
 * @param {string} raw
 * @returns {string}
 */
export function cleanBaseUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(trimmed)) return '';
  return trimmed;
}

/**
 * Low-level resilient fetch against the active Flask API URL.
 * Returns null cleanly when server is unreachable so caller falls back to local mock state.
 * @param {string} baseUrl
 * @param {string} path
 * @param {RequestInit} [init]
 * @returns {Promise<Response | null>}
 */
export async function requestBackendWithFallback(baseUrl, path, init = {}) {
  const normalized = cleanBaseUrl(baseUrl);
  if (!normalized) {
    return null;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  const cleanPath = path.startsWith('/') ? path : `/${path}`;

  try {
    const response = await fetch(`${normalized}${cleanPath}`, {
      ...init,
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!response.ok) {
      return null;
    }
    return response;
  } catch {
    window.clearTimeout(timer);
    return null;
  }
}

/**
 * Try primary Flask /api/* route first, then optional legacy route if provided.
 * @param {string} baseUrl
 * @param {string[]} paths
 * @param {RequestInit} [init]
 * @returns {Promise<Response | null>}
 */
export async function requestFirstAvailable(baseUrl, paths, init = {}) {
  for (const p of paths) {
    const res = await requestBackendWithFallback(baseUrl, p, init);
    if (res) return res;
  }
  return null;
}

/**
 * Read localStorage fallback state when Flask API is offline.
 * @returns {Record<string, any> | null}
 */
export function readFallbackMockState() {
  try {
    const raw = localStorage.getItem(MOCK_FALLBACK_STATE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Persist fallback mock snapshot to localStorage.
 * @param {Record<string, any>} snapshot
 */
export function writeFallbackMockState(snapshot) {
  try {
    localStorage.setItem(MOCK_FALLBACK_STATE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Standard Flask API client wrapping /api/auth, /api/rides, /api/drivers, /api/admin/*
 * @param {string} baseUrl
 */
export function createMeshwryApiClient(baseUrl) {
  const jsonHeaders = { 'Content-Type': 'application/json' };

  return {
    // 1. Auth
    authLogin(payload) {
      return requestFirstAvailable(baseUrl, ['/api/auth', '/auth/login'], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },

    // 2. Rides & Negotiation
    getRides(query = '') {
      const suffix = query ? `?${query}` : '';
      return requestFirstAvailable(baseUrl, [`/api/rides${suffix}`, `/orders${suffix}`]);
    },
    getPendingRides() {
      return requestFirstAvailable(baseUrl, ['/api/rides?status=pending', '/orders/pending']);
    },
    createRide(payload) {
      return requestFirstAvailable(baseUrl, ['/api/rides', '/orders'], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    calculateFare(payload) {
      return requestFirstAvailable(baseUrl, ['/api/rides/estimate', '/calculate-fare'], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    getRideOffers(rideId) {
      return requestFirstAvailable(baseUrl, [
        `/api/rides/${rideId}/offers`,
        `/orders/${rideId}/offers`,
      ]);
    },
    submitRideOffer(rideId, payload) {
      return requestFirstAvailable(baseUrl, [
        `/api/rides/${rideId}/offers`,
        `/orders/${rideId}/offers`,
      ], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    acceptRideOffer(rideId, payload) {
      return requestFirstAvailable(baseUrl, [
        `/api/rides/${rideId}/accept`,
        `/orders/${rideId}/accept-offer`,
      ], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    rejectRideOffer(rideId, offerId) {
      return requestFirstAvailable(baseUrl, [
        `/api/rides/${rideId}/offers/${offerId}/reject`,
        `/orders/${rideId}/offers/${offerId}/reject`,
      ], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ status: 'rejected' }),
      });
    },
    updateRideStatus(rideId, status, payload = {}) {
      const legacyMap = {
        accepted: `/orders/${rideId}/accept`,
        arrived: `/orders/${rideId}/arrived`,
        in_progress: `/orders/${rideId}/start`,
        completed: `/orders/${rideId}/complete`,
        cancelled: `/orders/${rideId}/cancel`,
      };
      const paths = [`/api/rides/${rideId}/status`];
      if (legacyMap[status]) paths.push(legacyMap[status]);
      return requestFirstAvailable(baseUrl, paths, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ status, ...payload }),
      });
    },
    updateRiderLocation(rideId, payload) {
      return requestFirstAvailable(baseUrl, [
        `/api/rides/${rideId}/rider-location`,
        `/orders/${rideId}/rider-location`,
      ], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },

    // 3. Drivers & KYC
    getDrivers() {
      return requestFirstAvailable(baseUrl, ['/api/drivers', '/drivers']);
    },
    registerDriverKyc(payload) {
      return requestFirstAvailable(baseUrl, ['/api/drivers/register', '/drivers/register'], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    updateDriverAvailability(driverId, isAvailable) {
      return requestFirstAvailable(baseUrl, [
        `/api/drivers/${driverId}/availability`,
        `/drivers/${driverId}/availability`,
      ], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ is_available: isAvailable }),
      });
    },
    updateDriverLocation(driverId, payload) {
      return requestFirstAvailable(baseUrl, [
        `/api/drivers/${driverId}/location`,
        `/drivers/${driverId}/location`,
      ], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },

    // 4. Admin Dashboard Routes (/api/admin/*)
    adminLogin(payload) {
      return requestFirstAvailable(baseUrl, ['/api/admin/login', '/admin/login'], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    adminSetupOwner(payload) {
      return requestFirstAvailable(baseUrl, ['/api/admin/setup', '/admin/setup-owner'], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    adminOverview() {
      return requestFirstAvailable(baseUrl, ['/api/admin/overview', '/admin/overview']);
    },
    adminUpdateDriverStatus(driverId, payload) {
      return requestFirstAvailable(baseUrl, [
        `/api/admin/drivers/${driverId}/status`,
        `/admin/drivers/${driverId}/activate`,
      ], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    adminTopUpDriverWallet(driverId, payload) {
      return requestFirstAvailable(baseUrl, [
        `/api/admin/drivers/${driverId}/wallet`,
        `/admin/drivers/${driverId}/wallet/topup`,
      ], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    adminUpdatePassengerStatus(passengerId, payload) {
      return requestFirstAvailable(baseUrl, [
        `/api/admin/passengers/${passengerId}/status`,
        `/admin/passengers/${passengerId}/status`,
      ], {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    adminUpdateSettings(payload) {
      return requestFirstAvailable(baseUrl, ['/api/admin/settings', '/settings'], {
        method: 'PUT',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    ownerUpdateUser(userId, payload) {
      return requestFirstAvailable(baseUrl, [`/api/owner/users/${userId}`, `/admin/users/${userId}`], {
        method: 'PUT',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
    ownerDeleteUser(userId, payload = {}) {
      return requestFirstAvailable(baseUrl, [`/api/owner/users/${userId}`, `/admin/users/${userId}`], {
        method: 'DELETE',
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
    },
  };
}
