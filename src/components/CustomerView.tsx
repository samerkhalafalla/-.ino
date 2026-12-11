import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Bell,
  Bike,
  Car,
  CheckCircle2,
  Clock,
  History,
  LocateFixed,
  Moon,
  Package,
  RefreshCw,
  Timer,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { ExternalMapLinks } from '@/src/components/ExternalMapLinks';
import { LandmarkPicker } from '@/src/components/LandmarkPicker';
import { TripHistoryList } from '@/src/components/TripHistoryList';
import { useApiConfig } from '@/src/context/ApiConfigContext';
import { useAppStore } from '@/src/context/AppStoreContext';
import {
  buildCalculateFarePayload,
  normalizeFareEstimateFromApi,
} from '@/src/lib/backendAdapter';
import { VEHICLE_LABELS } from '@/src/lib/constants';
import { calculateFare, type FareEstimate } from '@/src/lib/pricing';
import { playGentleDriverAlert, unlockDriverAudio } from '@/src/lib/soundAlert';
import type {
  Coordinates,
  DriverOffer,
  Order,
  OrderStatus,
  ServiceType,
  VehicleType,
} from '@/src/types/app';
import type { MapPickTarget } from '@/src/components/VillageMap';

interface CustomerViewProps {
  pickup: Coordinates | null;
  dropoff: Coordinates | null;
  pickTarget: MapPickTarget;
  onSetPickup: (c: Coordinates | null) => void;
  onSetDropoff: (c: Coordinates | null) => void;
  onTogglePickTarget: (target: 'pickup' | 'dropoff') => void;
  onTrackDriver?: (order: Order) => void;
  canUseMap?: boolean;
}

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'جاري استقبال عروض الكباتن',
  accepted: 'تم القبول — الكابتن في طريقه لموقعك',
  arrived: 'وصل الكابتن لموقع الانطلاق الآن',
  in_progress: 'بدأت الرحلة — جاري التوصيل للوجهة',
  completed: 'تم إنهاء الرحلة وتحصيل الأجرة',
  cancelled: 'تم إلغاء الطلب',
};

const RIDER_TRIP_STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: 'accepted', label: 'تم القبول' },
  { key: 'arrived', label: 'وصل الكابتن' },
  { key: 'in_progress', label: 'بدأت الرحلة' },
  { key: 'completed', label: 'إنهاء وتحصيل' },
];

