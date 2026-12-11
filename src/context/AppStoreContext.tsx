import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useApiConfig } from '@/src/context/ApiConfigContext';
import {
  extractArray,
  normalizeDriverFromApi,
  normalizeLandmarkFromApi,
  normalizeOfferFromApi,
  normalizeOrderFromApi,
} from '@/src/lib/backendAdapter';
import {
  DEFAULT_DRIVERS,
  DEFAULT_LANDMARKS,
  DEFAULT_PRICING_SETTINGS,
} from '@/src/lib/constants';
import { loadAppStateFromIDB, saveAppStateToIDB } from '@/src/lib/tileCache';
import {
  hashPassword,
  normalizeDigits,
  validateEgyptianPhone,
  validateNationalId,
  verifyPasswordHash,
} from '@/src/lib/authCrypto';
import { createMeshwryApiClient, writeFallbackMockState } from '@/src/services/api.js';
import type {
  AdminAccount,
  AuthSession,
  Driver,
  DriverOffer,
  DriverVerificationStatus,
  Landmark,
  Order,
  PricingSettings,
  RiderAccount,
  SupabaseConfig,
  VehicleType,
  WalletTransaction,
} from '@/src/types/app';

const STORAGE_KEY = 'tawsila_kfs_store_v1';
const SESSION_STORAGE_KEY = 'tawsila_kfs_session_v1';
const PERSISTED_USER_KEY = 'meshwry_user_session_v1';
const ADMIN_SESSION_KEY = 'meshwry_admin_session_v1';
const SYNC_CHANNEL_NAME = 'tawsila_kfs_broadcast_v1';

interface PersistedState {
  landmarks: Landmark[];
  settings: PricingSettings;
  drivers: Driver[];
  orders: Order[];
  transactions: WalletTransaction[];
  adminAccounts: AdminAccount[];
  riderAccounts: RiderAccount[];
  supabaseConfig: SupabaseConfig;
  historyClearedAt?: number;
  deletedMemberIds: string[];
}

const DEFAULT_SUPABASE_CONFIG: SupabaseConfig = {
  url: '',
  anonKey: '',
  enabled: false,
};

function getInitialAuthSession(): AuthSession | null {
  try {
    const raw =
      sessionStorage.getItem(SESSION_STORAGE_KEY) || localStorage.getItem(PERSISTED_USER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AuthSession;
      if (parsed && parsed.role) return parsed;
    }
  } catch {
    // Ignore malformed session storage
  }
  return null;
}

function getInitialAdminSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(ADMIN_SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AuthSession;
      if (parsed && parsed.role === 'admin') return parsed;
    }
  } catch {
    // Ignore malformed admin session storage
  }
  return null;
}

function normalizeDriversSeed(list?: Driver[], deletedIds: string[] = []): Driver[] {
  const deletedSet = new Set(deletedIds);
  const source = list !== undefined ? list : DEFAULT_DRIVERS;
  return source
    .filter((d) => !deletedSet.has(d.id))
    .map((d) => ({
      ...d,
      verificationStatus:
        d.verificationStatus ?? (d.isActive ? ('approved' as const) : ('pending' as const)),
    }));
}

function getInitialState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const deletedMemberIds = parsed.deletedMemberIds ?? [];
      const deletedSet = new Set(deletedMemberIds);
      return {
        landmarks: parsed.landmarks?.length ? parsed.landmarks : DEFAULT_LANDMARKS,
        settings: parsed.settings
          ? {
              ...DEFAULT_PRICING_SETTINGS,
              ...parsed.settings,
              negotiationEnabled: parsed.settings.negotiationEnabled ?? true,
              supportPhone: parsed.settings.supportPhone ?? DEFAULT_PRICING_SETTINGS.supportPhone,
              vehicles: {
                ...DEFAULT_PRICING_SETTINGS.vehicles,
                ...(parsed.settings.vehicles ?? {}),
              },
            }
          : DEFAULT_PRICING_SETTINGS,
        drivers: normalizeDriversSeed(parsed.drivers, deletedMemberIds),
        orders: parsed.orders ?? [],
        transactions: parsed.transactions ?? [],
        adminAccounts: parsed.adminAccounts ?? [],
        riderAccounts: (parsed.riderAccounts ?? []).filter((r) => !deletedSet.has(r.id)),
        supabaseConfig: parsed.supabaseConfig ?? DEFAULT_SUPABASE_CONFIG,
        historyClearedAt: parsed.historyClearedAt ?? 0,
        deletedMemberIds,
      };
    }
  } catch {
    // Fallback to defaults
  }

  return {
    landmarks: DEFAULT_LANDMARKS,
    settings: DEFAULT_PRICING_SETTINGS,
    drivers: DEFAULT_DRIVERS,
    orders: [],
    transactions: [],
    adminAccounts: [],
    riderAccounts: [],
    supabaseConfig: DEFAULT_SUPABASE_CONFIG,
    historyClearedAt: 0,
    deletedMemberIds: [],
  };
}

function mergeOrderWithExisting(srvOrder: Order, existing?: Order): Order {
  if (!existing) return srvOrder;

  const statusRank: Record<Order['status'], number> = {
    pending: 1,
    accepted: 2,
    arrived: 3,
    in_progress: 4,
    completed: 5,
    cancelled: 5,
  };

  const keepExistingStatus = statusRank[existing.status] > statusRank[srvOrder.status];
  const mergedOffers = mergeOffersLists(existing.offers ?? [], srvOrder.offers ?? []);

  return {
    ...srvOrder,
    status: keepExistingStatus ? existing.status : srvOrder.status,
    driverId: srvOrder.driverId || existing.driverId,
    driverName: srvOrder.driverName || existing.driverName,
    pickup: srvOrder.pickup.lat ? srvOrder.pickup : existing.pickup,
    dropoff: srvOrder.dropoff.lat ? srvOrder.dropoff : existing.dropoff,
    suggestedPrice:
      srvOrder.suggestedPrice > 0 ? srvOrder.suggestedPrice : existing.suggestedPrice,
    riderOfferPrice:
      srvOrder.riderOfferPrice > 0 ? srvOrder.riderOfferPrice : existing.riderOfferPrice,
    finalPrice:
      keepExistingStatus && existing.finalPrice > 0
        ? existing.finalPrice
        : srvOrder.finalPrice > 0
        ? srvOrder.finalPrice
        : existing.finalPrice,
    commissionAmount:
      keepExistingStatus && existing.commissionAmount > 0
        ? existing.commissionAmount
        : srvOrder.commissionAmount > 0
        ? srvOrder.commissionAmount
        : existing.commissionAmount,
    driverNetAmount:
      keepExistingStatus && existing.driverNetAmount > 0
        ? existing.driverNetAmount
        : srvOrder.driverNetAmount > 0
        ? srvOrder.driverNetAmount
        : existing.driverNetAmount,
    customerName: srvOrder.customerName || existing.customerName || 'راكب القرية',
    customerPhone: srvOrder.customerPhone || existing.customerPhone,
    driverLiveLocation: srvOrder.driverLiveLocation ?? existing.driverLiveLocation,
    riderLiveLocation: srvOrder.riderLiveLocation ?? existing.riderLiveLocation,
    offers: mergedOffers,
    arrivedAt: srvOrder.arrivedAt ?? existing.arrivedAt,
    startedAt: srvOrder.startedAt ?? existing.startedAt,
    completedAt: srvOrder.completedAt ?? existing.completedAt,
  };
}

function mergeDriverWithExisting(srvDriver: Driver, existing?: Driver): Driver {
  if (!existing) {
    return {
      ...srvDriver,
      mapAllowed: srvDriver.mapAllowed ?? srvDriver.isActive,
      verificationStatus:
        srvDriver.verificationStatus ?? (srvDriver.isActive ? 'approved' : 'pending'),
    };
  }
  return {
    ...srvDriver,
    username: srvDriver.username || existing.username,
    passwordHash: srvDriver.passwordHash || existing.passwordHash,
    nationalId: srvDriver.nationalId || existing.nationalId,
    documentName: srvDriver.documentName || existing.documentName,
    documentPreview: srvDriver.documentPreview || existing.documentPreview,
    verificationStatus:
      existing.verificationStatus ?? srvDriver.verificationStatus ?? 'approved',
    mapAllowed: srvDriver.mapAllowed ?? existing.mapAllowed ?? false,
    liveLocation:
      srvDriver.liveLocation &&
      (!existing.liveLocation || srvDriver.liveLocation.updatedAt >= existing.liveLocation.updatedAt)
        ? srvDriver.liveLocation
        : existing.liveLocation,
  };
}

function mergeOffersLists(localOffers: DriverOffer[], serverOffers: DriverOffer[]): DriverOffer[] {
  if (serverOffers.length === 0) return localOffers;

  const byDriver = new Map<string, DriverOffer>();
  localOffers.forEach((of) => {
    const key = of.driverId || of.id;
    byDriver.set(key, of);
  });

  serverOffers.forEach((srv) => {
    const key = srv.driverId || srv.id;
    const prev = byDriver.get(key);
    if (!prev) {
      byDriver.set(key, srv);
      return;
    }
    byDriver.set(key, {
      ...prev,
      ...srv,
      status: prev.status === 'rejected' ? 'rejected' : srv.status,
      offeredPrice: srv.offeredPrice > 0 ? srv.offeredPrice : prev.offeredPrice,
      driverName: srv.driverName !== 'سائق' ? srv.driverName : prev.driverName,
    });
  });

  return Array.from(byDriver.values()).sort((a, b) => b.createdAt - a.createdAt);
}

interface AuthResult {
  ok: boolean;
  error?: string;
}

