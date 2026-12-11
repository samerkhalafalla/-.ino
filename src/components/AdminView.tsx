import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Crown,
  Database,
  Info,
  Lock,
  Map as MapIcon,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useApiConfig } from '@/src/context/ApiConfigContext';
import { useAppStore } from '@/src/context/AppStoreContext';
import { REMOTE_CONFIG_URL, type ApiUrlSource } from '@/src/lib/apiConfig';
import { CATEGORY_LABELS, MAP_CENTER, VEHICLE_LABELS } from '@/src/lib/constants';
import { clearTileCache, getTileCacheCount } from '@/src/lib/tileCache';
import type {
  Coordinates,
  Landmark,
  LandmarkCategory,
  NightSurchargeMode,
  PricingSettings,
  VehicleType,
  ZoneId,
} from '@/src/types/app';

interface AdminViewProps {
  pickedLandmarkCoords: Coordinates | null;
  isPickingLandmarkOnMap: boolean;
  onTogglePickLandmarkOnMap: () => void;
  onClearPickedLandmarkCoords: () => void;
  requestedTab?: { tab: AdminTab; nonce: number } | null;
  canUseMap?: boolean;
}

export type AdminTab = 'drivers' | 'landmarks' | 'orders' | 'pricing' | 'admins' | 'system';

const SOURCE_LABELS: Record<ApiUrlSource, string> = {
  remote: 'GitHub تلقائي (كل 15 ثانية)',
  localStorage: 'محفوظ محلياً (localStorage)',
  manual: 'تعديل يدوي على هذا الجهاز',
  none: 'بانتظار الجلب من GitHub',
};

