import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Car,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  FileCheck2,
  HandCoins,
  History,
  LocateFixed,
  MapPinCheck,
  Navigation,
  PhoneCall,
  Play,
  Power,
  RefreshCw,
  Send,
  Smartphone,
  Upload,
  Volume2,
  VolumeX,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { ExternalMapLinks } from '@/src/components/ExternalMapLinks';
import { TripHistoryList } from '@/src/components/TripHistoryList';
import { useAppStore } from '@/src/context/AppStoreContext';
import { VEHICLE_LABELS } from '@/src/lib/constants';
import { computeDriverTripBreakdown } from '@/src/lib/geoUtils';
import {
  isDriverSoundEnabled,
  playGentleDriverAlert,
  setDriverSoundEnabled,
  unlockDriverAudio,
} from '@/src/lib/soundAlert';
import type { Order, OrderStatus, VehicleType } from '@/src/types/app';

interface DriverViewProps {
  canUseMap?: boolean;
}

const CAPTAIN_TRIP_STAGES: Array<{ key: OrderStatus; label: string }> = [
  { key: 'accepted', label: 'تم القبول' },
  { key: 'arrived', label: 'وصلت لموقع الراكب' },
  { key: 'in_progress', label: 'بدأت الرحلة' },
  { key: 'completed', label: 'إنهاء وتحصيل' },
];