export const CustomerView: React.FC<CustomerViewProps> = ({
  pickup,
  dropoff,
  pickTarget,
  onSetPickup,
  onSetDropoff,
  onTogglePickTarget,
  onTrackDriver,
  canUseMap = true,
}) => {
  const {
    authSession,
    riderAccounts,
    drivers,
    landmarks,
    settings,
    orders,
    isSyncingData,
    createOrder,
    fetchOrderOffers,
    acceptDriverOffer,
    rejectDriverOffer,
    cancelOrder,
    updateRiderLiveLocation,
    refreshAllFromBackend,
  } = useAppStore();
  const { safeBackendFetch } = useApiConfig();

  const currentRiderAccount = authSession?.riderPhone
    ? riderAccounts.find((r) => r.phone === authSession.riderPhone)
    : undefined;
  const isRiderBanned = Boolean(
    currentRiderAccount?.isBanned || currentRiderAccount?.isActive === false
  );
  const negotiationEnabled = settings.negotiationEnabled !== false;

  const [serviceType, setServiceType] = useState<ServiceType>('ride');
  const [vehicleType, setVehicleType] = useState<VehicleType>('tuktuk');
  const vehicleMinFare = settings.vehicles[vehicleType]?.minFare ?? 5;
  const [extraStops, setExtraStops] = useState<number>(0);
  const [cashOrderAmount, setCashOrderAmount] = useState<string>('');
  const [deliveryNotes, setDeliveryNotes] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>(() => {
    return authSession?.riderName || localStorage.getItem('tawsila_customer_name') || 'راكب القرية';
  });
  const [customerPhone, setCustomerPhone] = useState<string>(() => {
    return authSession?.riderPhone || localStorage.getItem('tawsila_customer_phone') || '01000000000';
  });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [riderTab, setRiderTab] = useState<'active' | 'history'>('active');
  const [riderOfferInput, setRiderOfferInput] = useState<string>('');
  const [isOfferEdited, setIsOfferEdited] = useState(false);
  const [locatingPickupGps, setLocatingPickupGps] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [loadingOffersFor, setLoadingOffersFor] = useState<Record<string, boolean>>({});
  const [acceptingOfferId, setAcceptingOfferId] = useState<string | null>(null);
  const [ridePopup, setRidePopup] = useState<
    | { type: 'created'; order: Order }
    | { type: 'new_offer'; order: Order; offer: DriverOffer }
    | { type: 'accepted'; order: Order; offer: DriverOffer }
    | null
  >(null);

  const seenOfferKeysRef = useRef<Set<string>>(new Set());
  const offerBaselineReadyRef = useRef<boolean>(false);

  const [serverEstimate, setServerEstimate] = useState<{
    estimate: FareEstimate;
    fromServer: boolean;
  } | null>(null);
  const [isCalculatingFare, setIsCalculatingFare] = useState(false);

  const parsedCash = Number(cashOrderAmount) || 0;

  const localEstimate = useMemo(() => {
    if (!pickup || !dropoff) return null;
    return calculateFare({
      pickup,
      dropoff,
      serviceType,
      vehicleType,
      extraStops: serviceType === 'delivery' ? extraStops : 0,
      cashOrderAmount: parsedCash,
      settings,
    });
  }, [pickup, dropoff, serviceType, vehicleType, extraStops, parsedCash, settings]);

  // Reset manual edit flag whenever trip parameters change
  useEffect(() => {
    setIsOfferEdited(false);
  }, [pickup, dropoff, serviceType, vehicleType, extraStops, parsedCash]);

  // Calculate fare via POST /calculate-fare with instant local fallback
  useEffect(() => {
    if (!pickup || !dropoff || !localEstimate) {
      setServerEstimate(null);
      return;
    }

    let active = true;
    setIsCalculatingFare(true);

    const payload = buildCalculateFarePayload({
      pickup,
      dropoff,
      serviceType,
      vehicleType,
      extraStops: serviceType === 'delivery' ? extraStops : 0,
      cashOrderAmount: parsedCash,
      settings,
    });

    (async () => {
      const res = await safeBackendFetch('/calculate-fare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!active) return;

      if (res) {
        try {
          const json = (await res.json()) as Record<string, unknown>;
          const normalized = normalizeFareEstimateFromApi(
            json,
            localEstimate,
            settings.maxCashOrderLimit,
            serviceType,
            parsedCash
          );
          setServerEstimate({ estimate: normalized, fromServer: true });
          setIsCalculatingFare(false);
          return;
        } catch {
          // Fallback to local
        }
      }

      setServerEstimate({ estimate: localEstimate, fromServer: false });
      setIsCalculatingFare(false);
    })();

    return () => {
      active = false;
    };
  }, [
    pickup,
    dropoff,
    serviceType,
    vehicleType,
    extraStops,
    parsedCash,
    settings,
    localEstimate,
    safeBackendFetch,
  ]);

  const estimate = serverEstimate?.estimate ?? localEstimate;
  const fareSourceText = serverEstimate?.fromServer
    ? 'السعر محسوب عبر السيرفر المحلي'
    : 'تقدير محلي احتياطي';

  // Keep riderOfferInput synchronized with suggested fare unless manually edited
  useEffect(() => {
    if (estimate && (!isOfferEdited || !negotiationEnabled)) {
      const clamped = Math.max(vehicleMinFare, estimate.finalPrice);
      setRiderOfferInput(String(clamped));
    }
  }, [estimate, isOfferEdited, negotiationEnabled, vehicleMinFare]);

  const suggestedPrice = estimate ? Math.max(vehicleMinFare, estimate.finalPrice) : 0;
  const parsedOffer = negotiationEnabled
    ? Math.max(vehicleMinFare, Math.round(Number(riderOfferInput) || suggestedPrice || vehicleMinFare))
    : suggestedPrice;

  // Poll incoming offers for pending rider orders via GET /api/rides/<id>/offers
  const pendingOrderIds = orders
    .filter((o) => o.status === 'pending')
    .slice(0, 5)
    .map((o) => o.id)
    .join(',');

  const hasActiveOrders = orders.some(
    (o) =>
      o.status === 'pending' ||
      o.status === 'accepted' ||
      o.status === 'arrived' ||
      o.status === 'in_progress'
  );

  const focusedAcceptedOrder = orders.find(
    (o) =>
      (o.status === 'accepted' || o.status === 'arrived' || o.status === 'in_progress') &&
      (!authSession?.riderPhone || !o.customerPhone || o.customerPhone === authSession.riderPhone)
  );

  // Share Rider live GPS location during accepted / in_progress trips so the map shows both Driver and Rider
  useEffect(() => {
    if (!focusedAcceptedOrder) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        updateRiderLiveLocation(
          focusedAcceptedOrder.id,
          pos.coords.latitude,
          pos.coords.longitude
        );
      },
      () => {
        // Ignore geolocation errors gracefully
      },
      { enableHighAccuracy: true, maximumAge: 6000, timeout: 10000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [focusedAcceptedOrder?.id, updateRiderLiveLocation]);

  useEffect(() => {
    if (!pendingOrderIds) return;
    const ids = pendingOrderIds.split(',').filter(Boolean);
    const loadAll = () => {
      ids.forEach((id) => {
        void fetchOrderOffers(id);
      });
    };
    loadAll();
    const timer = window.setInterval(loadAll, 5000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOrderIds]);

  // Keep active ride statuses updated when a ride is pending or accepted
  useEffect(() => {
    if (!hasActiveOrders) return;
    const timer = window.setInterval(() => {
      void refreshAllFromBackend();
    }, 7000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasActiveOrders]);

  // Detect newly arrived vehicle-matched driver offers on pending orders
  useEffect(() => {
    const pendingList = orders.filter((o) => o.status === 'pending');
    const nextKeys = new Set<string>();
    let latestNewArrival: { order: Order; offer: DriverOffer } | null = null;

    pendingList.forEach((order) => {
      (order.offers ?? []).forEach((offer) => {
        if (offer.status === 'rejected' || offer.vehicleType !== order.vehicleType) return;
        const key = `${order.id}:${offer.id}:${offer.offeredPrice}`;
        nextKeys.add(key);
        if (offerBaselineReadyRef.current && !seenOfferKeysRef.current.has(key)) {
          latestNewArrival = { order, offer };
        }
      });
    });

    seenOfferKeysRef.current = nextKeys;
    if (!offerBaselineReadyRef.current) {
      offerBaselineReadyRef.current = true;
      return;
    }

    if (latestNewArrival) {
      playGentleDriverAlert();
      setRidePopup({
        type: 'new_offer',
        order: (latestNewArrival as { order: Order; offer: DriverOffer }).order,
        offer: (latestNewArrival as { order: Order; offer: DriverOffer }).offer,
      });
    }
  }, [orders]);

  const handleAdjustOffer = (delta: number) => {
    if (!negotiationEnabled) return;
    const next = Math.max(vehicleMinFare, parsedOffer + delta);
    setIsOfferEdited(true);
    setRiderOfferInput(String(next));
  };

  const handleUseCurrentGpsPickup = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsNotice('تعذر الوصول لخدمة GPS على هذا الجهاز.');
      return;
    }
    setLocatingPickupGps(true);
    setGpsNotice(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingPickupGps(false);
        onSetPickup({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          label: 'موقعي الحالي (GPS)',
          zone_id: 'village_center',
        });
      },
      () => {
        setLocatingPickupGps(false);
        setGpsNotice('يرجى السماح بصلاحية الموقع (GPS) أو اختيار الانطلاق يدوياً.');
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  };

  const handleSwap = () => {
    const prevPickup = pickup;
    onSetPickup(dropoff);
    onSetDropoff(prevPickup);
  };

  const handleConfirmOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRiderBanned || !pickup || !dropoff || !estimate || isSubmitting) return;
    if (estimate.exceedsCashLimit) return;

    unlockDriverAudio();
    setIsSubmitting(true);
    const resolvedName = customerName.trim() || 'راكب القرية';
    const resolvedPhone = customerPhone.trim() || '01000000000';
    localStorage.setItem('tawsila_customer_name', resolvedName);
    localStorage.setItem('tawsila_customer_phone', resolvedPhone);

    const riderOffer = negotiationEnabled
      ? Math.max(vehicleMinFare, Number(riderOfferInput) || estimate.finalPrice)
      : Math.max(vehicleMinFare, estimate.finalPrice);
    const commissionAmount = Number(
      ((riderOffer * settings.commissionPercent) / 100).toFixed(2)
    );
    const driverNetAmount = Number((riderOffer - commissionAmount).toFixed(2));

    const created = await createOrder({
      serviceType,
      vehicleType,
      pickup,
      dropoff,
      extraStops: serviceType === 'delivery' ? extraStops : 0,
      deliveryNotes: serviceType === 'delivery' ? deliveryNotes.trim() : undefined,
      cashOrderAmount: serviceType === 'delivery' ? parsedCash : undefined,
      distanceKm: estimate.distanceKm,
      isOutsideVillage: estimate.isOutsideVillage,
      nightSurchargeApplied: estimate.nightSurchargeActive,
      rawPrice: estimate.rawPrice,
      suggestedPrice: estimate.finalPrice,
      riderOfferPrice: riderOffer,
      finalPrice: riderOffer,
      commissionAmount,
      driverNetAmount,
      customerName: resolvedName,
      customerPhone: resolvedPhone,
    });

    setIsSubmitting(false);
    setIsOfferEdited(false);
    setFeedback(`تم نشر طلبك #${created.id} بسعر مقترح ${riderOffer} ج.م وبانتظار عروض سائقي ${VEHICLE_LABELS[created.vehicleType]}.`);
    setRidePopup({ type: 'created', order: created });

    window.setTimeout(() => setFeedback(null), 5000);
  };

  const handleRefreshOffers = async (orderId: string) => {
    setLoadingOffersFor((p) => ({ ...p, [orderId]: true }));
    await fetchOrderOffers(orderId);
    setLoadingOffersFor((p) => ({ ...p, [orderId]: false }));
  };

  const handleAcceptOffer = async (orderId: string, offerId: string) => {
    const order = orders.find((o) => o.id === orderId);
    const chosen = order?.offers?.find((of) => of.id === offerId);
    setAcceptingOfferId(offerId);
    await acceptDriverOffer(orderId, offerId);
    setAcceptingOfferId(null);
    if (order && chosen) {
      setRidePopup({ type: 'accepted', order, offer: chosen });
    }
  };

  const activeOrders = orders
    .filter(
      (o) =>
        o.status === 'pending' ||
        o.status === 'accepted' ||
        o.status === 'arrived' ||
        o.status === 'in_progress'
    )
    .slice(0, 5);
  const pastOrders = orders.filter(
    (o) => o.status === 'completed' || o.status === 'cancelled'
  );

  // Focused Accepted Trip View: show ONLY the agreed order alongside the live Driver+Rider map
  if (focusedAcceptedOrder) {
    const assignedDriver = focusedAcceptedOrder.driverId
      ? drivers.find((d) => d.id === focusedAcceptedOrder.driverId)
      : undefined;
    const agreedPrice =
      focusedAcceptedOrder.finalPrice > 0
        ? focusedAcceptedOrder.finalPrice
        : focusedAcceptedOrder.riderOfferPrice || focusedAcceptedOrder.suggestedPrice;
    const displayRiderName =
      focusedAcceptedOrder.customerName?.trim() || customerName || 'راكب القرية';

    return (
      <div className="space-y-4" onPointerDown={unlockDriverAudio}>
        <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs space-y-3.5">
          <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <div className="text-[11px] font-bold text-emerald-700">حالة الطلب الحالي</div>
              <h3 className="text-sm font-extrabold text-slate-900 tabular-nums">
                طلب #{focusedAcceptedOrder.id} ·{' '}
                {focusedAcceptedOrder.serviceType === 'ride' ? 'مشوار ركاب' : 'توصيل طلب'} (
                {VEHICLE_LABELS[focusedAcceptedOrder.vehicleType]})
              </h3>
            </div>
            <div className="text-left">
              <div className="text-[11px] text-slate-500">المتفق عليه</div>
              <div className="text-xl font-extrabold text-emerald-800 tabular-nums">
                {agreedPrice} ج.م
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-xs font-bold text-emerald-950">
            <Clock className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>
              {ORDER_STATUS_LABELS[focusedAcceptedOrder.status]}
              {focusedAcceptedOrder.driverName ? ` (${focusedAcceptedOrder.driverName})` : ''}
            </span>
          </div>

          {/* Ordered 4-Stage Trip Progress Bar */}
          <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-2 text-center text-[10px] font-bold">
            {RIDER_TRIP_STEPS.map((step, idx) => {
              const stageIndex: Record<OrderStatus, number> = {
                pending: -1,
                accepted: 0,
                arrived: 1,
                in_progress: 2,
                completed: 3,
                cancelled: -1,
              };
              const currentIdx = stageIndex[focusedAcceptedOrder.status] ?? 0;
              const isDoneOrCurrent = idx <= currentIdx;
              return (
                <div
                  key={step.key}
                  className={`rounded-lg px-1 py-1.5 ${
                    idx === currentIdx
                      ? 'bg-emerald-700 text-white'
                      : isDoneOrCurrent
                      ? 'bg-emerald-100 text-emerald-900'
                      : 'text-slate-400'
                  }`}
                >
                  {step.label}
                </div>
              );
            })}
          </div>

          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <div>
              <strong>الراكب:</strong> {displayRiderName}
              {focusedAcceptedOrder.customerPhone ? ` · ${focusedAcceptedOrder.customerPhone}` : ''}
            </div>
            <div>
              <strong>السائق:</strong> {focusedAcceptedOrder.driverName || assignedDriver?.name || 'السائق'}
              {assignedDriver?.plateNumber ? ` · لوحة ${assignedDriver.plateNumber}` : ''}
              {assignedDriver?.phone ? ` · ${assignedDriver.phone}` : ''}
            </div>
            <div>
              <strong>من:</strong> {focusedAcceptedOrder.pickup.label}
            </div>
            <div>
              <strong>إلى:</strong> {focusedAcceptedOrder.dropoff.label}
            </div>
          </div>

          {canUseMap && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => onTrackDriver?.(focusedAcceptedOrder)}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800 active:scale-[0.99]"
              >
                <LocateFixed className="h-4 w-4" />
                <span>متابعة السائق والراكب على الخريطة</span>
              </button>
              <ExternalMapLinks
                pickup={focusedAcceptedOrder.pickup}
                dropoff={focusedAcceptedOrder.dropoff}
                compact
              />
            </div>
          )}

          {/* Cancel allowed even after acceptance inside Order Status card */}
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => cancelOrder(focusedAcceptedOrder.id)}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50/70 px-3 text-xs font-bold text-red-700 transition hover:bg-red-100"
            >
              <XCircle className="h-4 w-4" />
              <span>إلغاء الرحلة (بدون خصم)</span>
            </button>
            <button
              type="button"
              onClick={() => void refreshAllFromBackend()}
              className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncingData ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4" onPointerDown={unlockDriverAudio}>
      {/* Rider View Sub-Tabs: Booking/Active vs Trip History */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setRiderTab('active')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition ${
            riderTab === 'active'
              ? 'bg-white text-emerald-800 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <UserCheck className="h-4 w-4 shrink-0" />
          <span>طلب جديد والحالية{activeOrders.length > 0 ? ` (${activeOrders.length})` : ''}</span>
        </button>
        <button
          type="button"
          onClick={() => setRiderTab('history')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition tabular-nums ${
            riderTab === 'history'
              ? 'bg-white text-emerald-800 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <History className="h-4 w-4 shrink-0" />
          <span>سجل الرحلات ({pastOrders.length})</span>
        </button>
      </div>

      {riderTab === 'history' ? (
        <TripHistoryList
          role="customer"
          orders={pastOrders}
          isSyncing={isSyncingData}
          onRefresh={() => void refreshAllFromBackend()}
        />
      ) : (
        <div className="space-y-5">
      {isRiderBanned && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
          <span>
            تم حظر أو إيقاف حسابك مؤقتاً من قِبل الإدارة — لا يمكنك طلب مشوار جديد حالياً.
          </span>
        </div>
      )}
      {/* Service Type Segmented Control */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setServiceType('ride')}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg text-sm font-semibold transition ${
              serviceType === 'ride'
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserCheck className="h-4 w-4" />
            <span>مشوار ركاب</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setServiceType('delivery');
              setVehicleType('motorcycle');
            }}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg text-sm font-semibold transition ${
              serviceType === 'delivery'
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package className="h-4 w-4" />
            <span>توصيل طلبات</span>
          </button>
        </div>

        {/* Vehicle Selection */}
        <div className="mt-4">
          <div className="mb-2 text-xs font-semibold text-slate-700">اختر وسيلة النقل</div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'motorcycle', icon: Bike },
                { id: 'tuktuk', icon: Car },
                { id: 'car', icon: Car },
              ] as const
            ).map(({ id, icon: Icon }) => {
              const cfg = settings.vehicles[id];
              const isSelected = vehicleType === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setVehicleType(id)}
                  className={`flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-xl border p-2.5 text-center transition ${
                    isSelected
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <Icon
                    className={`h-5 w-5 ${
                      isSelected ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  />
                  <span className="text-xs font-bold whitespace-nowrap">
                    {VEHICLE_LABELS[id]}
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {serviceType === 'ride'
                      ? `أدنى ${cfg.minFare} ج.م`
                      : `${cfg.outsidePerKm} ج.م/كم`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Pickup & Dropoff Pickers */}
        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-500">
              تحديد نقطة الانطلاق تلقائياً أو يدوياً:
            </span>
            <button
              type="button"
              disabled={locatingPickupGps}
              onClick={handleUseCurrentGpsPickup}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
            >
              <LocateFixed className="h-3.5 w-3.5" />
              <span>{locatingPickupGps ? 'جاري تحديد موقعك...' : 'موقعي الحالي (GPS)'}</span>
            </button>
          </div>
          {gpsNotice && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-900">
              {gpsNotice}
            </div>
          )}
          <LandmarkPicker
            label="نقطة الانطلاق"
            placeholder="ابحث بالاسم (المسجد، الموقف...) أو اختر من الخريطة"
            selected={pickup}
            landmarks={landmarks}
            isPickingOnMap={pickTarget === 'pickup'}
            onToggleMapPick={() => onTogglePickTarget('pickup')}
            onSelect={(c) => onSetPickup(c)}
            accentColor="emerald"
            canUseMap={canUseMap}
          />

          <div className="flex justify-center">
            <button
              type="button"
              onClick={handleSwap}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              <span>تبديل الانطلاق والوصول</span>
            </button>
          </div>

          <LandmarkPicker
            label="نقطة الوصول"
            placeholder="اختر الوجهة أو ابحث بالكلمات المفتاحية"
            selected={dropoff}
            landmarks={landmarks}
            isPickingOnMap={pickTarget === 'dropoff'}
            onToggleMapPick={() => onTogglePickTarget('dropoff')}
            onSelect={(c) => onSetDropoff(c)}
            accentColor="amber"
            canUseMap={canUseMap}
          />
        </div>

        {/* Delivery Extra Fields */}
        {serviceType === 'delivery' && (
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-slate-800">محطات توقف إضافية</div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  +{settings.deliveryExtraStopFee} ج.م لكل محطة إضافية
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExtraStops((s) => Math.max(0, s - 1))}
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-base font-bold text-slate-700 hover:bg-slate-50"
                >
                  -
                </button>
                <span className="w-6 text-center text-sm font-bold text-slate-900 tabular-nums">
                  {extraStops}
                </span>
                <button
                  type="button"
                  onClick={() => setExtraStops((s) => Math.min(5, s + 1))}
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-base font-bold text-slate-700 hover:bg-slate-50"
                >
                  +
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  قيمة الطلب النقدي (اختياري)
                </label>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={cashOrderAmount}
                  onChange={(e) => setCashOrderAmount(e.target.value)}
                  placeholder={`الحد الأقصى ${settings.maxCashOrderLimit} ج.م`}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-emerald-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  تفاصيل الطلب (صيدلية، مطعم...)
                </label>
                <input
                  type="text"
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                  placeholder="مثال: دواء من صيدلية الشفاء"
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* Rider Contact Quick Input */}
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">اسم الراكب</label>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">رقم الهاتف</label>
            <input
              type="tel"
              inputMode="tel"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-emerald-700 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Suggested Fare + InDrive Rider Offer Input */}
      {estimate ? (
        <form
          onSubmit={handleConfirmOrder}
          className="rounded-2xl border border-slate-200 bg-white p-4"
        >
          <div className="flex items-baseline justify-between border-b border-slate-100 pb-3">
            <div>
              <div className="text-xs font-medium text-slate-500">
                {isCalculatingFare
                  ? 'جاري حساب السعر الاسترشادي...'
                  : `السعر الاسترشادي المقترح · ${fareSourceText}`}
              </div>
              <div className="mt-0.5 text-xl font-extrabold text-slate-800 tabular-nums">
                {estimate.finalPrice} جنيه
              </div>
            </div>
            <div className="text-left">
              <div className="text-xs font-semibold text-slate-800 tabular-nums">
                {estimate.distanceKm} كم
              </div>
              <div className="text-xs text-slate-500">
                {estimate.isOutsideVillage ? 'خارج القرية (بالكيلومتر)' : 'داخل القرية (تسعيرة ثابتة)'}
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-1.5 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>أجرة {serviceType === 'ride' ? VEHICLE_LABELS[vehicleType] : 'التوصيل'} الأساسية</span>
              <span className="font-semibold text-slate-800 tabular-nums">{estimate.baseFare} ج.م</span>
            </div>
            {estimate.extraStopsFee > 0 && (
              <div className="flex justify-between">
                <span>محطات توقف إضافية ({extraStops})</span>
                <span className="font-semibold text-slate-800 tabular-nums">
                  +{estimate.extraStopsFee} ج.م
                </span>
              </div>
            )}
            {estimate.nightSurchargeActive && (
              <div className="flex justify-between text-amber-700">
                <span className="flex items-center gap-1">
                  <Moon className="h-3.5 w-3.5" />
                  إضافة فترة الليل (23:00 - 05:00)
                </span>
                <span className="font-semibold tabular-nums">+{estimate.nightSurcharge} ج.م</span>
              </div>
            )}
          </div>

          {/* Rider Editable Offer Price (Respects Admin negotiationEnabled + minFare) */}
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="rider-offer-input"
                className="text-xs font-bold text-emerald-950"
              >
                {negotiationEnabled
                  ? `عرض السعر المقترح منك (الحد الأدنى ${vehicleMinFare} ج.م)`
                  : 'التعريفة المعتمدة للمشوار (التفاوض موقوف من الإدارة)'}
              </label>
              {negotiationEnabled && isOfferEdited && parsedOffer !== estimate.finalPrice && (
                <button
                  type="button"
                  onClick={() => {
                    setIsOfferEdited(false);
                    setRiderOfferInput(String(Math.max(vehicleMinFare, estimate.finalPrice)));
                  }}
                  className="text-[11px] font-bold text-emerald-800 underline hover:text-emerald-950"
                >
                  إرجاع للاسترشادي ({estimate.finalPrice} ج.م)
                </button>
              )}
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              {negotiationEnabled && (
                <button
                  type="button"
                  onClick={() => handleAdjustOffer(-5)}
                  className="flex min-h-[46px] min-w-[68px] items-center justify-center rounded-xl border border-emerald-300 bg-white px-3 text-sm font-extrabold text-slate-800 tabular-nums transition hover:bg-slate-50 active:scale-[0.98]"
                >
                  -5 ج.م
                </button>
              )}
              <input
                id="rider-offer-input"
                type="number"
                min={vehicleMinFare}
                step={1}
                readOnly={!negotiationEnabled}
                inputMode="numeric"
                value={negotiationEnabled ? riderOfferInput : String(suggestedPrice)}
                onChange={(e) => {
                  if (!negotiationEnabled) return;
                  setIsOfferEdited(true);
                  setRiderOfferInput(e.target.value);
                }}
                className="min-h-[46px] w-full rounded-xl border border-emerald-300 bg-white px-3 text-center text-lg font-extrabold text-emerald-900 tabular-nums focus:border-emerald-700 focus:outline-none read-only:bg-slate-100"
              />
              {negotiationEnabled && (
                <button
                  type="button"
                  onClick={() => handleAdjustOffer(5)}
                  className="flex min-h-[46px] min-w-[68px] items-center justify-center rounded-xl border border-emerald-300 bg-white px-3 text-sm font-extrabold text-emerald-800 tabular-nums transition hover:bg-emerald-50 active:scale-[0.98]"
                >
                  +5 ج.م
                </button>
              )}
            </div>
            <p className="mt-2 text-[11px] text-slate-600 tabular-nums">
              {negotiationEnabled
                ? `الحد الأدنى المعتمد لـ ${VEHICLE_LABELS[vehicleType]}: ${vehicleMinFare} ج.م · يمكنك التفاوض مع الكباتن قبل القبول.`
                : `يتم إرسال الطلب بالسعر الثابت المحدد من الإدارة (${suggestedPrice} ج.م).`}
            </p>
          </div>

          {estimate.exceedsCashLimit && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              <span>
                قيمة الطلب النقدي ({parsedCash} ج.م) تتجاوز الحد الأقصى المسموح به ({settings.maxCashOrderLimit} ج.م).
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={isRiderBanned || estimate.exceedsCashLimit || isSubmitting}
            className="mt-4 flex min-h-[50px] w-full items-center justify-center rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 active:scale-[0.99]"
          >
            {isSubmitting ? 'جاري نشر الطلب...' : `إرسال الطلب بعرض ${parsedOffer} ج.م`}
          </button>

          {feedback && (
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}
        </form>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-4 text-center text-xs text-slate-600">
          اختر نقطة الانطلاق ونقطة الوصول لحساب المسافة والسعر الاسترشادي ثم تحديد عرضك للسائقين.
        </div>
      )}

      {/* Active & Recent Orders Status + Driver Offers */}
      {activeOrders.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">حالة طلباتك وعروض السائقين</h3>
            <button
              type="button"
              onClick={() => void refreshAllFromBackend()}
              className="flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncingData ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          </div>
          <div className="mt-3 divide-y divide-slate-100">
            {activeOrders.map((order) => {
              const orderOffers = (order.offers ?? []).filter(
                (of) => of.status !== 'rejected' && of.vehicleType === order.vehicleType
              );
              const isLoadingOrderOffers = Boolean(loadingOffersFor[order.id]);
              const safeSuggested = order.suggestedPrice > 0 ? order.suggestedPrice : order.riderOfferPrice;
              const safeRiderOffer = order.riderOfferPrice > 0 ? order.riderOfferPrice : safeSuggested;
              const safeFinalPrice = order.finalPrice > 0 ? order.finalPrice : safeRiderOffer;
              const displayRiderName =
                order.customerName && order.customerName.trim()
                  ? order.customerName
                  : customerName || 'راكب القرية';

              return (
                <div key={order.id} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900 tabular-nums">
                      #{order.id} · {order.serviceType === 'ride' ? 'مشوار' : 'توصيل'} ({VEHICLE_LABELS[order.vehicleType]})
                    </div>
                    <div className="text-left">
                      <div className="text-sm font-extrabold text-emerald-800 tabular-nums">
                        {order.status === 'pending'
                          ? `عرضك: ${safeRiderOffer} ج.م`
                          : `المتفق عليه: ${safeFinalPrice} ج.م`}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        الاسترشادي: {safeSuggested} ج.م
                      </div>
                    </div>
                  </div>
                  <div className="mt-1 text-xs font-semibold text-slate-800">
                    الراكب: {displayRiderName}
                    {order.customerPhone ? ` · ${order.customerPhone}` : ''}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600">
                    من: {order.pickup.label} ← إلى: {order.dropoff.label}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      {order.status === 'completed' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                      ) : (
                        <Clock className="h-4 w-4 text-amber-600" />
                      )}
                      <span>
                        {ORDER_STATUS_LABELS[order.status]}
                        {order.driverName ? ` (${order.driverName})` : ''}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {canUseMap && (order.status === 'accepted' || order.status === 'in_progress') && (
                        <button
                          type="button"
                          onClick={() => onTrackDriver?.(order)}
                          className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800 active:scale-[0.98]"
                        >
                          <LocateFixed className="h-3.5 w-3.5" />
                          <span>متابعة السائق على الخريطة</span>
                        </button>
                      )}
                      {(order.status === 'pending' ||
                        order.status === 'accepted' ||
                        order.status === 'in_progress') && (
                        <button
                          type="button"
                          onClick={() => cancelOrder(order.id)}
                          title="إلغاء مجاني بدون أي خصم"
                          className="flex min-h-[38px] items-center gap-1 rounded-xl border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>إلغاء (بدون خصم)</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Driver Offers List for Pending Orders */}
                  {order.status === 'pending' && (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          عروض سائقي {VEHICLE_LABELS[order.vehicleType]} ({orderOffers.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleRefreshOffers(order.id)}
                          className="flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${isLoadingOrderOffers ? 'animate-spin' : ''}`}
                          />
                          <span>جلب العروض</span>
                        </button>
                      </div>

                      {orderOffers.length === 0 ? (
                        <div className="mt-2 rounded-lg border border-dashed border-slate-200 bg-white p-2.5 text-center text-xs text-slate-500">
                          تم إرسال طلبك لسائقي {VEHICLE_LABELS[order.vehicleType]} فقط... بانتظار عروضهم.
                        </div>
                      ) : (
                        <div className="mt-2.5 space-y-2">
                          {orderOffers.map((offer) => {
                            const safeOfferPrice =
                              offer.offeredPrice > 0 ? offer.offeredPrice : safeRiderOffer;
                            const matchesRider = safeOfferPrice <= safeRiderOffer;
                            return (
                              <div
                                key={offer.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-slate-900">
                                    {offer.driverName} · {VEHICLE_LABELS[offer.vehicleType]}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-600 tabular-nums">
                                    <span className="flex items-center gap-1">
                                      <Timer className="h-3 w-3 text-slate-500" />
                                      الوصول خلال {offer.etaMinutes} دقيقة
                                    </span>
                                    <span
                                      className={
                                        matchesRider
                                          ? 'font-semibold text-emerald-700'
                                          : 'font-semibold text-amber-700'
                                      }
                                    >
                                      {matchesRider ? 'وافق على عرضك' : 'عرض بسعر مختلف'}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-base font-extrabold text-emerald-800 tabular-nums ml-1">
                                    {safeOfferPrice} ج.م
                                  </span>
                                  <button
                                    type="button"
                                    disabled={acceptingOfferId === offer.id}
                                    onClick={() => void handleAcceptOffer(order.id, offer.id)}
                                    className="flex min-h-[40px] items-center justify-center rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:bg-slate-300"
                                  >
                                    {acceptingOfferId === offer.id ? 'جاري التأكيد...' : 'قبول العرض'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void rejectDriverOffer(order.id, offer.id)}
                                    className="flex min-h-[40px] items-center justify-center rounded-lg border border-red-200 bg-red-50/70 px-2.5 text-xs font-bold text-red-700 transition hover:bg-red-100"
                                  >
                                    رفض
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {canUseMap && (
                    <ExternalMapLinks pickup={order.pickup} dropoff={order.dropoff} compact />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
        </div>
      )}

      {/* Popup Notification Modal for New Ride / Driver Offer / Acceptance */}
      {ridePopup && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                  <Bell className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900">
                    {ridePopup.type === 'created' && 'تم إرسال طلب المشوار الجديد'}
                    {ridePopup.type === 'new_offer' && 'وصلك عرض سعر من سائق!'}
                    {ridePopup.type === 'accepted' && 'تم الاتفاق وقبول المشوار'}
                  </h4>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    طلب #{ridePopup.order.id} · {VEHICLE_LABELS[ridePopup.order.vehicleType]}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRidePopup(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
              <div>
                <strong>الراكب:</strong> {ridePopup.order.customerName || customerName}
              </div>
              <div>
                <strong>من:</strong> {ridePopup.order.pickup.label}
              </div>
              <div>
                <strong>إلى:</strong> {ridePopup.order.dropoff.label}
              </div>

              {ridePopup.type === 'created' && (
                <div className="flex items-center justify-between border-t border-slate-200 pt-2 font-bold tabular-nums">
                  <span>عرضك المرسل:</span>
                  <span className="text-base text-emerald-800">
                    {ridePopup.order.riderOfferPrice > 0
                      ? ridePopup.order.riderOfferPrice
                      : ridePopup.order.suggestedPrice}{' '}
                    ج.م
                  </span>
                </div>
              )}

              {ridePopup.type === 'new_offer' && (
                <div className="border-t border-slate-200 pt-2 space-y-1 tabular-nums">
                  <div>
                    <strong>السائق:</strong> {ridePopup.offer.driverName} (
                    {VEHICLE_LABELS[ridePopup.offer.vehicleType]})
                  </div>
                  <div className="flex items-center justify-between font-bold">
                    <span>السعر المقترح (خلال {ridePopup.offer.etaMinutes} د):</span>
                    <span className="text-base text-emerald-800">
                      {ridePopup.offer.offeredPrice > 0
                        ? ridePopup.offer.offeredPrice
                        : ridePopup.order.riderOfferPrice}{' '}
                      ج.م
                    </span>
                  </div>
                </div>
              )}

              {ridePopup.type === 'accepted' && (
                <div className="border-t border-slate-200 pt-2 space-y-1 tabular-nums">
                  <div>
                    <strong>السائق المنفذ:</strong> {ridePopup.offer.driverName}
                  </div>
                  <div className="flex items-center justify-between font-bold">
                    <span>السعر المتفق عليه:</span>
                    <span className="text-base text-emerald-800">
                      {ridePopup.offer.offeredPrice > 0
                        ? ridePopup.offer.offeredPrice
                        : ridePopup.order.riderOfferPrice}{' '}
                      ج.م
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-700 font-semibold">
                    تم تأكيد الاتفاق بين الطرفين وحذف سجل الرحلات السابق تلقائياً.
                  </p>
                </div>
              )}
            </div>

            {ridePopup.type === 'new_offer' ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const { order, offer } = ridePopup;
                    await handleAcceptOffer(order.id, offer.id);
                  }}
                  className="flex min-h-[46px] flex-1 items-center justify-center rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800"
                >
                  موافقة على العرض الآن
                </button>
                <button
                  type="button"
                  onClick={() => setRidePopup(null)}
                  className="min-h-[46px] rounded-xl border border-slate-200 px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  لاحقاً
                </button>
              </div>
            ) : ridePopup.type === 'accepted' ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onTrackDriver?.(ridePopup.order);
                    setRidePopup(null);
                  }}
                  className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800"
                >
                  <LocateFixed className="h-4 w-4" />
                  <span>متابعة السائق على الخريطة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRidePopup(null)}
                  className="min-h-[46px] rounded-xl border border-slate-200 px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  إغلاق
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setRidePopup(null)}
                className="flex min-h-[46px] w-full items-center justify-center rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800"
              >
                حسناً
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};