interface AppStoreContextValue extends PersistedState {
  authSession: AuthSession | null;
  adminSession: AuthSession | null;
  isSyncingData: boolean;
  lastSyncedAt: number | null;
  // Unified Auth & Role Switching
  loginUnifiedUser: (params: {
    name: string;
    phone: string;
    initialMode?: 'customer' | 'driver';
  }) => Promise<AuthResult>;
  switchActiveMode: (mode: 'customer' | 'driver') => void;
  submitDriverVerification: (params: {
    nationalId: string;
    vehicleType: VehicleType;
    plateNumber: string;
    documentName?: string;
    documentPreview?: string;
  }) => Promise<AuthResult & { driver?: Driver }>;
  // Legacy & Role-specific helpers
  loginRider: (phone: string, name?: string) => AuthResult;
  loginDriver: (identifier: string, password: string) => Promise<AuthResult & { driver?: Driver }>;
  registerDriverAccount: (params: {
    name: string;
    username: string;
    password: string;
    phone: string;
    vehicleType: Driver['vehicleType'];
    plateNumber: string;
    nationalId?: string;
  }) => Promise<AuthResult & { driver?: Driver }>;
  setupOwnerAdmin: (params: {
    username: string;
    password: string;
    nationalId: string;
  }) => Promise<AuthResult & { admin?: AdminAccount }>;
  loginAdmin: (params: {
    username: string;
    password: string;
    nationalId: string;
  }) => Promise<AuthResult & { admin?: AdminAccount }>;
  createSubAdmin: (params: {
    username: string;
    password: string;
    nationalId: string;
  }) => Promise<AuthResult & { admin?: AdminAccount }>;
  deleteSubAdmin: (adminId: string) => Promise<AuthResult>;
  ownerUpdateUserAccount: (
    userId: string,
    params: {
      name?: string;
      phone?: string;
      password?: string;
      verificationStatus?: DriverVerificationStatus;
      vehicleType?: VehicleType;
      plateNumber?: string;
      isBanned?: boolean;
      isActive?: boolean;
    }
  ) => Promise<AuthResult>;
  ownerDeleteUserAccount: (userId: string) => Promise<AuthResult>;
  setDriverVerificationStatus: (
    driverId: string,
    status: DriverVerificationStatus
  ) => Promise<void>;
  toggleDriverMapAccess: (driverId: string) => void;
  toggleAdminActive: (adminId: string) => void;
  toggleAdminMapAccess: (adminId: string) => void;
  toggleRiderActive: (riderId: string) => void;
  banRider: (riderId: string, banned: boolean) => Promise<void>;
  toggleRiderMapAccess: (riderId: string) => void;
  logoutSession: () => void;
  logoutAdminSession: () => void;
  // Sync actions
  refreshAllFromBackend: () => Promise<void>;
  refreshPendingOrders: () => Promise<Order[]>;
  // Landmark actions
  addLandmark: (landmark: Omit<Landmark, 'id'>) => Promise<void>;
  updateLandmark: (landmark: Landmark) => Promise<void>;
  deleteLandmark: (id: string) => Promise<void>;
  // Pricing settings actions
  updateSettings: (settings: PricingSettings) => void;
  // Driver actions
  addDriver: (driver: Omit<Driver, 'id'> & { password?: string }) => Promise<Driver>;
  toggleDriverActive: (driverId: string) => Promise<void>;
  toggleDriverAvailability: (driverId: string) => void;
  topUpDriverWallet: (driverId: string, amount: number, note?: string) => Promise<void>;
  updateDriverLiveLocation: (driverId: string, lat: number, lng: number) => void;
  updateRiderLiveLocation: (orderId: string, lat: number, lng: number) => void;
  // Order workflow & InDrive negotiation actions
  createOrder: (order: Omit<Order, 'id' | 'createdAt' | 'status'>) => Promise<Order>;
  fetchOrderOffers: (orderId: string) => Promise<DriverOffer[]>;
  submitDriverOffer: (params: {
    orderId: string;
    driverId: string;
    offeredPrice: number;
    etaMinutes: number;
  }) => Promise<DriverOffer | null>;
  acceptDriverOffer: (orderId: string, offerId: string) => Promise<void>;
  rejectDriverOffer: (orderId: string, offerId: string) => Promise<void>;
  acceptOrder: (orderId: string, driverId: string) => Promise<void>;
  markDriverArrived: (orderId: string) => void;
  startOrder: (orderId: string) => void;
  completeOrder: (orderId: string) => Promise<void>;
  cancelOrder: (orderId: string) => void;
  clearOrderHistory: () => void;
  // Supabase config & reset
  updateSupabaseConfig: (config: SupabaseConfig) => void;
  resetDemoData: () => void;
}

const AppStoreContext = createContext<AppStoreContextValue | null>(null);