export const AdminView: React.FC<AdminViewProps> = ({
  pickedLandmarkCoords,
  isPickingLandmarkOnMap,
  onTogglePickLandmarkOnMap,
  onClearPickedLandmarkCoords,
  requestedTab,
  canUseMap = true,
}) => {
  const {
    authSession,
    adminAccounts,
    riderAccounts,
    landmarks,
    settings,
    drivers,
    orders,
    supabaseConfig,
    isSyncingData,
    refreshAllFromBackend,
    addLandmark,
    updateLandmark,
    deleteLandmark,
    updateSettings,
    addDriver,
    toggleDriverActive,
    toggleDriverMapAccess,
    toggleAdminActive,
    toggleAdminMapAccess,
    toggleRiderActive,
    toggleRiderMapAccess,
    topUpDriverWallet,
    createSubAdmin,
    deleteSubAdmin,
    updateSupabaseConfig,
    resetDemoData,
  } = useAppStore();

  const {
    activeApiUrl,
    source,
    health,
    isCheckingHealth,
    isSyncingRemote,
    remoteSyncResult,
    syncRemoteConfig,
    saveCustomUrl,
    resetToGitHubUrl,
    runHealthCheck,
  } = useApiConfig();

  const [tab, setTab] = useState<AdminTab>('drivers');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [apiUrlInput, setApiUrlInput] = useState<string>(activeApiUrl);
  const [apiErrorNotice, setApiErrorNotice] = useState<string | null>(null);

  useEffect(() => {
    if (requestedTab) {
      setTab(requestedTab.tab);
    }
  }, [requestedTab]);

  useEffect(() => {
    setApiUrlInput(activeApiUrl);
  }, [activeApiUrl]);

  // Pricing Form State
  const [draftSettings, setDraftSettings] = useState<PricingSettings>(settings);
  useEffect(() => {
    setDraftSettings(settings);
  }, [settings]);

  // Landmark Form State
  const [editingLandmarkId, setEditingLandmarkId] = useState<string | null>(null);
  const [lmName, setLmName] = useState('');
  const [lmCategory, setLmCategory] = useState<LandmarkCategory>('hub');
  const [lmZone, setLmZone] = useState<ZoneId>('village_center');
  const [lmLat, setLmLat] = useState(String(MAP_CENTER.lat));
  const [lmLng, setLmLng] = useState(String(MAP_CENTER.lng));
  const [lmKeywords, setLmKeywords] = useState('');
  const [lmPartner, setLmPartner] = useState(false);

  useEffect(() => {
    if (pickedLandmarkCoords) {
      setLmLat(String(pickedLandmarkCoords.lat));
      setLmLng(String(pickedLandmarkCoords.lng));
    }
  }, [pickedLandmarkCoords]);

  // New Driver Form State
  const [drvName, setDrvName] = useState('');
  const [drvUsername, setDrvUsername] = useState('');
  const [drvPassword, setDrvPassword] = useState('');
  const [drvPhone, setDrvPhone] = useState('');
  const [drvVehicle, setDrvVehicle] = useState<VehicleType>('tuktuk');
  const [drvPlate, setDrvPlate] = useState('');
  const [drvInitialWallet, setDrvInitialWallet] = useState('50');
  const [topUpAmounts, setTopUpAmounts] = useState<Record<string, string>>({});

  // Sub-Admin Form State (Owner-only)
  const [subAdminUsername, setSubAdminUsername] = useState('');
  const [subAdminPassword, setSubAdminPassword] = useState('');
  const [subAdminNationalId, setSubAdminNationalId] = useState('');
  const [adminManageError, setAdminManageError] = useState<string | null>(null);

  // Supabase Form State
  const [sbUrl, setSbUrl] = useState(supabaseConfig.url);
  const [sbKey, setSbKey] = useState(supabaseConfig.anonKey);
  const [sbEnabled, setSbEnabled] = useState(supabaseConfig.enabled);
  const [tileCount, setTileCount] = useState(0);

  useEffect(() => {
    if (tab === 'system') {
      void getTileCacheCount().then(setTileCount);
    }
  }, [tab]);

  const showToast = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice(null), 3000);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(draftSettings);
    showToast('تم حفظ تسعيرة المركبات وقواعد التشغيل بنجاح.');
  };

  const handleEditLandmark = (lm: Landmark) => {
    setEditingLandmarkId(lm.id);
    setLmName(lm.name);
    setLmCategory(lm.category);
    setLmZone(lm.zone_id);
    setLmLat(String(lm.lat));
    setLmLng(String(lm.lng));
    setLmKeywords(lm.keywords.join('، '));
    setLmPartner(lm.is_partner);
  };

  const handleSaveLandmark = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = parseFloat(lmLat);
    const lng = parseFloat(lmLng);
    if (!lmName.trim() || Number.isNaN(lat) || Number.isNaN(lng)) return;

    const keywords = lmKeywords
      .split(/[،,]/)
      .map((k) => k.trim())
      .filter(Boolean);

    if (editingLandmarkId) {
      updateLandmark({
        id: editingLandmarkId,
        name: lmName.trim(),
        category: lmCategory,
        zone_id: lmZone,
        lat,
        lng,
        is_partner: lmPartner,
        keywords,
      });
      showToast('تم تحديث بيانات المعلم بنجاح.');
    } else {
      addLandmark({
        name: lmName.trim(),
        category: lmCategory,
        zone_id: lmZone,
        lat,
        lng,
        is_partner: lmPartner,
        keywords,
      });
      showToast('تمت إضافة المعلم الجديد إلى خريطة القرية.');
    }

    setEditingLandmarkId(null);
    setLmName('');
    setLmKeywords('');
    setLmPartner(false);
    onClearPickedLandmarkCoords();
  };

  const handleAddDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!drvName.trim() || !drvPhone.trim()) return;
    await addDriver({
      name: drvName.trim(),
      username: drvUsername.trim().toLowerCase() || drvPhone.trim(),
      password: drvPassword.trim() || undefined,
      phone: drvPhone.trim(),
      vehicleType: drvVehicle,
      plateNumber: drvPlate.trim() || 'بدون لوحة',
      isActive: true,
      isAvailable: true,
      mapAllowed: Boolean(authSession?.isOwner),
      walletBalance: Number(drvInitialWallet) || 0,
    });
    setDrvName('');
    setDrvUsername('');
    setDrvPassword('');
    setDrvPhone('');
    setDrvPlate('');
    showToast('تم إضافة السائق وتفعيله بنجاح.');
  };

  const handleTopUp = (driverId: string) => {
    const raw = topUpAmounts[driverId] || '50';
    const amt = Number(raw);
    if (!amt || amt <= 0) return;
    topUpDriverWallet(driverId, amt);
    setTopUpAmounts((prev) => ({ ...prev, [driverId]: '' }));
    showToast(`تم شحن محفظة السائق بمبلغ ${amt} جنيه.`);
  };

  return (
    <div className="space-y-4">
      {/* Admin Sub-Navigation */}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 sm:grid-cols-6">
        {(
          [
            { id: 'drivers', label: 'السائقون' },
            { id: 'landmarks', label: 'المعالم' },
            { id: 'orders', label: 'الطلبات' },
            { id: 'pricing', label: 'التسعير' },
            { id: 'admins', label: 'الإدارة' },
            { id: 'system', label: 'السيرفر' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`min-h-[40px] rounded-lg px-1.5 py-1.5 text-xs font-bold transition whitespace-nowrap ${
              tab === item.id
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {savedNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
          {savedNotice}
        </div>
      )}

      {/* TAB: All Orders (GET /orders) & Negotiation Comparison */}
      {tab === 'orders' && (
        <div className="space-y-4">
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  متابعة جميع الطلبات والتفاوض (GET /orders)
                </h3>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  الإجمالي: {orders.length} طلب
                </span>
              </div>
              <button
                type="button"
                onClick={() => void refreshAllFromBackend()}
                className="flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncingData ? 'animate-spin' : ''}`} />
                <span>تحديث</span>
              </button>
            </div>

            {orders.length === 0 ? (
              <div className="rounded-xl bg-slate-50 p-5 text-center text-xs text-slate-500">
                لا توجد طلبات مسجلة حتى الآن.
              </div>
            ) : (
              <div className="max-h-[460px] divide-y divide-slate-100 overflow-y-auto">
                {orders.map((order) => {
                  const diffFromSuggested = Number(
                    (order.finalPrice - order.suggestedPrice).toFixed(1)
                  );
                  return (
                    <div key={order.id} className="py-3 first:pt-0 last:pb-0 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 tabular-nums">
                          #{order.id} · {order.serviceType === 'ride' ? 'مشوار' : 'توصيل'} ({VEHICLE_LABELS[order.vehicleType]})
                        </span>
                        <span className="font-bold text-slate-800">
                          {order.status === 'pending' && 'قيد التفاوض'}
                          {order.status === 'accepted' && 'تم الاتفاق'}
                          {order.status === 'in_progress' && 'جاري التنفيذ'}
                          {order.status === 'completed' && 'مكتمل'}
                          {order.status === 'cancelled' && 'ملغي'}
                        </span>
                      </div>

                      <div className="text-slate-600">
                        من: {order.pickup.label} ← إلى: {order.dropoff.label}
                      </div>

                      {/* Price Comparison Grid */}
                      <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-center tabular-nums">
                        <div>
                          <div className="text-[10px] text-slate-500">السعر الاسترشادي</div>
                          <div className="mt-0.5 font-bold text-slate-800">
                            {order.suggestedPrice} ج.م
                          </div>
                        </div>
                        <div className="border-x border-slate-200">
                          <div className="text-[10px] text-slate-500">عرض الراكب</div>
                          <div className="mt-0.5 font-bold text-slate-800">
                            {order.riderOfferPrice} ج.م
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">النهائي المتفق عليه</div>
                          <div className="mt-0.5 font-extrabold text-emerald-800">
                            {order.finalPrice} ج.م
                            {diffFromSuggested !== 0 && (
                              <span
                                className={`mr-1 text-[10px] ${
                                  diffFromSuggested > 0 ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                ({diffFromSuggested > 0 ? `+${diffFromSuggested}` : diffFromSuggested})
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 tabular-nums">
                        <span>
                          الراكب: <strong>{order.customerName}</strong> · السائق المنفذ:{' '}
                          <strong>{order.driverName || 'بانتظار اختيار عرض'}</strong>
                        </span>
                        <span>العمولة: {order.commissionAmount} ج.م</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Driver Wallets Status Overview */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <h4 className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <Wallet className="h-4 w-4 text-emerald-700" />
                <span>حالة محافظ السائقين ({drivers.length})</span>
              </h4>
              <button
                type="button"
                onClick={() => setTab('drivers')}
                className="text-[11px] font-bold text-emerald-800 hover:underline"
              >
                إدارة وشحن المحافظ
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {drivers.map((drv) => {
                const low = drv.walletBalance < settings.minDriverWalletAlert;
                return (
                  <div
                    key={drv.id}
                    className="flex items-center justify-between gap-2 py-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{drv.name}</span>
                      <span className="mr-1.5 text-[11px] text-slate-500">
                        ({VEHICLE_LABELS[drv.vehicleType]} · {drv.isActive ? 'مفعل' : 'موقوف'})
                      </span>
                    </div>
                    <span
                      className={`font-extrabold tabular-nums ${
                        low ? 'text-red-700' : 'text-emerald-800'
                      }`}
                    >
                      {drv.walletBalance} ج.م
                      {low && ' (منخفض)'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: Pricing & Rules */}
      {tab === 'pricing' && (
        <form
          onSubmit={handleSaveSettings}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4"
        >
          <h3 className="text-sm font-bold text-slate-900">تسعيرة المركبات (بالجنيه المصري)</h3>

          <div className="space-y-3">
            {(['motorcycle', 'tuktuk', 'car'] as VehicleType[]).map((vId) => {
              const v = draftSettings.vehicles[vId];
              return (
                <div
                  key={vId}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="mb-2 text-xs font-bold text-slate-900">
                    {VEHICLE_LABELS[vId]}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-600">
                        داخلي ثابت
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={v.internalFlatRate}
                        onChange={(e) =>
                          setDraftSettings((prev) => ({
                            ...prev,
                            vehicles: {
                              ...prev.vehicles,
                              [vId]: { ...v, internalFlatRate: Number(e.target.value) },
                            },
                          }))
                        }
                        className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-600">
                        خارجي / كم
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={v.outsidePerKm}
                        onChange={(e) =>
                          setDraftSettings((prev) => ({
                            ...prev,
                            vehicles: {
                              ...prev.vehicles,
                              [vId]: { ...v, outsidePerKm: Number(e.target.value) },
                            },
                          }))
                        }
                        className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-600">
                        الحد الأدنى
                      </label>
                      <input
                        type="number"
                        step="1"
                        value={v.minFare}
                        onChange={(e) =>
                          setDraftSettings((prev) => ({
                            ...prev,
                            vehicles: {
                              ...prev.vehicles,
                              [vId]: { ...v, minFare: Number(e.target.value) },
                            },
                          }))
                        }
                        className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-slate-100 pt-3">
            <h4 className="mb-2 text-xs font-bold text-slate-900">
              قواعد التوصيل، العمولة، وفترة الليل
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">
                  توصيل داخلي (ج.م)
                </label>
                <input
                  type="number"
                  value={draftSettings.deliveryInternalFee}
                  onChange={(e) =>
                    setDraftSettings((p) => ({
                      ...p,
                      deliveryInternalFee: Number(e.target.value),
                    }))
                  }
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 px-2.5 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">
                  محطة إضافية (ج.م)
                </label>
                <input
                  type="number"
                  value={draftSettings.deliveryExtraStopFee}
                  onChange={(e) =>
                    setDraftSettings((p) => ({
                      ...p,
                      deliveryExtraStopFee: Number(e.target.value),
                    }))
                  }
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 px-2.5 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">
                  حد الطلب النقدي (ج.م)
                </label>
                <input
                  type="number"
                  value={draftSettings.maxCashOrderLimit}
                  onChange={(e) =>
                    setDraftSettings((p) => ({
                      ...p,
                      maxCashOrderLimit: Number(e.target.value),
                    }))
                  }
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 px-2.5 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">
                  عمولة التطبيق (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={draftSettings.commissionPercent}
                  onChange={(e) =>
                    setDraftSettings((p) => ({
                      ...p,
                      commissionPercent: Number(e.target.value),
                    }))
                  }
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 px-2.5 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">
                  إضافة الليل (ج.م)
                </label>
                <input
                  type="number"
                  value={draftSettings.nightSurchargeAmount}
                  onChange={(e) =>
                    setDraftSettings((p) => ({
                      ...p,
                      nightSurchargeAmount: Number(e.target.value),
                    }))
                  }
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 px-2.5 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">
                  تفعيل فترة الليل
                </label>
                <select
                  value={draftSettings.nightSurchargeMode}
                  onChange={(e) =>
                    setDraftSettings((p) => ({
                      ...p,
                      nightSurchargeMode: e.target.value as NightSurchargeMode,
                    }))
                  }
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold"
                >
                  <option value="auto">تلقائي (23:00 - 05:00)</option>
                  <option value="always_on">مفعلة دائماً</option>
                  <option value="off">معطلة</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">
                  تنبيه انخفاض المحفظة (ج.م)
                </label>
                <input
                  type="number"
                  value={draftSettings.minDriverWalletAlert}
                  onChange={(e) =>
                    setDraftSettings((p) => ({
                      ...p,
                      minDriverWalletAlert: Number(e.target.value),
                    }))
                  }
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 px-2.5 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">
                  نطاق القرية الداخلي (كم)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={draftSettings.villageRadiusKm}
                  onChange={(e) =>
                    setDraftSettings((p) => ({
                      ...p,
                      villageRadiusKm: Number(e.target.value),
                    }))
                  }
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 px-2.5 text-xs font-bold tabular-nums"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-800"
          >
            <Save className="h-4 w-4" />
            <span>حفظ إعدادات التسعير</span>
          </button>
        </form>
      )}

      {/* TAB 2: Village Landmarks */}
      {tab === 'landmarks' && (
        <div className="space-y-4">
          <form
            onSubmit={handleSaveLandmark}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingLandmarkId ? 'تعديل معلم' : 'إضافة معلم جديد بالقرية'}
              </h3>
              {canUseMap && (
                <button
                  type="button"
                  onClick={onTogglePickLandmarkOnMap}
                  className={`flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    isPickingLandmarkOnMap
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  <span>{isPickingLandmarkOnMap ? 'اضغط الخريطة الآن' : 'التقاط من الخريطة'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                required
                value={lmName}
                onChange={(e) => setLmName(e.target.value)}
                placeholder="اسم المعلم (مثال: مسجد النور)"
                className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-xs font-semibold"
              />
              <select
                value={lmCategory}
                onChange={(e) => setLmCategory(e.target.value as LandmarkCategory)}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
              >
                {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                value={lmZone}
                onChange={(e) => setLmZone(e.target.value as ZoneId)}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
              >
                <option value="village_center">داخل القرية (تسعيرة ثابتة)</option>
                <option value="neighboring_village">خارج القرية / قرية مجاورة</option>
              </select>
              <input
                type="text"
                value={lmKeywords}
                onChange={(e) => setLmKeywords(e.target.value)}
                placeholder="كلمات مفتاحية (مثال: المسجد، الجامع)"
                className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-xs"
              />
              <input
                type="number"
                step="0.00001"
                value={lmLat}
                onChange={(e) => setLmLat(e.target.value)}
                placeholder="خط العرض Lat"
                className="min-h-[40px] rounded-xl border border-slate-200 px-3 text-xs tabular-nums"
              />
              <input
                type="number"
                step="0.00001"
                value={lmLng}
                onChange={(e) => setLmLng(e.target.value)}
                placeholder="خط الطول Lng"
                className="min-h-[40px] rounded-xl border border-slate-200 px-3 text-xs tabular-nums"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={lmPartner}
                onChange={(e) => setLmPartner(e.target.checked)}
                className="h-4 w-4 rounded accent-emerald-700"
              />
              <span>متجر أو نقطة شريكة مميزة (is_partner)</span>
            </label>

            <div className="flex gap-2">
              <button
                type="submit"
                className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800"
              >
                <Plus className="h-4 w-4" />
                <span>{editingLandmarkId ? 'حفظ التعديلات' : 'إضافة المعلم'}</span>
              </button>
              {editingLandmarkId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingLandmarkId(null);
                    setLmName('');
                    setLmKeywords('');
                  }}
                  className="min-h-[46px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
                >
                  إلغاء
                </button>
              )}
            </div>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <h4 className="mb-2 text-xs font-bold text-slate-700">
              قائمة معالم القرية ({landmarks.length})
            </h4>
            <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
              {landmarks.map((lm) => (
                <div
                  key={lm.id}
                  className="flex items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-bold text-slate-900 truncate">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                      <span className="truncate">{lm.name}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {CATEGORY_LABELS[lm.category]} ·{' '}
                      {lm.zone_id === 'village_center' ? 'داخل القرية' : 'خارج القرية'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEditLandmark(lm)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                      title="تعديل"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {lm.id !== 'lm-center' && (
                      <button
                        type="button"
                        onClick={() => deleteLandmark(lm.id)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                        title="حذف"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Drivers & Wallets */}
      {tab === 'drivers' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddDriver}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
          >
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Users className="h-4 w-4 text-emerald-700" />
              <span>إضافة سائق جديد</span>
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={drvName}
                onChange={(e) => setDrvName(e.target.value)}
                placeholder="اسم السائق"
                className="min-h-[42px] rounded-xl border border-slate-200 px-3 text-xs font-semibold"
              />
              <input
                type="tel"
                required
                value={drvPhone}
                onChange={(e) => setDrvPhone(e.target.value)}
                placeholder="رقم الهاتف"
                className="min-h-[42px] rounded-xl border border-slate-200 px-3 text-xs tabular-nums"
              />
              <select
                value={drvVehicle}
                onChange={(e) => setDrvVehicle(e.target.value as VehicleType)}
                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
              >
                <option value="tuktuk">توك توك</option>
                <option value="motorcycle">موتوسيكل</option>
                <option value="car">سيارة ملاكي</option>
              </select>
              <input
                type="text"
                value={drvPlate}
                onChange={(e) => setDrvPlate(e.target.value)}
                placeholder="رقم اللوحة"
                className="min-h-[42px] rounded-xl border border-slate-200 px-3 text-xs"
              />
              <input
                type="text"
                dir="ltr"
                value={drvUsername}
                onChange={(e) => setDrvUsername(e.target.value)}
                placeholder="اسم المستخدم للسائق"
                className="min-h-[42px] rounded-xl border border-slate-200 px-3 text-xs font-mono text-left"
              />
              <input
                type="password"
                value={drvPassword}
                onChange={(e) => setDrvPassword(e.target.value)}
                placeholder="كلمة مرور الحساب"
                className="min-h-[42px] rounded-xl border border-slate-200 px-3 text-xs"
              />
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] text-slate-600">
                  رصيد افتتاحي في المحفظة (ج.م)
                </label>
                <input
                  type="number"
                  value={drvInitialWallet}
                  onChange={(e) => setDrvInitialWallet(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 px-3 text-xs font-bold tabular-nums"
                />
              </div>
            </div>
            <button
              type="submit"
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              <span>إضافة وتفعيل السائق</span>
            </button>
          </form>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <h4 className="text-xs font-bold text-slate-900">
              إدارة السائقين وشحن المحافظ ({drivers.length})
            </h4>
            {drivers.map((drv) => {
              const low = drv.walletBalance < settings.minDriverWalletAlert;
              return (
                <div
                  key={drv.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-slate-900">{drv.name}</div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {VEHICLE_LABELS[drv.vehicleType]} · {drv.phone} · {drv.plateNumber}
                        {drv.username ? ` · @${drv.username}` : ''}
                      </div>
                      {(!drv.isActive || drv.mapAllowed !== true) && (
                        <div className="mt-0.5 text-[11px] font-semibold text-amber-700">
                          بانتظار التفعيل الكامل وسماح المالك بالخرائط
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {authSession?.isOwner && (
                        <button
                          type="button"
                          onClick={() => toggleDriverMapAccess(drv.id)}
                          className={`flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold ${
                            drv.mapAllowed === true
                              ? 'bg-blue-100 text-blue-900'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          <MapIcon className="h-3 w-3" />
                          <span>{drv.mapAllowed === true ? 'الخرائط: مسموح' : 'الخرائط: محظور'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleDriverActive(drv.id)}
                        className={`min-h-[34px] rounded-lg px-2.5 text-[11px] font-bold ${
                          drv.isActive
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {drv.isActive ? 'نشط (إيقاف)' : 'موقوف (تفعيل)'}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold tabular-nums">
                      <Wallet className="h-4 w-4 text-emerald-700" />
                      <span className={low ? 'text-red-700' : 'text-slate-900'}>
                        {drv.walletBalance} ج.م
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={5}
                        placeholder="50"
                        value={topUpAmounts[drv.id] ?? ''}
                        onChange={(e) =>
                          setTopUpAmounts((p) => ({ ...p, [drv.id]: e.target.value }))
                        }
                        className="h-9 w-20 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => handleTopUp(drv.id)}
                        className="h-9 rounded-lg bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        شحن يدوي
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB: Owner & Sub-Admins RBAC Management */}
      {tab === 'admins' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {authSession?.isOwner ? (
                  <Crown className="h-4 w-4 text-amber-600" />
                ) : (
                  <Lock className="h-4 w-4 text-slate-600" />
                )}
                <h3 className="text-sm font-bold text-slate-900">فريق الإدارة والصلاحيات</h3>
              </div>
              <span className="text-xs font-bold text-emerald-800">
                {authSession?.isOwner ? 'صلاحيتك: المالك الرئيسي' : 'صلاحيتك: مشرف إدارة'}
              </span>
            </div>

            {!authSession?.isOwner && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                فقط المالك الأول يمكنه إضافة حسابات إدارة جديدة أو حذف المشرفين، ولا يمكن لأي حساب آخر تعديل أو حذف حساب المالك.
              </div>
            )}

            {authSession?.isOwner && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setAdminManageError(null);
                  const res = await createSubAdmin({
                    username: subAdminUsername,
                    password: subAdminPassword,
                    nationalId: subAdminNationalId,
                  });
                  if (!res.ok) {
                    setAdminManageError(res.error || 'تعذر إضافة المشرف.');
                    return;
                  }
                  setSubAdminUsername('');
                  setSubAdminPassword('');
                  setSubAdminNationalId('');
                  showToast('تمت إضافة حساب الإدارة الجديد بنجاح.');
                }}
                className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <UserPlus className="h-4 w-4 text-emerald-700" />
                  <span>إضافة حساب إدارة جديد (صلاحية المالك فقط)</span>
                </div>

                {adminManageError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                    {adminManageError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={subAdminUsername}
                    onChange={(e) => setSubAdminUsername(e.target.value)}
                    placeholder="اسم المستخدم"
                    className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-mono text-left"
                  />
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={subAdminPassword}
                    onChange={(e) => setSubAdminPassword(e.target.value)}
                    placeholder="كلمة المرور"
                    className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
                  />
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    maxLength={14}
                    value={subAdminNationalId}
                    onChange={(e) => setSubAdminNationalId(e.target.value)}
                    placeholder="رقم البطاقة (14 رقم)"
                    className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold tabular-nums"
                  />
                </div>

                <button
                  type="submit"
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>إضافة مشرف إدارة</span>
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-100">
              {adminAccounts.map((adm) => {
                const maskedId =
                  adm.nationalId.length >= 4
                    ? `••••••••••${adm.nationalId.slice(-4)}`
                    : 'مسجل';
                const admActive = adm.isActive !== false;
                const admMapAllowed = adm.mapAllowed === true;
                return (
                  <div
                    key={adm.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-1.5 font-bold text-slate-900">
                        {adm.isOwner && <Crown className="h-3.5 w-3.5 text-amber-600" />}
                        <span dir="ltr">{adm.username}</span>
                        <span className="text-[11px] font-semibold text-slate-500">
                          · {adm.isOwner ? 'المالك الرئيسي (محمي)' : 'مشرف إدارة'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        البطاقة: {maskedId}
                        {!adm.isOwner && (
                          <>
                            {' · '}
                            {admActive ? 'الحساب نشط' : 'الحساب موقوف'}
                            {' · '}
                            {admMapAllowed ? 'الخرائط مسموحة' : 'الخرائط محظورة'}
                          </>
                        )}
                      </div>
                    </div>

                    {adm.isOwner ? (
                      <span className="text-[11px] font-bold text-amber-700">
                        لا يمكن حذفه
                      </span>
                    ) : authSession?.isOwner ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleAdminMapAccess(adm.id)}
                          className={`flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold ${
                            admMapAllowed
                              ? 'bg-blue-100 text-blue-900'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          <MapIcon className="h-3 w-3" />
                          <span>{admMapAllowed ? 'الخرائط: مسموح' : 'الخرائط: محظور'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleAdminActive(adm.id)}
                          className={`min-h-[36px] rounded-lg px-2.5 text-[11px] font-bold ${
                            admActive
                              ? 'bg-emerald-100 text-emerald-900'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {admActive ? 'نشط' : 'موقوف'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await deleteSubAdmin(adm.id);
                            if (res.ok) {
                              showToast('تم حذف حساب المشرف.');
                            } else if (res.error) {
                              setAdminManageError(res.error);
                            }
                          }}
                          className="flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 px-2.5 text-xs font-bold text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>حذف</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {authSession?.isOwner && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <UserCheck className="h-4 w-4 text-emerald-700" />
                  <span>صلاحيات الخرائط وحالة حسابات الركاب ({riderAccounts.length})</span>
                </h3>
              </div>

              {riderAccounts.length === 0 ? (
                <div className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
                  لم يسجل أي راكب دخوله برقم الموبايل بعد. سيظهر كل راكب هنا للتحكم في تفعيله وسماح الخرائط.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {riderAccounts.map((rider) => (
                    <div
                      key={rider.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{rider.name}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {rider.phone}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleRiderMapAccess(rider.id)}
                          className={`flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold ${
                            rider.mapAllowed
                              ? 'bg-blue-100 text-blue-900'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          <MapIcon className="h-3 w-3" />
                          <span>{rider.mapAllowed ? 'الخرائط: مسموح' : 'الخرائط: محظور'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleRiderActive(rider.id)}
                          className={`min-h-[34px] rounded-lg px-2.5 text-[11px] font-bold ${
                            rider.isActive
                              ? 'bg-emerald-100 text-emerald-900'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {rider.isActive ? 'نشط (إيقاف)' : 'موقوف (تفعيل)'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: API Settings, Local Storage, Tile Cache & Optional Supabase */}
      {tab === 'system' && (
        <div className="space-y-4">
          {/* Backend API URL Settings */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Server className="h-4 w-4 text-emerald-700" />
                <span>إعدادات الاتصال بالسيرفر (API)</span>
              </h3>
              <span className="text-[11px] font-semibold text-slate-600">
                المصدر: {SOURCE_LABELS[source]}
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold text-slate-500">
                الرابط النشط حالياً
              </div>
              <div
                dir="ltr"
                className="mt-1 break-all font-mono text-xs font-bold text-slate-900 text-left select-all"
              >
                {activeApiUrl || 'جاري الجلب من GitHub...'}
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200/80 pt-2 text-[11px] text-slate-500">
                <span>ملف GitHub Raw:</span>
                <code dir="ltr" className="max-w-[70%] truncate font-mono text-slate-700" title={REMOTE_CONFIG_URL}>
                  {REMOTE_CONFIG_URL}
                </code>
              </div>
            </div>

            {/* Clear Note: Global Remote Config vs Local Device Manual Override */}
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs leading-relaxed text-emerald-950">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>
                يراقب التطبيق ملف village-api.json على GitHub تلقائياً عند الفتح وعند العودة للنافذة وكل 15 ثانية؛ وبمجرد وضع رابط جديد فيه يتم اعتماده في جميع الطلبات فوراً دون تدخل يدوي.
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={isSyncingRemote || isCheckingHealth}
                onClick={async () => {
                  setApiErrorNotice(null);
                  const res = await syncRemoteConfig();
                  if (res.ok) {
                    showToast(res.message);
                  } else {
                    setApiErrorNotice(res.message);
                  }
                }}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${isSyncingRemote ? 'animate-spin' : ''}`} />
                <span>
                  {isSyncingRemote ? 'جاري الفحص والتحديث...' : 'فحص وتحديث من GitHub الآن'}
                </span>
              </button>

              <button
                type="button"
                disabled={isCheckingHealth || !activeApiUrl}
                onClick={() => {
                  void runHealthCheck(activeApiUrl);
                }}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white transition hover:bg-slate-800 disabled:opacity-60"
              >
                <Activity className="h-4 w-4" />
                <span>
                  {isCheckingHealth ? 'جاري فحص الاتصال...' : 'فحص الاتصال (/health)'}
                </span>
              </button>
            </div>

            {remoteSyncResult && (
              <div
                className={`rounded-xl border px-3 py-2 text-[11px] font-semibold ${
                  remoteSyncResult.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                آخر مزامنة مع GitHub:{' '}
                <span className="tabular-nums">
                  {new Date(remoteSyncResult.syncedAt).toLocaleTimeString('ar-EG', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>{' '}
                — {remoteSyncResult.message}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setApiErrorNotice(null);
                const res = await saveCustomUrl(apiUrlInput);
                if (res.ok) {
                  showToast(res.message);
                } else {
                  setApiErrorNotice(res.message);
                }
              }}
              className="space-y-2.5 border-t border-slate-100 pt-3"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  تعديل مؤقت على هذا الجهاز فقط (اختياري)
                </label>
                <input
                  type="url"
                  dir="ltr"
                  value={apiUrlInput}
                  onChange={(e) => setApiUrlInput(e.target.value)}
                  placeholder="https://example.trycloudflare.com"
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-xs font-mono text-left text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
              </div>

              {apiErrorNotice && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                  {apiErrorNotice}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 transition hover:bg-slate-50"
                >
                  <Save className="h-4 w-4" />
                  <span>حفظ على هذا الجهاز فقط</span>
                </button>

                {source === 'manual' && (
                  <button
                    type="button"
                    onClick={async () => {
                      setApiErrorNotice(null);
                      await resetToGitHubUrl();
                      showToast('تمت استعادة الرابط تلقائياً من GitHub.');
                    }}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-800 transition hover:bg-slate-50"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>العودة لرابط GitHub</span>
                  </button>
                )}
              </div>
            </form>

            {health && (
              <div
                className={`rounded-xl border p-3 text-xs ${
                  health.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span className="flex items-center gap-1.5">
                    {health.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                    )}
                    <span>{health.ok ? 'متصل بالسيرفر' : 'غير متصل بالسيرفر'}</span>
                  </span>
                  <span className="text-[11px] font-normal tabular-nums">
                    {new Date(health.checkedAt).toLocaleTimeString('ar-EG', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </div>
                <div className="mt-1 text-xs">{health.message}</div>
                {health.ok && health.coordinates && (
                  <div className="mt-1.5 font-semibold tabular-nums">
                    الإحداثيات الواردة:{' '}
                    {health.coordinates.lat !== undefined && health.coordinates.lng !== undefined
                      ? `${health.coordinates.lat}, ${health.coordinates.lng}`
                      : ''}
                    {health.coordinates.label ? ` · ${health.coordinates.label}` : ''}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Database className="h-4 w-4 text-emerald-700" />
              <span>التخزين المحلي وذاكرة الخرائط</span>
            </h3>
            <p className="text-xs leading-relaxed text-slate-600">
              يعمل التطبيق حالياً بوضع التخزين المحلي السريع (LocalStorage + IndexedDB) لتقليل استهلاك الباقة والعمل داخل القرية بدون إنترنت.
            </p>
            <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3 text-xs">
              <span className="font-semibold text-slate-700">بلاطات الخريطة المحفوظة محلياً</span>
              <span className="font-bold text-emerald-800 tabular-nums">{tileCount} بلاطة</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  await clearTileCache();
                  setTileCount(0);
                  showToast('تم تفريغ ذاكرة بلاطات الخريطة.');
                }}
                className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>مسح كاش الخريطة</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  showToast('تمت استعادة البيانات الافتراضية بنجاح.');
                }}
                className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-200 px-3 text-xs font-semibold text-red-700 hover:bg-red-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>استعادة الافتراضي</span>
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateSupabaseConfig({ url: sbUrl.trim(), anonKey: sbKey.trim(), enabled: sbEnabled });
              showToast('تم حفظ إعدادات الربط المستقبلية مع Supabase.');
            }}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
          >
            <h4 className="text-xs font-bold text-slate-900">
              ربط قاعدة بيانات Supabase (اختياري لاحقاً)
            </h4>
            <input
              type="url"
              value={sbUrl}
              onChange={(e) => setSbUrl(e.target.value)}
              placeholder="Supabase Project URL (https://xxx.supabase.co)"
              className="min-h-[42px] w-full rounded-xl border border-slate-200 px-3 text-xs ltr text-left"
              dir="ltr"
            />
            <input
              type="text"
              value={sbKey}
              onChange={(e) => setSbKey(e.target.value)}
              placeholder="Supabase Anon Public Key"
              className="min-h-[42px] w-full rounded-xl border border-slate-200 px-3 text-xs ltr text-left"
              dir="ltr"
            />
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={sbEnabled}
                onChange={(e) => setSbEnabled(e.target.checked)}
                className="h-4 w-4 rounded accent-emerald-700"
              />
              <span>تفعيل المزامنة السحابية عند توفر اتصال</span>
            </label>
            <button
              type="submit"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Save className="h-4 w-4" />
              <span>حفظ إعدادات الربط</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