export const DriverView: React.FC<DriverViewProps> = ({ canUseMap = true }) => {
  const {
    authSession,
    drivers,
    orders,
    transactions,
    settings,
    isSyncingData,
    submitDriverVerification,
    toggleDriverAvailability,
    updateDriverLiveLocation,
    submitDriverOffer,
    markDriverArrived,
    startOrder,
    completeOrder,
    cancelOrder,
    refreshPendingOrders,
    refreshAllFromBackend,
  } = useAppStore();

  const [driverTab, setDriverTab] = useState<'live' | 'history'>('live');
  const [isRefreshingOrders, setIsRefreshingOrders] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(isDriverSoundEnabled);
  const [gpsStatus, setGpsStatus] = useState<'active' | 'denied' | 'idle'>('idle');

  // KYC Verification Form State (when user has not registered as a Captain yet)
  const [kycNationalId, setKycNationalId] = useState('');
  const [kycVehicleType, setKycVehicleType] = useState<VehicleType>('tuktuk');
  const [kycPlateNumber, setKycPlateNumber] = useState('');
  const [kycDocName, setKycDocName] = useState('');
  const [kycDocPreview, setKycDocPreview] = useState<string | undefined>(undefined);
  const [kycError, setKycError] = useState<string | null>(null);
  const [kycSubmitting, setKycSubmitting] = useState(false);

  // InDrive counter-offer state per orderId
  const [counterOpenFor, setCounterOpenFor] = useState<Record<string, boolean>>({});
  const [counterPrices, setCounterPrices] = useState<Record<string, string>>({});
  const [counterEtas, setCounterEtas] = useState<Record<string, string>>({});
  const [submittingOfferFor, setSubmittingOfferFor] = useState<string | null>(null);

  const [driverAlert, setDriverAlert] = useState<{
    type: 'new_order' | 'offer_accepted';
    order: Order;
  } | null>(null);

  const [showRechargeModal, setShowRechargeModal] = useState(false);
  const [rechargeCopied, setRechargeCopied] = useState(false);

  const seenPendingOrderIdsRef = useRef<Set<string>>(new Set());
  const seenPendingOfferKeysRef = useRef<Set<string>>(new Set());
  const alertBaselineReadyRef = useRef<boolean>(false);
  const seenAcceptedOrderIdsRef = useRef<Set<string>>(new Set());
  const acceptedBaselineReadyRef = useRef<boolean>(false);
  const prevDriverModeRef = useRef<boolean>(false);

  // Resolve logged-in user's Captain profile (by driverId or matching phone)
  const driver = authSession?.driverId
    ? drivers.find((d) => d.id === authSession.driverId)
    : authSession?.riderPhone
    ? drivers.find((d) => d.phone === authSession.riderPhone)
    : undefined;

  const verificationStatus =
    driver?.verificationStatus ?? (driver?.isActive ? 'approved' : 'pending');
  const isDriverApproved = Boolean(driver && driver.isActive && verificationStatus === 'approved');
  const isDriverModeOn = Boolean(
    driver && isDriverApproved && driver.mapAllowed === true && driver.isAvailable
  );
  const negotiationEnabled = settings.negotiationEnabled !== false;

  const myActiveOrders = driver
    ? orders.filter(
        (o) =>
          o.driverId === driver.id &&
          (o.status === 'accepted' || o.status === 'arrived' || o.status === 'in_progress')
      )
    : [];

  const hasSubmittedPendingOffer = Boolean(
    driver &&
      orders.some(
        (o) =>
          o.status === 'pending' &&
          o.vehicleType === driver.vehicleType &&
          (o.offers ?? []).some((of) => of.driverId === driver.id)
      )
  );

  // Continuously watch Captain GPS when Online or during active rides
  useEffect(() => {
    if (!driver || !isDriverApproved) return;
    if (!driver.isAvailable && myActiveOrders.length === 0) {
      setGpsStatus('idle');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('denied');
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsStatus('active');
        updateDriverLiveLocation(driver.id, pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setGpsStatus('denied');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [driver, isDriverApproved, driver?.id, driver?.isAvailable, myActiveOrders.length, updateDriverLiveLocation]);

  useEffect(() => {
    void refreshPendingOrders();
    void refreshAllFromBackend();
    if (!driver?.isAvailable && !hasSubmittedPendingOffer && myActiveOrders.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      void refreshPendingOrders();
      void refreshAllFromBackend();
    }, 7000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driver?.isAvailable, hasSubmittedPendingOffer, myActiveOrders.length]);

  // Clear inline rider offer alert immediately when Driver Mode is Offline
  useEffect(() => {
    if (!isDriverModeOn) {
      setDriverAlert((prev) => (prev?.type === 'new_order' ? null : prev));
    }
  }, [isDriverModeOn]);

  // Trigger inline Captain-Mode-only alert for vehicle-matched orders & acceptance
  useEffect(() => {
    if (!driver || !isDriverApproved) return;

    const matchingPending = orders.filter(
      (o) => o.status === 'pending' && o.vehicleType === driver.vehicleType
    );
    const nextOrderIds = new Set(matchingPending.map((o) => o.id));
    const nextOfferKeys = new Set<string>();

    matchingPending.forEach((order) => {
      (order.offers ?? []).forEach((offer) => {
        if (offer.status === 'pending') {
          nextOfferKeys.add(`${order.id}:${offer.id}:${offer.offeredPrice}`);
        }
      });
    });

    const justTurnedOnMode = isDriverModeOn && !prevDriverModeRef.current;
    prevDriverModeRef.current = isDriverModeOn;

    if (!alertBaselineReadyRef.current) {
      seenPendingOrderIdsRef.current = nextOrderIds;
      seenPendingOfferKeysRef.current = nextOfferKeys;
      alertBaselineReadyRef.current = true;
      if (isDriverModeOn && matchingPending.length > 0 && myActiveOrders.length === 0) {
        setDriverAlert({ type: 'new_order', order: matchingPending[0] });
      }
    } else if (isDriverModeOn && myActiveOrders.length === 0) {
      const newlyArrivedOrders = matchingPending.filter(
        (o) => !seenPendingOrderIdsRef.current.has(o.id)
      );

      let hasNewPendingOffer = false;
      nextOfferKeys.forEach((key) => {
        if (!seenPendingOfferKeysRef.current.has(key)) {
          hasNewPendingOffer = true;
        }
      });

      seenPendingOrderIdsRef.current = nextOrderIds;
      seenPendingOfferKeysRef.current = nextOfferKeys;

      if (newlyArrivedOrders.length > 0) {
        setDriverAlert({ type: 'new_order', order: newlyArrivedOrders[0] });
        if (soundEnabled) {
          playGentleDriverAlert();
        }
      } else if (justTurnedOnMode && matchingPending.length > 0) {
        setDriverAlert({ type: 'new_order', order: matchingPending[0] });
        if (soundEnabled) {
          playGentleDriverAlert();
        }
      } else if (hasNewPendingOffer && soundEnabled) {
        playGentleDriverAlert();
      }
    } else {
      seenPendingOrderIdsRef.current = nextOrderIds;
      seenPendingOfferKeysRef.current = nextOfferKeys;
    }

    const acceptedForMe = orders.filter(
      (o) => o.driverId === driver.id && o.status === 'accepted'
    );
    const nextAcceptedIds = new Set(acceptedForMe.map((o) => o.id));

    if (!acceptedBaselineReadyRef.current) {
      seenAcceptedOrderIdsRef.current = nextAcceptedIds;
      acceptedBaselineReadyRef.current = true;
    } else {
      const newlyAccepted = acceptedForMe.find(
        (o) => !seenAcceptedOrderIdsRef.current.has(o.id)
      );
      seenAcceptedOrderIdsRef.current = nextAcceptedIds;
      if (newlyAccepted) {
        setDriverTab('live');
        setDriverAlert({ type: 'offer_accepted', order: newlyAccepted });
        if (soundEnabled) {
          playGentleDriverAlert();
        }
      }
    }
  }, [orders, soundEnabled, driver, isDriverApproved, isDriverModeOn, myActiveOrders.length]);

  const handleToggleSound = () => {
    unlockDriverAudio();
    const next = !soundEnabled;
    setSoundEnabled(next);
    setDriverSoundEnabled(next);
    if (next) {
      playGentleDriverAlert();
    }
  };

  const handleRefreshPending = async () => {
    unlockDriverAudio();
    setIsRefreshingOrders(true);
    await Promise.all([refreshPendingOrders(), refreshAllFromBackend()]);
    setIsRefreshingOrders(false);
  };

  const handleManualGpsPing = () => {
    if (!driver || typeof navigator === 'undefined' || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsStatus('active');
        updateDriverLiveLocation(driver.id, pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setGpsStatus('denied');
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  const handleDocFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setKycDocName(file.name);
    if (file.size <= 350_000) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setKycDocPreview(reader.result);
        }
      };
      reader.readAsDataURL(file);
    } else {
      setKycDocPreview(undefined);
    }
  };

  const handleKycSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setKycError(null);
    setKycSubmitting(true);
    try {
      const res = await submitDriverVerification({
        nationalId: kycNationalId,
        vehicleType: kycVehicleType,
        plateNumber: kycPlateNumber,
        documentName: kycDocName || undefined,
        documentPreview: kycDocPreview,
      });
      if (!res.ok) {
        setKycError(res.error || 'تعذر إرسال بيانات التوثيق.');
      }
    } finally {
      setKycSubmitting(false);
    }
  };

  // STEP A: User has not registered Driver KYC documents yet
  if (!driver) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-start gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <FileCheck2 className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              توثيق حساب الكابتن (للعمل على مشواري)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              أدخل بيانات مركبتك ورقم البطاقة لبدء المراجعة من الإدارة وتفعيل استقبال الطلبات
            </p>
          </div>
        </div>

        {kycError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
            {kycError}
          </div>
        )}

        <form onSubmit={handleKycSubmit} className="space-y-3">
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <CreditCard className="h-3.5 w-3.5 text-emerald-700" />
              <span>رقم البطاقة القومي (14 رقم)</span>
            </label>
            <input
              type="text"
              required
              inputMode="numeric"
              maxLength={14}
              value={kycNationalId}
              onChange={(e) => setKycNationalId(e.target.value)}
              placeholder="29501011501234"
              className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold text-slate-900 tabular-nums focus:border-emerald-700 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Car className="h-3.5 w-3.5 text-emerald-700" />
                <span>نوع المركبة</span>
              </label>
              <select
                value={kycVehicleType}
                onChange={(e) => setKycVehicleType(e.target.value as VehicleType)}
                className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
              >
                <option value="tuktuk">توكتوك</option>
                <option value="motorcycle">موتوسيكل</option>
                <option value="car">سيارة ملاكي</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-800">
                رقم اللوحة
              </label>
              <input
                type="text"
                required
                value={kycPlateNumber}
                onChange={(e) => setKycPlateNumber(e.target.value)}
                placeholder="مثال: ل ط أ 412"
                className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-800">
              صورة البطاقة أو الرخصة (اختياري)
            </label>
            <label className="flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100">
              <Upload className="h-4 w-4 text-emerald-700" />
              <span>{kycDocName ? `تم اختيار: ${kycDocName}` : 'اختر صورة البطاقة / الرخصة'}</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleDocFileChange}
                className="hidden"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={kycSubmitting}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white transition hover:bg-emerald-800 disabled:bg-slate-300"
          >
            <FileCheck2 className="h-4 w-4" />
            <span>{kycSubmitting ? 'جاري إرسال البيانات...' : 'إرسال طلب التوثيق للإدارة'}</span>
          </button>
        </form>
      </div>
    );
  }

  // STEP B: Verification Pending or Suspended/Banned Guard
  if (verificationStatus === 'pending') {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 space-y-3">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-amber-950">
              حساب الكابتن قيد المراجعة (Pending)
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-amber-900">
              تم استلام بيانات التوثيق الخاصة بك بنجاح. لا يمكنك استقبال طلبات الركاب إلا بعد موافقة الإدارة وتفعيل الحساب من لوحة التحكم.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-white p-3 text-xs space-y-1 text-slate-700 tabular-nums">
          <div>
            <strong>الاسم:</strong> {driver.name}
          </div>
          <div>
            <strong>المركبة:</strong> {VEHICLE_LABELS[driver.vehicleType]} · <strong>اللوحة:</strong>{' '}
            {driver.plateNumber}
          </div>
          {driver.nationalId && (
            <div>
              <strong>البطاقة:</strong> ••••••••••{driver.nationalId.slice(-4)}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => void refreshAllFromBackend()}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-amber-300 bg-white px-4 text-xs font-bold text-amber-950 hover:bg-amber-100/50"
        >
          <RefreshCw className={`h-4 w-4 ${isSyncingData ? 'animate-spin' : ''}`} />
          <span>تحديث حالة المراجعة</span>
        </button>
      </div>
    );
  }

  if (verificationStatus === 'banned' || verificationStatus === 'suspended' || !driver.isActive) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-5 space-y-2.5 text-center">
        <AlertTriangle className="mx-auto h-8 w-8 text-red-700" />
        <h3 className="text-sm font-extrabold text-red-950">
          {verificationStatus === 'banned'
            ? 'تم حظر حساب الكابتن من الإدارة'
            : 'حساب الكابتن موقوف حالياً'}
        </h3>
        <p className="text-xs leading-relaxed text-red-800">
          يرجى مراجعة إدارة مشواري لإعادة تفعيل الحساب والسماح باستقبال الطلبات.
        </p>
      </div>
    );
  }

  const isLowBalance = driver.walletBalance < 11;
  const minVehicleFare = settings.vehicles[driver.vehicleType]?.minFare ?? 5;
  // Strict vehicle-type isolation: show ONLY pending orders matching this captain's vehicle type
  const pendingOrders = orders.filter(
    (o) => o.status === 'pending' && o.vehicleType === driver.vehicleType
  );
  const pastDriverOrders = orders.filter(
    (o) =>
      o.driverId === driver.id &&
      (o.status === 'completed' || o.status === 'cancelled')
  );
  const driverTransactions = transactions
    .filter((tx) => tx.driverId === driver.id)
    .slice(0, 6);

  // Focused Accepted Trip Mode: when accepted, arrived, or in_progress, display ONLY the active trip + map
  if (myActiveOrders.length > 0) {
    const activeOrder = myActiveOrders[0];
    const safeFinalPrice =
      activeOrder.finalPrice > 0
        ? activeOrder.finalPrice
        : activeOrder.riderOfferPrice > 0
        ? activeOrder.riderOfferPrice
        : activeOrder.suggestedPrice > 0
        ? activeOrder.suggestedPrice
        : minVehicleFare;
    const safeCommission =
      activeOrder.commissionAmount > 0
        ? activeOrder.commissionAmount
        : Number(((safeFinalPrice * settings.commissionPercent) / 100).toFixed(2));
    const safeDriverNet =
      activeOrder.driverNetAmount > 0
        ? activeOrder.driverNetAmount
        : Number((safeFinalPrice - safeCommission).toFixed(2));
    const displayRiderName = activeOrder.customerName?.trim() || 'راكب القرية';
    const leg = computeDriverTripBreakdown({
      driverLocation: driver.liveLocation,
      pickup: activeOrder.pickup,
      dropoff: activeOrder.dropoff,
      orderDistanceKm: activeOrder.distanceKm,
    });

    const stageIdxMap: Record<OrderStatus, number> = {
      pending: -1,
      accepted: 0,
      arrived: 1,
      in_progress: 2,
      completed: 3,
      cancelled: -1,
    };
    const currentStageIdx = stageIdxMap[activeOrder.status] ?? 0;

    return (
      <div className="space-y-4" onPointerDown={unlockDriverAudio}>
        <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs space-y-3.5">
          <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <div className="text-[11px] font-bold text-emerald-700">حالة الطلب الجاري</div>
              <h3 className="text-sm font-extrabold text-slate-900 tabular-nums">
                طلب #{activeOrder.id} · {activeOrder.serviceType === 'ride' ? 'مشوار' : 'توصيل'} (
                {VEHICLE_LABELS[activeOrder.vehicleType]})
              </h3>
              <div className="mt-0.5 text-[11px] font-semibold text-slate-600">
                {activeOrder.status === 'accepted' && 'تم القبول — توجّه الآن لموقع الراكب'}
                {activeOrder.status === 'arrived' && 'وصلت لموقع الراكب — بانتظار بدء الرحلة'}
                {activeOrder.status === 'in_progress' && 'بدأت الرحلة — متجه إلى الوجهة'}
              </div>
            </div>
            <div className="text-left">
              <div className="text-[11px] text-slate-500">الأجرة المتفق عليها</div>
              <span className="text-xl font-extrabold text-emerald-800 tabular-nums">
                {safeFinalPrice} ج.م
              </span>
            </div>
          </div>

          {/* Ordered 4-Stage Trip Stepper */}
          <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-2 text-center text-[10px] font-bold">
            {CAPTAIN_TRIP_STAGES.map((stage, idx) => (
              <div
                key={stage.key}
                className={`rounded-lg px-1 py-1.5 ${
                  idx === currentStageIdx
                    ? 'bg-emerald-700 text-white'
                    : idx < currentStageIdx
                    ? 'bg-emerald-100 text-emerald-900'
                    : 'text-slate-400'
                }`}
              >
                {stage.label}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span className="font-semibold text-slate-700">
              {gpsStatus === 'active'
                ? 'GPS متصل: يتم عرض موقعك للراكب على الخريطة'
                : 'فعّل GPS لتحديث موقعك على الخريطة'}
            </span>
            <button
              type="button"
              onClick={handleManualGpsPing}
              className="flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <LocateFixed className="h-3.5 w-3.5 text-blue-700" />
              <span>تحديث موقعي</span>
            </button>
          </div>

          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <div>
              <strong>الراكب:</strong> {displayRiderName}{' '}
              {activeOrder.customerPhone ? `(${activeOrder.customerPhone})` : ''}
            </div>
            <div>
              <strong>من:</strong> {activeOrder.pickup.label}
            </div>
            <div>
              <strong>إلى:</strong> {activeOrder.dropoff.label}
            </div>
            {activeOrder.deliveryNotes && (
              <div>
                <strong>تفاصيل:</strong> {activeOrder.deliveryNotes}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-center text-[11px] tabular-nums">
            <div>
              <div className="text-slate-500">الوصول للراكب</div>
              <div className="mt-0.5 font-extrabold text-blue-700">
                {leg.pickupDistanceKm} كم · {leg.pickupEtaMinutes} د
              </div>
            </div>
            <div className="border-r border-slate-200">
              <div className="text-slate-500">مسار وإتمام المشوار</div>
              <div className="mt-0.5 font-extrabold text-slate-900">
                {leg.tripDistanceKm} كم · {leg.tripEtaMinutes} د
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 tabular-nums">
            العمولة عند التحصيل: {safeCommission} ج.م · الصافي لك: {safeDriverNet} ج.م
          </div>

          {canUseMap && (
            <ExternalMapLinks
              pickup={activeOrder.pickup}
              dropoff={activeOrder.dropoff}
              compact
            />
          )}

          {/* Ordered Stage Action Control Bar */}
          <div className="space-y-2 border-t border-slate-100 pt-3">
            {activeOrder.status === 'accepted' && (
              <button
                type="button"
                onClick={() => markDriverArrived(activeOrder.id)}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-bold text-white transition hover:bg-blue-800"
              >
                <MapPinCheck className="h-4 w-4" />
                <span>وصلت لموقع الراكب</span>
              </button>
            )}

            {activeOrder.status === 'arrived' && (
              <button
                type="button"
                onClick={() => startOrder(activeOrder.id)}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 text-sm font-bold text-white transition hover:bg-amber-700"
              >
                <Play className="h-4 w-4" />
                <span>بدأت الرحلة</span>
              </button>
            )}

            {activeOrder.status === 'in_progress' && (
              <button
                type="button"
                onClick={() => void completeOrder(activeOrder.id)}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white transition hover:bg-emerald-800"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>تم إنهاء الرحلة وتحصيل الأجرة ({safeFinalPrice} ج.م)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => cancelOrder(activeOrder.id)}
              title="إلغاء الرحلة بدون خصم من المحفظة"
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50/70 px-3 text-xs font-bold text-red-700 hover:bg-red-100"
            >
              <XCircle className="h-4 w-4" />
              <span>إلغاء الرحلة (بدون خصم)</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4" onPointerDown={unlockDriverAudio}>
      {/* Captain Account Header & Online/Offline Availability */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <div className="text-xs font-semibold text-slate-500">وضع الكابتن المعتمد</div>
            <h3 className="text-base font-extrabold text-slate-900">{driver.name}</h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleSound}
              title={soundEnabled ? 'إيقاف التنبيه الصوتي' : 'تفعيل التنبيه الصوتي'}
              className={`flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                soundEnabled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span>{soundEnabled ? 'تنبيه مفعل' : 'صامت'}</span>
            </button>

            <button
              type="button"
              onClick={handleManualGpsPing}
              title="تحديث موقع GPS الخاص بك"
              className={`flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                gpsStatus === 'active'
                  ? 'border-blue-200 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <LocateFixed className="h-3.5 w-3.5" />
              <span>{gpsStatus === 'active' ? 'GPS متصل' : 'تحديث موقعي'}</span>
            </button>

            <button
              type="button"
              disabled={!driver.isActive || driver.mapAllowed !== true}
              onClick={() => toggleDriverAvailability(driver.id)}
              className={`flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-bold transition active:scale-[0.98] disabled:opacity-50 ${
                driver.isAvailable
                  ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                  : 'bg-slate-200 text-slate-800 hover:bg-slate-300'
              }`}
            >
              <Power className="h-4 w-4" />
              <span>
                {driver.isAvailable
                  ? 'متاح لاستقبال الطلبات (Online)'
                  : 'غير متاح (Offline)'}
              </span>
            </button>
          </div>
        </div>

        {/* Wallet & Vehicle Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-12 w-12 items-center justify-center rounded-2xl border ${
                isLowBalance
                  ? 'border-red-300 bg-red-50 text-red-600 shadow-xs'
                  : 'border-slate-200 bg-white text-emerald-700'
              }`}
            >
              <Wallet className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <span>رصيد المحفظة</span>
                {isLowBalance && (
                  <span className="rounded-md bg-red-100 px-1.5 py-0.5 text-[10px] font-black text-red-700">
                    أقل من 11 ج.م
                  </span>
                )}
              </div>
              <div
                className={`text-xl font-extrabold tabular-nums ${
                  isLowBalance ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {driver.walletBalance} جنيه
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRechargeModal(true)}
              className={`flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-black transition shadow-xs ${
                isLowBalance
                  ? 'bg-red-600 text-white hover:bg-red-700 active:scale-95 animate-pulse'
                  : 'bg-emerald-700 text-white hover:bg-emerald-800'
              }`}
            >
              <Smartphone className="h-4 w-4" />
              <span>إعادة التعبئة</span>
            </button>
          </div>
        </div>

        {driver.mapAllowed !== true && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>بانتظار سماح المالك بعرض الخرائط من لوحة الإدارة.</span>
          </div>
        )}

        {isLowBalance && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50/90 p-3.5 text-xs font-semibold text-red-950">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-5 w-5 shrink-0 text-red-600 mt-0.5" />
              <div>
                <div className="font-black text-red-950">تنبيه انخفاض الرصيد (أقل من 11 ج.م)</div>
                <div className="text-[11px] text-red-800 mt-0.5">
                  رصيدك الحالي {driver.walletBalance} ج.م. اضغط على إعادة التعبئة للتواصل وشحن المحفظة فوراً.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowRechargeModal(true)}
              className="shrink-0 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-black text-white hover:bg-red-700 active:scale-95 shadow-xs"
            >
              إعادة التعبئة
            </button>
          </div>
        )}

        {/* Inline Rider Offer Alert — ONLY shown INSIDE Driver Mode when Online */}
        {isDriverModeOn && driverAlert && driverAlert.type === 'new_order' && (() => {
          const pOrder = driverAlert.order;
          const safePrice =
            pOrder.riderOfferPrice > 0
              ? pOrder.riderOfferPrice
              : pOrder.suggestedPrice > 0
              ? pOrder.suggestedPrice
              : minVehicleFare;
          const riderName = pOrder.customerName?.trim() || 'راكب القرية';
          const leg = computeDriverTripBreakdown({
            driverLocation: driver.liveLocation,
            pickup: pOrder.pickup,
            dropoff: pOrder.dropoff,
            orderDistanceKm: pOrder.distanceKm,
          });

          return (
            <div className="mt-3 rounded-2xl border-2 border-emerald-600 bg-emerald-50/80 p-3.5 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
                    <Bell className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-xs font-extrabold text-emerald-950">
                      إشعار عرض راكب جديد ({VEHICLE_LABELS[pOrder.vehicleType]})
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-800 tabular-nums">
                      #{pOrder.id} · {riderName} · {safePrice} ج.م
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDriverAlert(null)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-emerald-100"
                  aria-label="إغلاق الإشعار"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-xl border border-emerald-200 bg-white p-2 text-center text-[11px] tabular-nums">
                <div>
                  <div className="text-slate-500">الوصول للراكب</div>
                  <div className="font-extrabold text-blue-700">
                    {leg.pickupDistanceKm} كم · {leg.pickupEtaMinutes} د
                  </div>
                </div>
                <div className="border-r border-slate-200">
                  <div className="text-slate-500">إتمام المشوار</div>
                  <div className="font-extrabold text-slate-900">
                    {leg.tripDistanceKm} كم · {leg.tripEtaMinutes} د
                  </div>
                </div>
              </div>

              <div className="mt-2 text-xs text-slate-700">
                من: <strong>{pOrder.pickup.label}</strong> ← إلى: <strong>{pOrder.dropoff.label}</strong>
              </div>

              <div className={`mt-2.5 grid gap-2 ${negotiationEnabled ? 'grid-cols-2' : 'grid-cols-1'}`}>
                <button
                  type="button"
                  onClick={async () => {
                    await submitDriverOffer({
                      orderId: pOrder.id,
                      driverId: driver.id,
                      offeredPrice: safePrice,
                      etaMinutes: leg.pickupEtaMinutes,
                    });
                    setDriverTab('live');
                    setDriverAlert(null);
                  }}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>قبول السعر ({safePrice} ج.م)</span>
                </button>
                {negotiationEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setDriverTab('live');
                      setCounterOpenFor((prev) => ({ ...prev, [pOrder.id]: true }));
                      setDriverAlert(null);
                    }}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 text-xs font-bold text-emerald-900 hover:bg-emerald-50"
                  >
                    <HandCoins className="h-4 w-4" />
                    <span>اقتراح سعر آخر</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Sub-Tabs: Live Requests vs Trip History */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setDriverTab('live')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition ${
            driverTab === 'live'
              ? 'bg-white text-emerald-800 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Navigation className="h-4 w-4 shrink-0" />
          <span>الطلبات المتاحة</span>
        </button>
        <button
          type="button"
          onClick={() => setDriverTab('history')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition tabular-nums ${
            driverTab === 'history'
              ? 'bg-white text-emerald-800 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <History className="h-4 w-4 shrink-0" />
          <span>سجل رحلاتي ({pastDriverOrders.length})</span>
        </button>
      </div>

      {driverTab === 'history' ? (
        <TripHistoryList
          role="driver"
          orders={pastDriverOrders}
          isSyncing={isSyncingData}
          onRefresh={() => void refreshAllFromBackend()}
        />
      ) : (
        <div className="space-y-5">
          {/* Pending Orders — Strictly Vehicle-Matched */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  طلبات {VEHICLE_LABELS[driver.vehicleType]} المتاحة
                </h3>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {pendingOrders.length} طلب مخصص لمركبتك قيد الانتظار
                </span>
              </div>
              <button
                type="button"
                onClick={handleRefreshPending}
                className="flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingOrders ? 'animate-spin' : ''}`} />
                <span>تحديث الطلبات</span>
              </button>
            </div>

            {!isDriverModeOn ? (
              <div className="mt-3 rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-600">
                أنت الآن «غير متاح (Offline)». قم بتبديل الحالة إلى «متاح لاستقبال الطلبات (Online)» لاستقبال طلبات {VEHICLE_LABELS[driver.vehicleType]}.
              </div>
            ) : pendingOrders.length === 0 ? (
              <div className="mt-3 rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
                لا توجد طلبات {VEHICLE_LABELS[driver.vehicleType]} متاحة حالياً.
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                {pendingOrders.map((order) => {
                  const myOffer = (order.offers ?? []).find((of) => of.driverId === driver.id);
                  const isCounterOpen = Boolean(counterOpenFor[order.id]);
                  const safeRiderOffer =
                    order.riderOfferPrice > 0
                      ? order.riderOfferPrice
                      : order.suggestedPrice > 0
                      ? order.suggestedPrice
                      : minVehicleFare;
                  const safeSuggested =
                    order.suggestedPrice > 0 ? order.suggestedPrice : safeRiderOffer;
                  const displayRiderName = order.customerName?.trim() || 'راكب القرية';

                  const leg = computeDriverTripBreakdown({
                    driverLocation: driver.liveLocation,
                    pickup: order.pickup,
                    dropoff: order.dropoff,
                    orderDistanceKm: order.distanceKm,
                  });

                  const draftPriceStr =
                    counterPrices[order.id] ?? String(safeRiderOffer + 5);
                  const draftEtaStr = counterEtas[order.id] ?? String(leg.pickupEtaMinutes);
                  const parsedCounterPrice = Math.max(
                    minVehicleFare,
                    Math.round(Number(draftPriceStr) || safeRiderOffer)
                  );
                  const parsedEta = Math.max(1, Math.round(Number(draftEtaStr) || leg.pickupEtaMinutes));

                  const estimatedCommission = Number(
                    ((safeRiderOffer * settings.commissionPercent) / 100).toFixed(2)
                  );
                  const estimatedNet = Number(
                    (safeRiderOffer - estimatedCommission).toFixed(2)
                  );

                  return (
                    <div
                      key={order.id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900">
                            #{order.id} · {order.serviceType === 'ride' ? 'مشوار ركاب' : 'توصيل طلب'} ·{' '}
                            {VEHICLE_LABELS[order.vehicleType]}
                          </div>
                          <div className="mt-1 text-xs font-bold text-slate-800">
                            الراكب: {displayRiderName}{' '}
                            {order.customerPhone ? (
                              <span className="font-normal text-slate-500 tabular-nums">
                                ({order.customerPhone})
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-600">
                            من: {order.pickup.label}
                          </div>
                          <div className="text-xs text-slate-600">
                            إلى: {order.dropoff.label}
                          </div>
                        </div>
                        <div className="text-left">
                          <div className="text-[11px] font-semibold text-slate-500">
                            عرض الراكب
                          </div>
                          <div className="text-xl font-extrabold text-emerald-800 tabular-nums">
                            {safeRiderOffer} ج.م
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            الاسترشادي: {safeSuggested} ج.م
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-center text-[11px] tabular-nums">
                        <div>
                          <div className="text-slate-500">الوصول للراكب</div>
                          <div className="mt-0.5 font-extrabold text-blue-700">
                            {leg.pickupDistanceKm} كم · خلال {leg.pickupEtaMinutes} دقيقة
                          </div>
                        </div>
                        <div className="border-r border-slate-200">
                          <div className="text-slate-500">مسار وإتمام المشوار</div>
                          <div className="mt-0.5 font-extrabold text-slate-900">
                            {leg.tripDistanceKm} كم · خلال {leg.tripEtaMinutes} دقيقة
                          </div>
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between pt-1 text-[11px] text-slate-500 tabular-nums">
                        <span>عمولة متوقعة ({settings.commissionPercent}%): {estimatedCommission} ج.م</span>
                        <span>صافي متوقع: {estimatedNet} ج.م</span>
                      </div>

                      {canUseMap && (
                        <ExternalMapLinks
                          pickup={order.pickup}
                          dropoff={order.dropoff}
                          compact
                        />
                      )}

                      {myOffer && myOffer.status === 'rejected' && (
                        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                          رفض الراكب عرضك السابق — يمكنك إرسال عرض معدل إذا رغبت.
                        </div>
                      )}

                      {myOffer && myOffer.status !== 'rejected' && (
                        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                          <span className="flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                            <span>
                              تم إرسال عرضك ({myOffer.offeredPrice > 0 ? myOffer.offeredPrice : safeRiderOffer} ج.م · الوصول خلال {myOffer.etaMinutes} د) — بانتظار موافقة الراكب
                            </span>
                          </span>
                        </div>
                      )}

                      {/* Direct Accept or Negotiate Counter-Offer */}
                      <div className={`mt-3 grid grid-cols-1 gap-2 ${negotiationEnabled ? 'sm:grid-cols-2' : ''}`}>
                        <button
                          type="button"
                          disabled={!driver.isActive || submittingOfferFor === order.id}
                          onClick={async () => {
                            setSubmittingOfferFor(order.id);
                            await submitDriverOffer({
                              orderId: order.id,
                              driverId: driver.id,
                              offeredPrice: safeRiderOffer,
                              etaMinutes: parsedEta,
                            });
                            setSubmittingOfferFor(null);
                          }}
                          className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:bg-slate-300"
                        >
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>قبول السعر ({safeRiderOffer} ج.م)</span>
                        </button>

                        {negotiationEnabled && (
                          <button
                            type="button"
                            disabled={!driver.isActive}
                            onClick={() =>
                              setCounterOpenFor((p) => ({ ...p, [order.id]: !p[order.id] }))
                            }
                            className={`flex min-h-[46px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition disabled:opacity-50 ${
                              isCounterOpen
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                            }`}
                          >
                            <HandCoins className="h-4 w-4 shrink-0" />
                            <span>{isCounterOpen ? 'إخفاء العرض البديل' : 'اقتراح سعر آخر'}</span>
                          </button>
                        )}
                      </div>

                      {/* Counter-Offer Panel */}
                      {negotiationEnabled && isCounterOpen && (
                        <div className="mt-3 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-[11px] font-bold text-slate-700">
                                السعر المقترح منك (أدنى {minVehicleFare} ج.م)
                              </label>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCounterPrices((p) => ({
                                      ...p,
                                      [order.id]: String(Math.max(minVehicleFare, parsedCounterPrice - 5)),
                                    }))
                                  }
                                  className="flex h-10 w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-800 tabular-nums"
                                >
                                  -5
                                </button>
                                <input
                                  type="number"
                                  min={minVehicleFare}
                                  value={draftPriceStr}
                                  onChange={(e) =>
                                    setCounterPrices((p) => ({
                                      ...p,
                                      [order.id]: e.target.value,
                                    }))
                                  }
                                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-center text-sm font-extrabold text-slate-900 tabular-nums focus:border-emerald-700 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCounterPrices((p) => ({
                                      ...p,
                                      [order.id]: String(parsedCounterPrice + 5),
                                    }))
                                  }
                                  className="flex h-10 w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-xs font-bold text-emerald-800 tabular-nums"
                                >
                                  +5
                                </button>
                              </div>
                            </div>

                            <div>
                              <label className="mb-1 block text-[11px] font-bold text-slate-700">
                                وقت الوصول للعميل (بالدقائق)
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={120}
                                value={draftEtaStr}
                                onChange={(e) =>
                                  setCounterEtas((p) => ({
                                    ...p,
                                    [order.id]: e.target.value,
                                  }))
                                }
                                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-center text-sm font-bold text-slate-900 tabular-nums focus:border-emerald-700 focus:outline-none"
                              />
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={!driver.isActive || submittingOfferFor === order.id}
                            onClick={async () => {
                              setSubmittingOfferFor(order.id);
                              await submitDriverOffer({
                                orderId: order.id,
                                driverId: driver.id,
                                offeredPrice: parsedCounterPrice,
                                etaMinutes: parsedEta,
                              });
                              setSubmittingOfferFor(null);
                              setCounterOpenFor((p) => ({ ...p, [order.id]: false }));
                            }}
                            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white transition hover:bg-slate-800 disabled:bg-slate-300"
                          >
                            <Send className="h-3.5 w-3.5" />
                            <span>
                              {submittingOfferFor === order.id
                                ? 'جاري إرسال العرض...'
                                : `إرسال العرض (${parsedCounterPrice} ج.م · خلال ${parsedEta} د)`}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {driverTransactions.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-bold text-slate-900">سجل معاملات محفظتك</h3>
              <div className="mt-2 divide-y divide-slate-100">
                {driverTransactions.map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-slate-800">{tx.note}</div>
                      <div className="text-[11px] text-slate-400">
                        {new Date(tx.createdAt).toLocaleTimeString('ar-EG', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                    <div
                      className={`font-bold tabular-nums ${
                        tx.amount >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {tx.amount >= 0 ? `+${tx.amount}` : tx.amount} ج.م
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Offer Accepted Confirmation */}
      {driverAlert && driverAlert.type === 'offer_accepted' && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900">
                    تم قبول عرضك من الراكب!
                  </h4>
                  <p className="text-xs text-slate-500">
                    طلب #{driverAlert.order.id} ·{' '}
                    {driverAlert.order.serviceType === 'ride' ? 'مشوار ركاب' : 'توصيل طلب'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDriverAlert(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setDriverTab('live');
                setDriverAlert(null);
              }}
              className="mt-4 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800"
            >
              <Navigation className="h-4 w-4" />
              <span>عرض الطلب والخريطة الآن</span>
            </button>
          </div>
        </div>
      )}

      {/* Driver Recharge Contact Modal */}
      {showRechargeModal && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 space-y-4 shadow-2xl text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600 ring-4 ring-red-100">
              <Smartphone className="h-7 w-7 text-red-600 animate-pulse" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-slate-900">
                إعادة تعبئة رصيد المحفظة
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                يرجى التواصل لإعادة شحن المحفظة فوراً وتفعيل استقبال الرحلات:
              </p>
            </div>

            <div className="rounded-2xl border border-red-200 bg-red-50/80 p-4 space-y-1.5">
              <div className="text-[11px] font-bold text-red-800">
                رقم الشحن والاستفسارات (إدارة مشواري)
              </div>
              <div
                className="font-mono text-2xl font-black text-red-600 tracking-wider tabular-nums"
                dir="ltr"
              >
                {settings.supportPhone || '01093837752'}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <a
                href={`tel:${settings.supportPhone || '01093837752'}`}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-xs font-black text-white shadow-sm transition hover:bg-red-700 active:scale-95"
              >
                <PhoneCall className="h-4 w-4" />
                <span>اتصال مباشر الآن</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  const phone = settings.supportPhone || '01093837752';
                  if (navigator?.clipboard?.writeText) {
                    void navigator.clipboard.writeText(phone);
                  }
                  setRechargeCopied(true);
                  window.setTimeout(() => setRechargeCopied(false), 2200);
                }}
                className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                {rechargeCopied ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                <span>{rechargeCopied ? 'تم نسخ الرقم بنجاح' : 'نسخ رقم الهاتف'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowRechargeModal(false)}
                className="min-h-[40px] w-full rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