export const AppStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<PersistedState>(getInitialState);
  const [authSession, setAuthSession] = useState<AuthSession | null>(getInitialAuthSession);
  const [adminSession, setAdminSession] = useState<AuthSession | null>(getInitialAdminSession);
  const [isSyncingData, setIsSyncingData] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const { activeApiUrl, health, remoteOperationalConfig, safeBackendFetch } = useApiConfig();

  const apiClient = useMemo(() => createMeshwryApiClient(activeApiUrl), [activeApiUrl]);

  const stateRef = useRef(state);
  stateRef.current = state;
  const authSessionRef = useRef(authSession);
  authSessionRef.current = authSession;
  const adminSessionRef = useRef(adminSession);
  adminSessionRef.current = adminSession;
  const ignoreNextStorageBroadcastRef = useRef(false);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const lastLocationPostAtRef = useRef<number>(0);
  const lastRiderLocPostAtRef = useRef<number>(0);

  // Sync operational flags from Server-Driven village-api.json
  useEffect(() => {
    if (!remoteOperationalConfig) return;
    setState((prev) => {
      let changed = false;
      const nextVehicles = { ...prev.settings.vehicles };
      let nextNeg = prev.settings.negotiationEnabled;

      if (
        typeof remoteOperationalConfig.negotiationEnabled === 'boolean' &&
        remoteOperationalConfig.negotiationEnabled !== prev.settings.negotiationEnabled
      ) {
        nextNeg = remoteOperationalConfig.negotiationEnabled;
        changed = true;
      }

      if (remoteOperationalConfig.minFares) {
        (['motorcycle', 'tuktuk', 'car'] as VehicleType[]).forEach((vId) => {
          const overrideMin = remoteOperationalConfig.minFares?.[vId];
          if (overrideMin && overrideMin > 0 && overrideMin !== nextVehicles[vId].minFare) {
            nextVehicles[vId] = { ...nextVehicles[vId], minFare: overrideMin };
            changed = true;
          }
        });
      }

      if (!changed) return prev;
      return {
        ...prev,
        settings: {
          ...prev.settings,
          negotiationEnabled: nextNeg,
          vehicles: nextVehicles,
        },
      };
    });
  }, [remoteOperationalConfig]);

  useEffect(() => {
    try {
      if (authSession) {
        const serialized = JSON.stringify(authSession);
        sessionStorage.setItem(SESSION_STORAGE_KEY, serialized);
        localStorage.setItem(PERSISTED_USER_KEY, serialized);
      } else {
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
        localStorage.removeItem(PERSISTED_USER_KEY);
      }
    } catch {
      // Ignore storage failures
    }
  }, [authSession]);

  useEffect(() => {
    try {
      if (adminSession) {
        sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession));
      } else {
        sessionStorage.removeItem(ADMIN_SESSION_KEY);
      }
    } catch {
      // Ignore storage failures
    }
  }, [adminSession]);

  useEffect(() => {
    let active = true;
    loadAppStateFromIDB<PersistedState>('main_store').then((idbState) => {
      if (active && idbState && !localStorage.getItem(STORAGE_KEY)) {
        const deletedIds = idbState.deletedMemberIds ?? [];
        const deletedSet = new Set(deletedIds);
        setState({
          ...idbState,
          deletedMemberIds: deletedIds,
          settings: {
            ...DEFAULT_PRICING_SETTINGS,
            ...(idbState.settings ?? {}),
            negotiationEnabled: idbState.settings?.negotiationEnabled ?? true,
            supportPhone: idbState.settings?.supportPhone ?? DEFAULT_PRICING_SETTINGS.supportPhone,
          },
          drivers: normalizeDriversSeed(idbState.drivers, deletedIds),
          adminAccounts: idbState.adminAccounts ?? [],
          riderAccounts: (idbState.riderAccounts ?? []).filter((r) => !deletedSet.has(r.id)),
        });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Cross-tab instant sync via BroadcastChannel & localStorage events
  useEffect(() => {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channelRef.current = ch;
      ch.onmessage = (evt) => {
        if (evt.data && typeof evt.data === 'object' && 'state' in evt.data) {
          ignoreNextStorageBroadcastRef.current = true;
          setState(evt.data.state as PersistedState);
        }
      };
    }

    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as PersistedState;
          ignoreNextStorageBroadcastRef.current = true;
          setState(parsed);
        } catch {
          // Ignore malformed JSON
        }
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
      channelRef.current?.close();
      channelRef.current = null;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      writeFallbackMockState({
        drivers: state.drivers,
        orders: state.orders,
        riderAccounts: state.riderAccounts,
        settings: state.settings,
        updatedAt: Date.now(),
      });
    } catch {
      // Ignore quota exceeded
    }
    void saveAppStateToIDB('main_store', state);

    if (ignoreNextStorageBroadcastRef.current) {
      ignoreNextStorageBroadcastRef.current = false;
    } else {
      channelRef.current?.postMessage({ state });
    }
  }, [state]);

  const refreshAllFromBackend = useCallback(async () => {
    setIsSyncingData(true);
    try {
      const [lmRes, drvRes, ordRes] = await Promise.all([
        safeBackendFetch('/landmarks'),
        apiClient.getDrivers(),
        apiClient.getRides(),
      ]);

      const nextPartial: Partial<PersistedState> = {};

      if (lmRes) {
        try {
          const json: unknown = await lmRes.json();
          const list = extractArray<Record<string, unknown>>(json, ['landmarks', 'data', 'items']);
          if (list.length > 0) {
            nextPartial.landmarks = list.map(normalizeLandmarkFromApi);
          }
        } catch {
          // Keep local landmarks
        }
      }

      if (drvRes) {
        try {
          const json: unknown = await drvRes.json();
          const list = extractArray<Record<string, unknown>>(json, ['drivers', 'data', 'items']);
          if (list.length > 0) {
            nextPartial.drivers = list.map(normalizeDriverFromApi);
          }
        } catch {
          // Keep local drivers
        }
      }

      if (ordRes) {
        try {
          const json: unknown = await ordRes.json();
          const list = extractArray<Record<string, unknown>>(json, [
            'rides',
            'orders',
            'data',
            'items',
            'results',
          ]);
          nextPartial.orders = list.map(normalizeOrderFromApi);
        } catch {
          // Keep local orders
        }
      }

      if (Object.keys(nextPartial).length > 0) {
        setState((prev) => {
          const clearedAt = prev.historyClearedAt ?? 0;
          let mergedOrders = prev.orders;
          let mergedDrivers = prev.drivers;

          if (nextPartial.drivers) {
            const deletedSet = new Set(prev.deletedMemberIds ?? []);
            const allowedServerDrivers = nextPartial.drivers.filter((d) => !deletedSet.has(d.id));
            const existingById = new Map(prev.drivers.map((d) => [d.id, d]));
            const serverIds = new Set(allowedServerDrivers.map((d) => d.id));
            const updatedFromSrv = allowedServerDrivers.map((srv) =>
              mergeDriverWithExisting(srv, existingById.get(srv.id))
            );
            const localOnlyRegistered = prev.drivers.filter(
              (d) =>
                !deletedSet.has(d.id) &&
                !serverIds.has(d.id) &&
                Boolean(d.username || d.nationalId)
            );
            mergedDrivers = [...updatedFromSrv, ...localOnlyRegistered];
          }

          if (nextPartial.orders) {
            const byId = new Map<string, Order>();
            prev.orders.forEach((o) => {
              byId.set(o.id, o);
            });
            nextPartial.orders.forEach((srvOrder) => {
              const isOldClearedHistory =
                (srvOrder.status === 'completed' || srvOrder.status === 'cancelled') &&
                srvOrder.createdAt <= clearedAt;
              if (isOldClearedHistory) return;

              const existing = byId.get(srvOrder.id);
              byId.set(srvOrder.id, mergeOrderWithExisting(srvOrder, existing));
            });
            mergedOrders = Array.from(byId.values()).sort((a, b) => b.createdAt - a.createdAt);
          }

          return {
            ...prev,
            ...nextPartial,
            drivers: mergedDrivers,
            orders: mergedOrders,
          };
        });
        setLastSyncedAt(Date.now());
      }
    } finally {
      setIsSyncingData(false);
    }
  }, [apiClient, safeBackendFetch]);

  const refreshPendingOrders = useCallback(async (): Promise<Order[]> => {
    const res = await apiClient.getPendingRides();
    if (!res) {
      return stateRef.current.orders.filter((o) => o.status === 'pending');
    }
    try {
      const json: unknown = await res.json();
      const list = extractArray<Record<string, unknown>>(json, [
        'rides',
        'orders',
        'data',
        'items',
        'results',
      ]);
      const normalized = list.map(normalizeOrderFromApi);
      setState((prev) => {
        const mergedMap = new Map<string, Order>();
        prev.orders.forEach((o) => {
          mergedMap.set(o.id, o);
        });
        normalized.forEach((srvOrder) => {
          const existing = mergedMap.get(srvOrder.id);
          mergedMap.set(srvOrder.id, mergeOrderWithExisting(srvOrder, existing));
        });
        return {
          ...prev,
          orders: Array.from(mergedMap.values()).sort((a, b) => b.createdAt - a.createdAt),
        };
      });
      setLastSyncedAt(Date.now());
      return normalized;
    } catch {
      return stateRef.current.orders.filter((o) => o.status === 'pending');
    }
  }, [apiClient]);

  useEffect(() => {
    if (!health?.ok) return;
    void refreshAllFromBackend();
  }, [health?.ok, health?.url, refreshAllFromBackend]);

  const addLandmark = useCallback(
    async (landmark: Omit<Landmark, 'id'>) => {
      const localLandmark: Landmark = {
        ...landmark,
        id: `lm-${Date.now().toString(36)}`,
      };
      setState((prev) => ({ ...prev, landmarks: [...prev.landmarks, localLandmark] }));

      const res = await safeBackendFetch('/landmarks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: landmark.name,
          zone_id: landmark.zone_id,
          category: landmark.category,
          lat: landmark.lat,
          lng: landmark.lng,
          is_partner: landmark.is_partner,
          keywords: landmark.keywords,
        }),
      });
      if (res) {
        try {
          const json = (await res.json()) as Record<string, unknown>;
          const createdRaw = (json.landmark as Record<string, unknown>) ?? json;
          if (createdRaw && (createdRaw.id || createdRaw.name)) {
            const serverLandmark = normalizeLandmarkFromApi(createdRaw);
            setState((prev) => ({
              ...prev,
              landmarks: prev.landmarks.map((lm) =>
                lm.id === localLandmark.id ? serverLandmark : lm
              ),
            }));
          }
        } catch {
          // Keep local landmark
        }
      }
    },
    [safeBackendFetch]
  );

  const updateLandmark = useCallback(
    async (updated: Landmark) => {
      setState((prev) => ({
        ...prev,
        landmarks: prev.landmarks.map((lm) => (lm.id === updated.id ? updated : lm)),
      }));
      await safeBackendFetch(`/landmarks/${updated.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    },
    [safeBackendFetch]
  );

  const deleteLandmark = useCallback(
    async (id: string) => {
      setState((prev) => ({
        ...prev,
        landmarks: prev.landmarks.filter((lm) => lm.id !== id),
      }));
      await safeBackendFetch(`/landmarks/${id}`, { method: 'DELETE' });
    },
    [safeBackendFetch]
  );

  const updateSettings = useCallback(
    (settings: PricingSettings) => {
      setState((prev) => ({ ...prev, settings }));
      void apiClient.adminUpdateSettings(settings);
    },
    [apiClient]
  );

  const addDriver = useCallback(
    async (driver: Omit<Driver, 'id'> & { password?: string }): Promise<Driver> => {
      const passwordHash = driver.password
        ? await hashPassword(driver.password)
        : driver.passwordHash;
      const localDriver: Driver = {
        name: driver.name,
        username: driver.username,
        passwordHash,
        phone: driver.phone,
        nationalId: driver.nationalId,
        documentName: driver.documentName,
        documentPreview: driver.documentPreview,
        vehicleType: driver.vehicleType,
        plateNumber: driver.plateNumber,
        verificationStatus: driver.verificationStatus ?? (driver.isActive ? 'approved' : 'pending'),
        isActive: driver.isActive,
        isAvailable: driver.isAvailable,
        mapAllowed: driver.mapAllowed ?? true,
        walletBalance: driver.walletBalance,
        liveLocation: driver.liveLocation,
        id: `drv-${Date.now().toString(36)}`,
        createdAt: Date.now(),
      };
      setState((prev) => ({ ...prev, drivers: [...prev.drivers, localDriver] }));

      const res = await safeBackendFetch('/api/drivers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: driver.name,
          username: driver.username,
          password: driver.password,
          phone: driver.phone,
          national_id: driver.nationalId,
          vehicle_type: driver.vehicleType,
          plate_number: driver.plateNumber,
          verification_status: localDriver.verificationStatus,
          is_active: driver.isActive,
          is_available: driver.isAvailable,
          map_allowed: localDriver.mapAllowed,
          wallet_balance: driver.walletBalance,
        }),
      });

      if (res) {
        try {
          const json = (await res.json()) as Record<string, unknown>;
          const createdRaw = (json.driver as Record<string, unknown>) ?? json;
          if (createdRaw && (createdRaw.id || createdRaw.name)) {
            const serverDriver = mergeDriverWithExisting(
              normalizeDriverFromApi(createdRaw),
              localDriver
            );
            setState((prev) => ({
              ...prev,
              drivers: prev.drivers.map((d) =>
                d.id === localDriver.id ? serverDriver : d
              ),
            }));
            return serverDriver;
          }
        } catch {
          // Keep local driver
        }
      }
      return localDriver;
    },
    [safeBackendFetch]
  );

  const setDriverVerificationStatus = useCallback(
    async (driverId: string, status: DriverVerificationStatus) => {
      const isApproved = status === 'approved';
      setState((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) =>
          d.id === driverId
            ? {
                ...d,
                verificationStatus: status,
                isActive: isApproved,
                isAvailable: isApproved ? d.isAvailable : false,
                mapAllowed: isApproved ? true : status === 'banned' ? false : d.mapAllowed,
              }
            : d
        ),
      }));

      await apiClient.adminUpdateDriverStatus(driverId, {
        verification_status: status,
        is_active: isApproved,
        map_allowed: isApproved,
      });
    },
    [apiClient]
  );

  const toggleDriverActive = useCallback(
    async (driverId: string) => {
      const target = stateRef.current.drivers.find((d) => d.id === driverId);
      const nextActive = target ? !target.isActive : true;
      await setDriverVerificationStatus(driverId, nextActive ? 'approved' : 'suspended');
    },
    [setDriverVerificationStatus]
  );

  const toggleDriverAvailability = useCallback(
    (driverId: string) => {
      let resolvedNext = false;
      setState((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) => {
          if (d.id !== driverId) return d;
          const nextAvailable = !d.isAvailable;
          const isApproved =
            d.verificationStatus !== 'pending' && d.verificationStatus !== 'banned';
          if (nextAvailable && (!d.isActive || !isApproved)) {
            resolvedNext = false;
            return { ...d, isAvailable: false };
          }
          resolvedNext = nextAvailable;
          return { ...d, isAvailable: nextAvailable };
        }),
      }));
      void apiClient.updateDriverAvailability(driverId, resolvedNext);
    },
    [apiClient]
  );

  const topUpDriverWallet = useCallback(
    async (driverId: string, amount: number, note = 'شحن يدوي من الإدارة') => {
      if (amount <= 0) return;
      setState((prev) => {
        const tx: WalletTransaction = {
          id: `tx-${Date.now().toString(36)}`,
          driverId,
          amount,
          type: 'topup',
          note,
          createdAt: Date.now(),
        };
        return {
          ...prev,
          drivers: prev.drivers.map((d) =>
            d.id === driverId
              ? { ...d, walletBalance: Number((d.walletBalance + amount).toFixed(2)) }
              : d
          ),
          transactions: [tx, ...prev.transactions],
        };
      });

      const res = await apiClient.adminTopUpDriverWallet(driverId, { amount, note });

      if (res) {
        try {
          const json = (await res.json()) as Record<string, unknown>;
          const updatedRaw = (json.driver as Record<string, unknown>) ?? json;
          if (
            updatedRaw &&
            (updatedRaw.wallet_balance !== undefined || updatedRaw.walletBalance !== undefined)
          ) {
            const serverBalance = Number(
              updatedRaw.wallet_balance ?? updatedRaw.walletBalance
            );
            if (Number.isFinite(serverBalance)) {
              setState((prev) => ({
                ...prev,
                drivers: prev.drivers.map((d) =>
                  d.id === driverId ? { ...d, walletBalance: serverBalance } : d
                ),
              }));
            }
          }
        } catch {
          // Keep optimistic balance
        }
      }
    },
    [apiClient]
  );

  const createOrder = useCallback(
    async (orderData: Omit<Order, 'id' | 'createdAt' | 'status'>): Promise<Order> => {
      const localOrder: Order = {
        ...orderData,
        id: `ORD-${Math.floor(1000 + Math.random() * 9000)}`,
        createdAt: Date.now(),
        status: 'pending',
        offers: [],
      };
      setState((prev) => ({ ...prev, orders: [localOrder, ...prev.orders] }));

      const res = await apiClient.createRide({
        service_type: orderData.serviceType,
        vehicle_type: orderData.vehicleType,
        pickup_lat: orderData.pickup.lat,
        pickup_lng: orderData.pickup.lng,
        pickup_label: orderData.pickup.label,
        pickup_zone: orderData.pickup.zone_id ?? 'village_center',
        dropoff_lat: orderData.dropoff.lat,
        dropoff_lng: orderData.dropoff.lng,
        dropoff_label: orderData.dropoff.label,
        dropoff_zone: orderData.dropoff.zone_id ?? 'village_center',
        pickup: orderData.pickup,
        dropoff: orderData.dropoff,
        extra_stops: orderData.extraStops,
        delivery_notes: orderData.deliveryNotes,
        cash_order_amount: orderData.cashOrderAmount,
        distance_km: orderData.distanceKm,
        is_outside_village: orderData.isOutsideVillage,
        night_surcharge_applied: orderData.nightSurchargeApplied,
        raw_price: orderData.rawPrice,
        suggested_price: orderData.suggestedPrice,
        rider_offer_price: orderData.riderOfferPrice,
        offered_price: orderData.riderOfferPrice,
        proposed_price: orderData.riderOfferPrice,
        price: orderData.riderOfferPrice,
        final_price: orderData.finalPrice,
        commission_amount: orderData.commissionAmount,
        driver_net_amount: orderData.driverNetAmount,
        customer_name: orderData.customerName,
        rider_name: orderData.customerName,
        customer_phone: orderData.customerPhone,
      });

      if (res) {
        try {
          const json = (await res.json()) as Record<string, unknown>;
          const createdRaw = (json.ride as Record<string, unknown>) ?? (json.order as Record<string, unknown>) ?? json;
          if (createdRaw && (createdRaw.id || createdRaw.order_id || createdRaw.ride_id)) {
            const rawWithId = {
              ...createdRaw,
              id: createdRaw.id ?? createdRaw.ride_id ?? createdRaw.order_id,
            };
            const serverOrder = normalizeOrderFromApi(rawWithId);
            const mergedOrder: Order = mergeOrderWithExisting(serverOrder, localOrder);
            setState((prev) => ({
              ...prev,
              orders: prev.orders.map((o) => (o.id === localOrder.id ? mergedOrder : o)),
            }));
            return mergedOrder;
          }
        } catch {
          // Keep local order
        }
      }

      return localOrder;
    },
    [apiClient]
  );

  const fetchOrderOffers = useCallback(
    async (orderId: string): Promise<DriverOffer[]> => {
      const existingOffers =
        stateRef.current.orders.find((o) => o.id === orderId)?.offers ?? [];
      const res = await apiClient.getRideOffers(orderId);
      if (!res) {
        return existingOffers;
      }
      try {
        const json: unknown = await res.json();
        const list = extractArray<Record<string, unknown>>(json, [
          'offers',
          'driver_offers',
          'data',
          'items',
          'results',
        ]);
        const normalized = list.map((item) => ({
          ...normalizeOfferFromApi(item),
          orderId,
        }));
        if (normalized.length === 0) {
          return existingOffers;
        }
        let resultOffers: DriverOffer[] = normalized;
        setState((prev) => ({
          ...prev,
          orders: prev.orders.map((o) => {
            if (o.id !== orderId) return o;
            const merged = mergeOffersLists(o.offers ?? [], normalized);
            resultOffers = merged;
            return { ...o, offers: merged };
          }),
        }));
        return resultOffers;
      } catch {
        return existingOffers;
      }
    },
    [apiClient]
  );

  const submitDriverOffer = useCallback(
    async (params: {
      orderId: string;
      driverId: string;
      offeredPrice: number;
      etaMinutes: number;
    }): Promise<DriverOffer | null> => {
      const driver = stateRef.current.drivers.find((d) => d.id === params.driverId);
      const targetOrder = stateRef.current.orders.find((o) => o.id === params.orderId);
      if (!driver || !targetOrder) return null;
      if (!driver.isActive || !driver.isAvailable) return null;
      if (driver.verificationStatus === 'pending' || driver.verificationStatus === 'banned') {
        return null;
      }
      if (driver.vehicleType !== targetOrder.vehicleType) return null;

      const minVehicleFare = stateRef.current.settings.vehicles[targetOrder.vehicleType]?.minFare ?? 5;
      const safePrice = Math.max(minVehicleFare, Math.round(params.offeredPrice));
      const safeEta = Math.max(1, Math.round(params.etaMinutes));

      const localOffer: DriverOffer = {
        id: `OFR-${Date.now().toString(36)}`,
        orderId: params.orderId,
        driverId: driver.id,
        driverName: driver.name,
        vehicleType: driver.vehicleType,
        offeredPrice: safePrice,
        etaMinutes: safeEta,
        status: 'pending',
        createdAt: Date.now(),
      };

      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => {
          if (o.id !== params.orderId) return o;
          const existing = (o.offers ?? []).filter((of) => of.driverId !== driver.id);
          return { ...o, offers: [localOffer, ...existing] };
        }),
      }));

      const res = await apiClient.submitRideOffer(params.orderId, {
        driver_id: driver.id,
        driver_name: driver.name,
        vehicle_type: driver.vehicleType,
        offered_price: safePrice,
        price: safePrice,
        offer_price: safePrice,
        eta_minutes: safeEta,
        eta: safeEta,
      });

      if (res) {
        try {
          const json = (await res.json()) as Record<string, unknown>;
          const offerRaw = (json.offer as Record<string, unknown>) ?? json;
          if (
            offerRaw &&
            (offerRaw.id || offerRaw.offer_id || offerRaw.offered_price !== undefined)
          ) {
            const parsedServer = normalizeOfferFromApi(offerRaw);
            const serverOffer: DriverOffer = {
              ...parsedServer,
              orderId: params.orderId,
              driverId: driver.id,
              driverName: strOr(offerRaw.driver_name, driver.name),
              vehicleType: driver.vehicleType,
              offeredPrice: parsedServer.offeredPrice > 0 ? parsedServer.offeredPrice : safePrice,
              etaMinutes: parsedServer.etaMinutes > 0 ? parsedServer.etaMinutes : safeEta,
            };
            setState((prev) => ({
              ...prev,
              orders: prev.orders.map((o) => {
                if (o.id !== params.orderId) return o;
                const filtered = (o.offers ?? []).filter(
                  (of) => of.id !== localOffer.id && of.driverId !== driver.id
                );
                return { ...o, offers: [serverOffer, ...filtered] };
              }),
            }));
            return serverOffer;
          }
        } catch {
          // Keep local offer
        }
      }

      return localOffer;
    },
    [apiClient]
  );

  const acceptDriverOffer = useCallback(
    async (orderId: string, offerId: string) => {
      const targetOrder = stateRef.current.orders.find((o) => o.id === orderId);
      const chosenOffer = targetOrder?.offers?.find((of) => of.id === offerId);
      if (!targetOrder || !chosenOffer) return;
      if (chosenOffer.vehicleType !== targetOrder.vehicleType) return;

      const agreedPrice =
        chosenOffer.offeredPrice > 0
          ? chosenOffer.offeredPrice
          : targetOrder.riderOfferPrice || targetOrder.suggestedPrice;

      setState((prev) => {
        const commissionAmount = Number(
          ((agreedPrice * prev.settings.commissionPercent) / 100).toFixed(2)
        );
        const driverNetAmount = Number((agreedPrice - commissionAmount).toFixed(2));

        const updatedOrders = prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          return {
            ...o,
            status: 'accepted' as const,
            driverId: chosenOffer.driverId,
            driverName: chosenOffer.driverName,
            finalPrice: agreedPrice,
            commissionAmount,
            driverNetAmount,
            offers: (o.offers ?? []).map((of) => ({
              ...of,
              status: of.id === offerId ? ('accepted' as const) : ('rejected' as const),
            })),
          };
        });

        return {
          ...prev,
          orders: updatedOrders,
        };
      });

      await apiClient.acceptRideOffer(orderId, {
        driver_id: chosenOffer.driverId,
        offer_id: offerId,
        final_price: agreedPrice,
        agreed_price: agreedPrice,
      });
    },
    [apiClient]
  );

  const rejectDriverOffer = useCallback(
    async (orderId: string, offerId: string) => {
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          return {
            ...o,
            offers: (o.offers ?? []).map((of) =>
              of.id === offerId ? { ...of, status: 'rejected' as const } : of
            ),
          };
        }),
      }));

      await apiClient.rejectRideOffer(orderId, offerId);
    },
    [apiClient]
  );

  const acceptOrder = useCallback(
    async (orderId: string, driverId: string) => {
      const targetOrder = stateRef.current.orders.find((o) => o.id === orderId);
      const targetDriver = stateRef.current.drivers.find((d) => d.id === driverId);
      if (!targetOrder || !targetDriver) return;
      if (!targetDriver.isActive || targetDriver.vehicleType !== targetOrder.vehicleType) return;

      setState((prev) => {
        const driver = prev.drivers.find((d) => d.id === driverId);
        if (!driver) return prev;
        return {
          ...prev,
          orders: prev.orders.map((o) =>
            o.id === orderId && o.status === 'pending'
              ? { ...o, status: 'accepted' as const, driverId: driver.id, driverName: driver.name }
              : o
          ),
        };
      });

      await apiClient.updateRideStatus(orderId, 'accepted', { driver_id: driverId });
    },
    [apiClient]
  );

  const markDriverArrived = useCallback(
    (orderId: string) => {
      const now = Date.now();
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId && o.status === 'accepted'
            ? { ...o, status: 'arrived' as const, arrivedAt: now }
            : o
        ),
      }));
      void apiClient.updateRideStatus(orderId, 'arrived', { arrived_at: now });
    },
    [apiClient]
  );

  const startOrder = useCallback(
    (orderId: string) => {
      const now = Date.now();
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId && (o.status === 'accepted' || o.status === 'arrived')
            ? { ...o, status: 'in_progress' as const, startedAt: now }
            : o
        ),
      }));
      void apiClient.updateRideStatus(orderId, 'in_progress', { started_at: now });
    },
    [apiClient]
  );

  const completeOrder = useCallback(
    async (orderId: string) => {
      const targetOrder = stateRef.current.orders.find((o) => o.id === orderId);
      setState((prev) => {
        const order = prev.orders.find((o) => o.id === orderId);
        if (!order || order.status === 'completed') return prev;
        const driverId = order.driverId;
        const commission = order.commissionAmount;

        const updatedOrders = prev.orders.map((o) =>
          o.id === orderId
            ? { ...o, status: 'completed' as const, completedAt: Date.now() }
            : o
        );

        if (!driverId) {
          return { ...prev, orders: updatedOrders };
        }

        const tx: WalletTransaction = {
          id: `tx-${Date.now().toString(36)}`,
          driverId,
          amount: -commission,
          type: 'commission',
          note: `خصم عمولة رحلة #${order.id}`,
          createdAt: Date.now(),
          orderId: order.id,
        };

        return {
          ...prev,
          orders: updatedOrders,
          drivers: prev.drivers.map((d) =>
            d.id === driverId
              ? {
                  ...d,
                  walletBalance: Number((d.walletBalance - commission).toFixed(2)),
                }
              : d
          ),
          transactions: [tx, ...prev.transactions],
        };
      });

      const res = await apiClient.updateRideStatus(orderId, 'completed', {
        driver_id: targetOrder?.driverId,
      });

      if (res) {
        void refreshAllFromBackend();
      }
    },
    [apiClient, refreshAllFromBackend]
  );

  const cancelOrder = useCallback(
    (orderId: string) => {
      // Zero-deduction policy: cancelling before completion never deducts wallet or commission
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId &&
          (o.status === 'pending' ||
            o.status === 'accepted' ||
            o.status === 'arrived' ||
            o.status === 'in_progress')
            ? { ...o, status: 'cancelled' as const }
            : o
        ),
      }));
      void apiClient.updateRideStatus(orderId, 'cancelled', {
        deduct_wallet: false,
        no_penalty: true,
      });
    },
    [apiClient]
  );

  const updateDriverLiveLocation = useCallback(
    (driverId: string, lat: number, lng: number) => {
      const updatedAt = Date.now();
      const loc = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), updatedAt };

      setState((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) =>
          d.id === driverId ? { ...d, liveLocation: loc } : d
        ),
        orders: prev.orders.map((o) =>
          o.driverId === driverId &&
          (o.status === 'accepted' || o.status === 'arrived' || o.status === 'in_progress')
            ? { ...o, driverLiveLocation: loc }
            : o
        ),
      }));

      if (updatedAt - lastLocationPostAtRef.current >= 4000) {
        lastLocationPostAtRef.current = updatedAt;
        void apiClient.updateDriverLocation(driverId, {
          lat: loc.lat,
          lng: loc.lng,
          updated_at: updatedAt,
        });
      }
    },
    [apiClient]
  );

  const updateRiderLiveLocation = useCallback(
    (orderId: string, lat: number, lng: number) => {
      const updatedAt = Date.now();
      const loc = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), updatedAt };

      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId &&
          (o.status === 'accepted' || o.status === 'arrived' || o.status === 'in_progress')
            ? { ...o, riderLiveLocation: loc }
            : o
        ),
      }));

      if (updatedAt - lastRiderLocPostAtRef.current >= 4000) {
        lastRiderLocPostAtRef.current = updatedAt;
        void apiClient.updateRiderLocation(orderId, {
          lat: loc.lat,
          lng: loc.lng,
          updated_at: updatedAt,
        });
      }
    },
    [apiClient]
  );

  const loginUnifiedUser = useCallback(
    async (params: {
      name: string;
      phone: string;
      initialMode?: 'customer' | 'driver';
    }): Promise<AuthResult> => {
      const cleanName = params.name.trim();
      if (cleanName.length < 2) {
        return { ok: false, error: 'يرجى إدخال الاسم (حرفان على الأقل).' };
      }
      const check = validateEgyptianPhone(params.phone);
      if (!check.ok) {
        return { ok: false, error: check.error };
      }

      const existingRider = stateRef.current.riderAccounts.find(
        (r) => normalizeDigits(r.phone) === check.normalized
      );
      if (existingRider?.isBanned || existingRider?.isActive === false) {
        return { ok: false, error: 'تم إيقاف أو حظر هذا الحساب من قِبل الإدارة.' };
      }

      localStorage.setItem('tawsila_customer_phone', check.normalized);
      localStorage.setItem('tawsila_customer_name', cleanName);

      setState((prev) => {
        const existing = prev.riderAccounts.find(
          (r) => normalizeDigits(r.phone) === check.normalized
        );
        if (existing) {
          return {
            ...prev,
            riderAccounts: prev.riderAccounts.map((r) =>
              r.id === existing.id ? { ...r, name: cleanName } : r
            ),
          };
        }
        const nextRider: RiderAccount = {
          id: `rdr-${Date.now().toString(36)}`,
          phone: check.normalized,
          name: cleanName,
          isActive: true,
          isBanned: false,
          mapAllowed: true,
          createdAt: Date.now(),
        };
        return {
          ...prev,
          riderAccounts: [nextRider, ...prev.riderAccounts],
        };
      });

      const matchedDriver = stateRef.current.drivers.find(
        (d) => normalizeDigits(d.phone) === check.normalized
      );

      await apiClient.authLogin({
        name: cleanName,
        phone: check.normalized,
        role: params.initialMode ?? 'customer',
      });

      setAuthSession({
        role: params.initialMode ?? 'customer',
        loggedInAt: Date.now(),
        riderPhone: check.normalized,
        riderName: cleanName,
        driverId: matchedDriver?.id,
        driverName: matchedDriver?.name,
      });

      return { ok: true };
    },
    [apiClient]
  );

  const switchActiveMode = useCallback((mode: 'customer' | 'driver') => {
    setAuthSession((prev) => {
      if (!prev) return prev;
      const phone = prev.riderPhone ? normalizeDigits(prev.riderPhone) : '';
      const matchedDriver =
        prev.driverId
          ? stateRef.current.drivers.find((d) => d.id === prev.driverId)
          : phone
          ? stateRef.current.drivers.find((d) => normalizeDigits(d.phone) === phone)
          : undefined;

      return {
        ...prev,
        role: mode,
        driverId: matchedDriver?.id ?? prev.driverId,
        driverName: matchedDriver?.name ?? prev.driverName,
      };
    });
  }, []);

  const submitDriverVerification = useCallback(
    async (params: {
      nationalId: string;
      vehicleType: VehicleType;
      plateNumber: string;
      documentName?: string;
      documentPreview?: string;
    }): Promise<AuthResult & { driver?: Driver }> => {
      const session = authSessionRef.current;
      if (!session || !session.riderPhone) {
        return { ok: false, error: 'يرجى تسجيل الدخول بالاسم ورقم الهاتف أولاً.' };
      }

      const nidCheck = validateNationalId(params.nationalId);
      if (!nidCheck.ok) {
        return { ok: false, error: nidCheck.error };
      }
      const cleanPlate = params.plateNumber.trim();
      if (cleanPlate.length < 2) {
        return { ok: false, error: 'يرجى إدخال رقم لوحة المركبة بشكل صحيح.' };
      }

      const cleanPhone = normalizeDigits(session.riderPhone);
      const cleanName = session.riderName?.trim() || 'كابتن مشواري';
      const existingDriver = stateRef.current.drivers.find(
        (d) =>
          (session.driverId && d.id === session.driverId) ||
          normalizeDigits(d.phone) === cleanPhone
      );

      const updatedOrNewDriver: Driver = existingDriver
        ? {
            ...existingDriver,
            name: cleanName,
            phone: cleanPhone,
            nationalId: nidCheck.normalized,
            vehicleType: params.vehicleType,
            plateNumber: cleanPlate,
            documentName: params.documentName || existingDriver.documentName,
            documentPreview: params.documentPreview || existingDriver.documentPreview,
            verificationStatus: 'pending',
            isActive: false,
            isAvailable: false,
            mapAllowed: false,
          }
        : {
            id: `drv-${Date.now().toString(36)}`,
            name: cleanName,
            phone: cleanPhone,
            nationalId: nidCheck.normalized,
            vehicleType: params.vehicleType,
            plateNumber: cleanPlate,
            documentName: params.documentName,
            documentPreview: params.documentPreview,
            verificationStatus: 'pending',
            isActive: false,
            isAvailable: false,
            mapAllowed: false,
            walletBalance: 0,
            createdAt: Date.now(),
          };

      setState((prev) => {
        const exists = prev.drivers.some((d) => d.id === updatedOrNewDriver.id);
        return {
          ...prev,
          drivers: exists
            ? prev.drivers.map((d) => (d.id === updatedOrNewDriver.id ? updatedOrNewDriver : d))
            : [updatedOrNewDriver, ...prev.drivers],
        };
      });

      const res = await apiClient.registerDriverKyc({
        name: updatedOrNewDriver.name,
        phone: updatedOrNewDriver.phone,
        national_id: updatedOrNewDriver.nationalId,
        vehicle_type: updatedOrNewDriver.vehicleType,
        plate_number: updatedOrNewDriver.plateNumber,
        document_name: updatedOrNewDriver.documentName,
        verification_status: 'pending',
        is_active: false,
        is_available: false,
        map_allowed: false,
      });

      let finalDriver = updatedOrNewDriver;
      if (res) {
        try {
          const json = (await res.json()) as Record<string, unknown>;
          const createdRaw = (json.driver as Record<string, unknown>) ?? json;
          if (createdRaw && (createdRaw.id || createdRaw.name)) {
            finalDriver = mergeDriverWithExisting(
              normalizeDriverFromApi(createdRaw),
              updatedOrNewDriver
            );
            setState((prev) => ({
              ...prev,
              drivers: prev.drivers.map((d) =>
                d.id === updatedOrNewDriver.id ? finalDriver : d
              ),
            }));
          }
        } catch {
          // Keep local pending driver
        }
      }

      setAuthSession((prev) =>
        prev
          ? {
              ...prev,
              role: 'driver',
              driverId: finalDriver.id,
              driverName: finalDriver.name,
            }
          : prev
      );

      return { ok: true, driver: finalDriver };
    },
    [apiClient]
  );

  const loginRider = useCallback((phone: string, name?: string): AuthResult => {
    const check = validateEgyptianPhone(phone);
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
    const cleanName = name?.trim() || localStorage.getItem('tawsila_customer_name') || 'راكب القرية';
    localStorage.setItem('tawsila_customer_phone', check.normalized);
    localStorage.setItem('tawsila_customer_name', cleanName);

    setState((prev) => {
      const existing = prev.riderAccounts.find(
        (r) => normalizeDigits(r.phone) === check.normalized
      );
      if (existing) {
        return {
          ...prev,
          riderAccounts: prev.riderAccounts.map((r) =>
            r.id === existing.id ? { ...r, name: cleanName } : r
          ),
        };
      }
      const nextRider: RiderAccount = {
        id: `rdr-${Date.now().toString(36)}`,
        phone: check.normalized,
        name: cleanName,
        isActive: true,
        isBanned: false,
        mapAllowed: true,
        createdAt: Date.now(),
      };
      return {
        ...prev,
        riderAccounts: [nextRider, ...prev.riderAccounts],
      };
    });

    setAuthSession({
      role: 'customer',
      loggedInAt: Date.now(),
      riderPhone: check.normalized,
      riderName: cleanName,
    });
    return { ok: true };
  }, []);

  const loginDriver = useCallback(
    async (identifier: string, password: string): Promise<AuthResult & { driver?: Driver }> => {
      const cleanId = normalizeDigits(identifier).toLowerCase();
      if (!cleanId || !password.trim()) {
        return { ok: false, error: 'يرجى إدخال اسم المستخدم (أو رقم الهاتف) وكلمة المرور.' };
      }

      const res = await safeBackendFetch('/drivers/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: identifier.trim(),
          phone: normalizeDigits(identifier),
          password,
        }),
      });

      if (res) {
        try {
          const json = (await res.json()) as Record<string, unknown>;
          const drvRaw = (json.driver as Record<string, unknown>) ?? json;
          if (drvRaw && (drvRaw.id || drvRaw.name)) {
            const existing = stateRef.current.drivers.find(
              (d) =>
                d.id === String(drvRaw.id) ||
                (d.username && d.username.toLowerCase() === cleanId) ||
                normalizeDigits(d.phone) === cleanId
            );
            const normalizedDriver = mergeDriverWithExisting(
              normalizeDriverFromApi(drvRaw),
              existing
            );
            setState((prev) => {
              const exists = prev.drivers.some((d) => d.id === normalizedDriver.id);
              return {
                ...prev,
                drivers: exists
                  ? prev.drivers.map((d) => (d.id === normalizedDriver.id ? normalizedDriver : d))
                  : [...prev.drivers, normalizedDriver],
              };
            });
            setAuthSession({
              role: 'driver',
              loggedInAt: Date.now(),
              riderPhone: normalizedDriver.phone,
              riderName: normalizedDriver.name,
              driverId: normalizedDriver.id,
              driverName: normalizedDriver.name,
            });
            return { ok: true, driver: normalizedDriver };
          }
          if (typeof json.error === 'string' && json.error.trim()) {
            return { ok: false, error: json.error };
          }
        } catch {
          // Fallback to local verification
        }
      }

      const matched = stateRef.current.drivers.find(
        (d) =>
          (d.username && d.username.toLowerCase() === cleanId) ||
          normalizeDigits(d.phone) === cleanId
      );
      if (!matched) {
        return { ok: false, error: 'لم يتم العثور على حساب سائق بهذه البيانات.' };
      }
      if (matched.passwordHash) {
        const valid = await verifyPasswordHash(password, matched.passwordHash);
        if (!valid) {
          return { ok: false, error: 'كلمة المرور غير صحيحة.' };
        }
      }

      setAuthSession({
        role: 'driver',
        loggedInAt: Date.now(),
        riderPhone: matched.phone,
        riderName: matched.name,
        driverId: matched.id,
        driverName: matched.name,
      });
      return { ok: true, driver: matched };
    },
    [safeBackendFetch]
  );

  const registerDriverAccount = useCallback(
    async (params: {
      name: string;
      username: string;
      password: string;
      phone: string;
      vehicleType: Driver['vehicleType'];
      plateNumber: string;
      nationalId?: string;
    }): Promise<AuthResult & { driver?: Driver }> => {
      const cleanName = params.name.trim();
      const cleanUsername = params.username.trim().toLowerCase();
      if (cleanName.length < 2) {
        return { ok: false, error: 'يرجى إدخال اسم السائق الكامل.' };
      }
      if (cleanUsername.length < 3) {
        return { ok: false, error: 'اسم المستخدم يجب أن يكون 3 أحرف على الأقل.' };
      }
      if (params.password.length < 4) {
        return { ok: false, error: 'كلمة المرور يجب أن تكون 4 أحرف أو أرقام على الأقل.' };
      }
      const phoneCheck = validateEgyptianPhone(params.phone);
      if (!phoneCheck.ok) {
        return { ok: false, error: phoneCheck.error };
      }

      const duplicate = stateRef.current.drivers.some(
        (d) =>
          (d.username && d.username.toLowerCase() === cleanUsername) ||
          normalizeDigits(d.phone) === phoneCheck.normalized
      );
      if (duplicate) {
        return { ok: false, error: 'اسم المستخدم أو رقم الموبايل مسجل لسائق آخر بالفعل.' };
      }

      const passwordHash = await hashPassword(params.password);
      const localDriver: Driver = {
        id: `drv-${Date.now().toString(36)}`,
        name: cleanName,
        username: cleanUsername,
        passwordHash,
        phone: phoneCheck.normalized,
        nationalId: params.nationalId,
        vehicleType: params.vehicleType,
        plateNumber: params.plateNumber.trim() || 'بدون لوحة',
        verificationStatus: 'pending',
        isActive: false,
        isAvailable: false,
        mapAllowed: false,
        walletBalance: 0,
        createdAt: Date.now(),
      };

      setState((prev) => ({ ...prev, drivers: [...prev.drivers, localDriver] }));

      let finalDriver = localDriver;
      const payload = {
        name: localDriver.name,
        username: cleanUsername,
        password: params.password,
        phone: localDriver.phone,
        national_id: params.nationalId,
        vehicle_type: localDriver.vehicleType,
        plate_number: localDriver.plateNumber,
        verification_status: 'pending',
        is_active: false,
        is_available: false,
        map_allowed: false,
        wallet_balance: 0,
      };

      const res = await apiClient.registerDriverKyc(payload);
      if (res) {
        try {
          const json = (await res.json()) as Record<string, unknown>;
          const createdRaw = (json.driver as Record<string, unknown>) ?? json;
          if (createdRaw && (createdRaw.id || createdRaw.name)) {
            finalDriver = mergeDriverWithExisting(normalizeDriverFromApi(createdRaw), localDriver);
            setState((prev) => ({
              ...prev,
              drivers: prev.drivers.map((d) => (d.id === localDriver.id ? finalDriver : d)),
            }));
          }
        } catch {
          // Keep local driver
        }
      }

      setAuthSession({
        role: 'driver',
        loggedInAt: Date.now(),
        riderPhone: finalDriver.phone,
        riderName: finalDriver.name,
        driverId: finalDriver.id,
        driverName: finalDriver.name,
      });

      return { ok: true, driver: finalDriver };
    },
    [apiClient]
  );

  const setupOwnerAdmin = useCallback(
    async (params: {
      username: string;
      password: string;
      nationalId: string;
    }): Promise<AuthResult & { admin?: AdminAccount }> => {
      if (stateRef.current.adminAccounts.length > 0) {
        return {
          ok: false,
          error: 'تم تسجيل المالك الأول بالفعل. فقط المالك يمكنه إضافة مشرفين جدد.',
        };
      }
      const cleanUsername = params.username.trim().toLowerCase();
      if (cleanUsername.length < 3) {
        return { ok: false, error: 'اسم مستخدم الإدارة يجب أن يكون 3 أحرف على الأقل.' };
      }
      if (params.password.length < 4) {
        return { ok: false, error: 'كلمة المرور يجب أن تكون 4 أحرف أو أرقام على الأقل.' };
      }
      const nidCheck = validateNationalId(params.nationalId);
      if (!nidCheck.ok) {
        return { ok: false, error: nidCheck.error };
      }

      const passwordHash = await hashPassword(params.password);
      const ownerAccount: AdminAccount = {
        id: `adm-owner-${Date.now().toString(36)}`,
        username: cleanUsername,
        nationalId: nidCheck.normalized,
        passwordHash,
        isOwner: true,
        isActive: true,
        mapAllowed: true,
        createdAt: Date.now(),
      };

      setState((prev) => ({
        ...prev,
        adminAccounts: [ownerAccount],
      }));

      await apiClient.adminSetupOwner({
        username: cleanUsername,
        password: params.password,
        national_id: nidCheck.normalized,
        is_owner: true,
      });

      setAdminSession({
        role: 'admin',
        loggedInAt: Date.now(),
        adminId: ownerAccount.id,
        adminUsername: ownerAccount.username,
        isOwner: true,
      });
      return { ok: true, admin: ownerAccount };
    },
    [apiClient]
  );

  const loginAdmin = useCallback(
    async (params: {
      username: string;
      password: string;
      nationalId: string;
    }): Promise<AuthResult & { admin?: AdminAccount }> => {
      const cleanUsername = params.username.trim().toLowerCase();
      const nidCheck = validateNationalId(params.nationalId);
      if (!cleanUsername || !params.password) {
        return { ok: false, error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' };
      }
      if (!nidCheck.ok) {
        return { ok: false, error: nidCheck.error };
      }

      const res = await apiClient.adminLogin({
        username: cleanUsername,
        password: params.password,
        national_id: nidCheck.normalized,
      });

      if (res) {
        try {
          const json = (await res.json()) as Record<string, unknown>;
          const admRaw = (json.admin as Record<string, unknown>) ?? json;
          if (admRaw && (admRaw.id || admRaw.username)) {
            const matchedLocal = stateRef.current.adminAccounts.find(
              (a) => a.username.toLowerCase() === cleanUsername
            );
            const isOwner =
              Boolean(admRaw.is_owner ?? admRaw.isOwner) || Boolean(matchedLocal?.isOwner);
            const isActive = isOwner
              ? true
              : matchedLocal?.isActive ?? (admRaw.is_active !== false);
            if (!isOwner && !isActive) {
              return { ok: false, error: 'حساب الإدارة هذا موقوف حالياً من قِبل المالك.' };
            }
            const mapAllowed = isOwner
              ? true
              : matchedLocal?.mapAllowed ?? (admRaw.map_allowed !== false);
            const adminAccount: AdminAccount = {
              id: String(admRaw.id ?? matchedLocal?.id ?? `adm-${Date.now().toString(36)}`),
              username: cleanUsername,
              nationalId: nidCheck.normalized,
              passwordHash: matchedLocal?.passwordHash || (await hashPassword(params.password)),
              isOwner,
              isActive,
              mapAllowed,
              createdAt: matchedLocal?.createdAt ?? Date.now(),
            };
            setState((prev) => {
              const exists = prev.adminAccounts.some((a) => a.id === adminAccount.id);
              return {
                ...prev,
                adminAccounts: exists
                  ? prev.adminAccounts.map((a) => (a.id === adminAccount.id ? adminAccount : a))
                  : [...prev.adminAccounts, adminAccount],
              };
            });
            setAdminSession({
              role: 'admin',
              loggedInAt: Date.now(),
              adminId: adminAccount.id,
              adminUsername: adminAccount.username,
              isOwner: adminAccount.isOwner,
            });
            return { ok: true, admin: adminAccount };
          }
          if (typeof json.error === 'string' && json.error.trim()) {
            return { ok: false, error: json.error };
          }
        } catch {
          // Fallback to local verification
        }
      }

      const matched = stateRef.current.adminAccounts.find(
        (a) => a.username.toLowerCase() === cleanUsername
      );
      if (!matched) {
        return { ok: false, error: 'اسم مستخدم الإدارة غير مسجل.' };
      }
      if (!matched.isOwner && matched.isActive === false) {
        return { ok: false, error: 'حساب الإدارة هذا موقوف حالياً من قِبل المالك.' };
      }
      if (normalizeDigits(matched.nationalId) !== nidCheck.normalized) {
        return { ok: false, error: 'رقم البطاقة القومي غير مطابق لهذا الحساب.' };
      }
      const validPass = await verifyPasswordHash(params.password, matched.passwordHash);
      if (!validPass) {
        return { ok: false, error: 'كلمة المرور غير صحيحة.' };
      }

      setAdminSession({
        role: 'admin',
        loggedInAt: Date.now(),
        adminId: matched.id,
        adminUsername: matched.username,
        isOwner: matched.isOwner,
      });
      return { ok: true, admin: matched };
    },
    [apiClient]
  );

  const createSubAdmin = useCallback(
    async (params: {
      username: string;
      password: string;
      nationalId: string;
    }): Promise<AuthResult & { admin?: AdminAccount }> => {
      const currentAdm = adminSessionRef.current ?? authSessionRef.current;
      if (!currentAdm?.isOwner) {
        return {
          ok: false,
          error: 'فقط المالك (الأدمن الأول) يمتلك صلاحية إضافة حسابات إدارة جديدة.',
        };
      }
      const cleanUsername = params.username.trim().toLowerCase();
      if (cleanUsername.length < 3) {
        return { ok: false, error: 'اسم المستخدم يجب أن يكون 3 أحرف على الأقل.' };
      }
      if (params.password.length < 4) {
        return { ok: false, error: 'كلمة المرور يجب أن تكون 4 أحرف أو أرقام على الأقل.' };
      }
      const nidCheck = validateNationalId(params.nationalId);
      if (!nidCheck.ok) {
        return { ok: false, error: nidCheck.error };
      }
      const duplicate = stateRef.current.adminAccounts.some(
        (a) =>
          a.username.toLowerCase() === cleanUsername ||
          normalizeDigits(a.nationalId) === nidCheck.normalized
      );
      if (duplicate) {
        return { ok: false, error: 'اسم المستخدم أو رقم البطاقة مسجل لحساب إدارة آخر بالفعل.' };
      }

      const passwordHash = await hashPassword(params.password);
      const subAdmin: AdminAccount = {
        id: `adm-${Date.now().toString(36)}`,
        username: cleanUsername,
        nationalId: nidCheck.normalized,
        passwordHash,
        isOwner: false,
        isActive: true,
        mapAllowed: true,
        createdAt: Date.now(),
      };

      setState((prev) => ({
        ...prev,
        adminAccounts: [...prev.adminAccounts, subAdmin],
      }));

      await safeBackendFetch('/api/admin/admins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanUsername,
          password: params.password,
          national_id: nidCheck.normalized,
          is_owner: false,
          is_active: true,
          map_allowed: true,
          requester_id: currentAdm.adminId,
        }),
      });

      return { ok: true, admin: subAdmin };
    },
    [safeBackendFetch]
  );

  const deleteSubAdmin = useCallback(
    async (adminId: string): Promise<AuthResult> => {
      const currentAdm = adminSessionRef.current ?? authSessionRef.current;
      if (!currentAdm?.isOwner) {
        return {
          ok: false,
          error: 'فقط المالك يمكنه حذف حسابات الإدارة.',
        };
      }
      const target = stateRef.current.adminAccounts.find((a) => a.id === adminId);
      if (!target) {
        return { ok: false, error: 'الحساب غير موجود.' };
      }
      if (target.isOwner) {
        return { ok: false, error: 'لا يمكن حذف حساب المالك الأول نهائياً.' };
      }

      setState((prev) => ({
        ...prev,
        adminAccounts: prev.adminAccounts.filter((a) => a.id !== adminId),
      }));

      await safeBackendFetch(`/api/admin/admins/${adminId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requester_id: currentAdm.adminId }),
      });

      return { ok: true };
    },
    [safeBackendFetch]
  );

  const ownerUpdateUserAccount = useCallback(
    async (
      userId: string,
      params: {
        name?: string;
        phone?: string;
        password?: string;
        verificationStatus?: DriverVerificationStatus;
        vehicleType?: VehicleType;
        plateNumber?: string;
        isBanned?: boolean;
        isActive?: boolean;
      }
    ): Promise<AuthResult> => {
      const currentAdm = adminSessionRef.current ?? authSessionRef.current;
      if (!currentAdm?.isOwner) {
        return { ok: false, error: 'فقط المالك يمكنه تعديل بيانات الأعضاء.' };
      }

      let passwordHash: string | undefined = undefined;
      if (params.password && params.password.trim()) {
        passwordHash = await hashPassword(params.password);
      }

      const isDriver = stateRef.current.drivers.some((d) => d.id === userId);
      const isRider = stateRef.current.riderAccounts.some((r) => r.id === userId);
      const isAdmin = stateRef.current.adminAccounts.some((a) => a.id === userId);

      if (!isDriver && !isRider && !isAdmin) {
        return { ok: false, error: 'العضو غير موجود في النظام.' };
      }

      setState((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) => {
          if (d.id !== userId) return d;
          return {
            ...d,
            name: params.name !== undefined ? params.name.trim() : d.name,
            phone: params.phone !== undefined ? normalizeDigits(params.phone) : d.phone,
            passwordHash: passwordHash ?? d.passwordHash,
            verificationStatus: params.verificationStatus ?? d.verificationStatus,
            vehicleType: params.vehicleType ?? d.vehicleType,
            plateNumber: params.plateNumber !== undefined ? params.plateNumber.trim() : d.plateNumber,
            isActive:
              params.isActive !== undefined
                ? params.isActive
                : params.verificationStatus === 'approved'
                ? true
                : d.isActive,
          };
        }),
        riderAccounts: prev.riderAccounts.map((r) => {
          if (r.id !== userId) return r;
          const nextBanned = params.isBanned !== undefined ? params.isBanned : r.isBanned;
          return {
            ...r,
            name: params.name !== undefined ? params.name.trim() : r.name,
            phone: params.phone !== undefined ? normalizeDigits(params.phone) : r.phone,
            isBanned: nextBanned,
            isActive: params.isActive !== undefined ? params.isActive : !nextBanned,
          };
        }),
        adminAccounts: prev.adminAccounts.map((a) => {
          if (a.id !== userId) return a;
          return {
            ...a,
            passwordHash: passwordHash ?? a.passwordHash,
            isActive: params.isActive !== undefined ? params.isActive : a.isActive,
          };
        }),
      }));

      await apiClient.ownerUpdateUser(userId, {
        name: params.name,
        phone: params.phone ? normalizeDigits(params.phone) : undefined,
        password: params.password,
        verification_status: params.verificationStatus,
        vehicle_type: params.vehicleType,
        plate_number: params.plateNumber,
        is_banned: params.isBanned,
        is_active: params.isActive,
      });

      return { ok: true };
    },
    [apiClient]
  );

  const ownerDeleteUserAccount = useCallback(
    async (userId: string): Promise<AuthResult> => {
      const currentAdm = adminSessionRef.current ?? authSessionRef.current;
      const isOwner = Boolean(
        currentAdm?.isOwner ||
        stateRef.current.adminAccounts.find(
          (a) =>
            a.id === currentAdm?.adminId ||
            a.username.toLowerCase() === currentAdm?.adminUsername?.toLowerCase()
        )?.isOwner ||
        stateRef.current.adminAccounts.length <= 1
      );

      if (!isOwner) {
        return { ok: false, error: 'فقط المالك يمكنه حذف الأعضاء.' };
      }

      const targetAdmin = stateRef.current.adminAccounts.find((a) => a.id === userId);
      if (targetAdmin?.isOwner) {
        return { ok: false, error: 'لا يمكن حذف حساب المالك الأساسي.' };
      }

      const targetDriver = stateRef.current.drivers.find((d) => d.id === userId);
      const targetRider = stateRef.current.riderAccounts.find((r) => r.id === userId);

      const idsToDelete = [userId];
      const phonesToDelete: string[] = [];

      if (targetDriver) {
        idsToDelete.push(targetDriver.id);
        if (targetDriver.phone) phonesToDelete.push(normalizeDigits(targetDriver.phone));
      }
      if (targetRider) {
        idsToDelete.push(targetRider.id);
        if (targetRider.phone) phonesToDelete.push(normalizeDigits(targetRider.phone));
      }

      // If the current active user session belongs to this deleted account, terminate the session
      const curSession = authSessionRef.current;
      if (curSession) {
        const matchesId =
          idsToDelete.includes(curSession.driverId || '') ||
          idsToDelete.includes(curSession.adminId || '');
        const matchesPhone =
          curSession.riderPhone && phonesToDelete.includes(normalizeDigits(curSession.riderPhone));
        if (matchesId || matchesPhone) {
          setAuthSession(null);
        }
      }

      phonesToDelete.forEach((p) => {
        if (normalizeDigits(localStorage.getItem('tawsila_customer_phone') || '') === p) {
          localStorage.removeItem('tawsila_customer_phone');
          localStorage.removeItem('tawsila_customer_name');
        }
      });

      setState((prev) => {
        const nextDeleted = Array.from(new Set([...(prev.deletedMemberIds || []), ...idsToDelete]));
        const deletedSet = new Set(nextDeleted);
        return {
          ...prev,
          deletedMemberIds: nextDeleted,
          drivers: prev.drivers.filter((d) => !deletedSet.has(d.id)),
          riderAccounts: prev.riderAccounts.filter((r) => !deletedSet.has(r.id)),
          adminAccounts: prev.adminAccounts.filter((a) => a.id !== userId),
        };
      });

      await apiClient.ownerDeleteUser(userId, { requester_id: currentAdm?.adminId });

      return { ok: true };
    },
    [apiClient]
  );

  const toggleDriverMapAccess = useCallback((driverId: string) => {
    setState((prev) => ({
      ...prev,
      drivers: prev.drivers.map((d) =>
        d.id === driverId ? { ...d, mapAllowed: !(d.mapAllowed === true) } : d
      ),
    }));
  }, []);

  const toggleAdminActive = useCallback((adminId: string) => {
    const currentAdm = adminSessionRef.current ?? authSessionRef.current;
    if (!currentAdm?.isOwner) return;
    setState((prev) => ({
      ...prev,
      adminAccounts: prev.adminAccounts.map((a) =>
        a.id === adminId && !a.isOwner ? { ...a, isActive: !(a.isActive !== false) } : a
      ),
    }));
  }, []);

  const toggleAdminMapAccess = useCallback((adminId: string) => {
    const currentAdm = adminSessionRef.current ?? authSessionRef.current;
    if (!currentAdm?.isOwner) return;
    setState((prev) => ({
      ...prev,
      adminAccounts: prev.adminAccounts.map((a) =>
        a.id === adminId && !a.isOwner ? { ...a, mapAllowed: !(a.mapAllowed === true) } : a
      ),
    }));
  }, []);

  const banRider = useCallback(
    async (riderId: string, banned: boolean) => {
      setState((prev) => ({
        ...prev,
        riderAccounts: prev.riderAccounts.map((r) =>
          r.id === riderId
            ? { ...r, isBanned: banned, isActive: !banned, mapAllowed: !banned }
            : r
        ),
      }));
      await apiClient.adminUpdatePassengerStatus(riderId, {
        is_banned: banned,
        is_active: !banned,
      });
    },
    [apiClient]
  );

  const toggleRiderActive = useCallback(
    (riderId: string) => {
      const target = stateRef.current.riderAccounts.find((r) => r.id === riderId);
      const nextBanned = target ? Boolean(target.isActive && !target.isBanned) : false;
      void banRider(riderId, nextBanned);
    },
    [banRider]
  );

  const toggleRiderMapAccess = useCallback((riderId: string) => {
    setState((prev) => ({
      ...prev,
      riderAccounts: prev.riderAccounts.map((r) =>
        r.id === riderId ? { ...r, mapAllowed: !r.mapAllowed } : r
      ),
    }));
  }, []);

  const logoutSession = useCallback(() => {
    setAuthSession(null);
  }, []);

  const logoutAdminSession = useCallback(() => {
    setAdminSession(null);
  }, []);

  const clearOrderHistory = useCallback(() => {
    setState((prev) => ({
      ...prev,
      orders: prev.orders.filter(
        (o) =>
          o.status === 'pending' ||
          o.status === 'accepted' ||
          o.status === 'arrived' ||
          o.status === 'in_progress'
      ),
      transactions: [],
      historyClearedAt: Date.now(),
    }));
  }, []);

  const updateSupabaseConfig = useCallback((supabaseConfig: SupabaseConfig) => {
    setState((prev) => ({ ...prev, supabaseConfig }));
  }, []);

  const resetDemoData = useCallback(() => {
    const fresh: PersistedState = {
      landmarks: DEFAULT_LANDMARKS,
      settings: DEFAULT_PRICING_SETTINGS,
      drivers: DEFAULT_DRIVERS,
      orders: [],
      transactions: [],
      adminAccounts: stateRef.current.adminAccounts,
      riderAccounts: stateRef.current.riderAccounts,
      supabaseConfig: DEFAULT_SUPABASE_CONFIG,
      historyClearedAt: 0,
      deletedMemberIds: [],
    };
    setState(fresh);
  }, []);

  return (
    <AppStoreContext.Provider
      value={{
        ...state,
        authSession,
        adminSession,
        isSyncingData,
        lastSyncedAt,
        loginUnifiedUser,
        switchActiveMode,
        submitDriverVerification,
        loginRider,
        loginDriver,
        registerDriverAccount,
        setupOwnerAdmin,
        loginAdmin,
        createSubAdmin,
        deleteSubAdmin,
        ownerUpdateUserAccount,
        ownerDeleteUserAccount,
        setDriverVerificationStatus,
        toggleDriverMapAccess,
        toggleAdminActive,
        toggleAdminMapAccess,
        toggleRiderActive,
        banRider,
        toggleRiderMapAccess,
        logoutSession,
        logoutAdminSession,
        refreshAllFromBackend,
        refreshPendingOrders,
        addLandmark,
        updateLandmark,
        deleteLandmark,
        updateSettings,
        addDriver,
        toggleDriverActive,
        toggleDriverAvailability,
        topUpDriverWallet,
        updateDriverLiveLocation,
        updateRiderLiveLocation,
        createOrder,
        fetchOrderOffers,
        submitDriverOffer,
        acceptDriverOffer,
        rejectDriverOffer,
        acceptOrder,
        markDriverArrived,
        startOrder,
        completeOrder,
        cancelOrder,
        clearOrderHistory,
        updateSupabaseConfig,
        resetDemoData,
      }}
    >
      {children}
    </AppStoreContext.Provider>
  );
};

function strOr(val: unknown, fallback: string): string {
  return typeof val === 'string' && val.trim() ? val : fallback;
}

export function useAppStore(): AppStoreContextValue {
  const ctx = useContext(AppStoreContext);
  if (!ctx) {
    throw new Error('useAppStore must be used inside AppStoreProvider');
  }
  return ctx;
}
