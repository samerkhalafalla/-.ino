import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  Car,
  CheckCircle2,
  Crown,
  Eye,
  FileCheck,
  IdCard,
  Lock,
  LogOut,
  Map as MapIcon,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  Settings2,
  ShieldCheck,
  Sliders,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApiConfig } from '@/src/context/ApiConfigContext';
import { useAppStore } from '@/src/context/AppStoreContext';
import { normalizeDigits } from '@/src/lib/authCrypto';
import { CATEGORY_LABELS, MAP_CENTER, VEHICLE_LABELS } from '@/src/lib/constants';
import type {
  Driver,
  DriverVerificationStatus,
  LandmarkCategory,
  NightSurchargeMode,
  OrderStatus,
  PricingSettings,
  VehicleType,
  ZoneId,
} from '@/src/types/app';

interface AdminDashboardProps {
  onBackToApp: () => void;
}

type DashboardSection = 'drivers' | 'passengers' | 'rides' | 'settings';
type DriverFilter = 'all' | 'pending' | 'approved' | 'blocked';
type RideFilter = 'all' | 'pending' | 'active' | 'completed' | 'cancelled';

const STATUS_BADGE_MAP: Record<OrderStatus, { label: string; cls: string }> = {
  pending: { label: 'قيد التفاوض', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  accepted: { label: 'تم القبول', cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  arrived: { label: 'وصل للموقع', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  in_progress: { label: 'بدأت الرحلة', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  completed: { label: 'مكتملة', cls: 'bg-slate-100 text-slate-800 border-slate-200' },
  cancelled: { label: 'ملغية', cls: 'bg-red-50 text-red-700 border-red-200' },
};

function getDriverStatusInfo(drv: Driver): {
  status: DriverVerificationStatus;
  label: string;
  cls: string;
} {
  const st: DriverVerificationStatus =
    drv.verificationStatus ?? (drv.isActive ? 'approved' : 'pending');
  if (st === 'approved' && drv.isActive) {
    return { status: 'approved', label: 'مفعّل', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
  }
  if (st === 'banned') {
    return { status: 'banned', label: 'محظور', cls: 'bg-red-50 text-red-800 border-red-200' };
  }
  if (st === 'suspended' || (st === 'approved' && !drv.isActive)) {
    return { status: 'suspended', label: 'موقوف', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  }
  return { status: 'pending', label: 'قيد المراجعة (Pending)', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ onBackToApp }) => {
  const {
    adminSession,
    adminAccounts,
    riderAccounts,
    drivers,
    orders,
    landmarks,
    settings,
    isSyncingData,
    setupOwnerAdmin,
    loginAdmin,
    logoutAdminSession,
    refreshAllFromBackend,
    setDriverVerificationStatus,
    toggleDriverMapAccess,
    topUpDriverWallet,
    addDriver,
    banRider,
    toggleRiderMapAccess,
    updateSettings,
    addLandmark,
    deleteLandmark,
    createSubAdmin,
    deleteSubAdmin,
    toggleAdminActive,
    ownerUpdateUserAccount,
    ownerDeleteUserAccount,
  } = useAppStore();

  const {
    activeApiUrl,
    configJsonUrl,
    health,
    isCheckingHealth,
    isSyncingRemote,
    remoteSyncResult,
    saveCustomUrl,
    updateConfigJsonUrl,
    syncRemoteConfig,
    resetToGitHubUrl,
    runHealthCheck,
  } = useApiConfig();

  // Admin Login / Setup Gate state
  const [admUsername, setAdmUsername] = useState('');
  const [admPassword, setAdmPassword] = useState('');
  const [admNationalId, setAdmNationalId] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);

  // Dashboard UI State
  const [section, setSection] = useState<DashboardSection>('drivers');
  const [toast, setToast] = useState<string | null>(null);
  const [driverFilter, setDriverFilter] = useState<DriverFilter>('all');
  const [driverQuery, setDriverQuery] = useState('');
  const [topUpAmounts, setTopUpAmounts] = useState<Record<string, string>>({});
  const [previewDoc, setPreviewDoc] = useState<{ name: string; src: string } | null>(null);
  const [showAddDriverForm, setShowAddDriverForm] = useState(false);

  // Quick Add Driver State
  const [newDrvName, setNewDrvName] = useState('');
  const [newDrvPhone, setNewDrvPhone] = useState('');
  const [newDrvNationalId, setNewDrvNationalId] = useState('');
  const [newDrvVehicle, setNewDrvVehicle] = useState<VehicleType>('tuktuk');
  const [newDrvPlate, setNewDrvPlate] = useState('');
  const [newDrvWallet, setNewDrvWallet] = useState('50');

  // Passenger Filter State
  const [passengerQuery, setPassengerQuery] = useState('');

  // Rides Filter State
  const [rideFilter, setRideFilter] = useState<RideFilter>('all');

  // Pricing & Settings Form State
  const [draftSettings, setDraftSettings] = useState<PricingSettings>(settings);
  const [apiInput, setApiInput] = useState(activeApiUrl);
  const [configUrlInput, setConfigUrlInput] = useState(configJsonUrl);
  const [serverSaveError, setServerSaveError] = useState<string | null>(null);

  // Sub-admin & Landmark quick additions inside Settings
  const [subUsername, setSubUsername] = useState('');
  const [subPassword, setSubPassword] = useState('');
  const [subNid, setSubNid] = useState('');
  const [subErr, setSubErr] = useState<string | null>(null);
  const [lmName, setLmName] = useState('');
  const [lmCat, setLmCat] = useState<LandmarkCategory>('hub');
  const [lmZone, setLmZone] = useState<ZoneId>('village_center');

  // Owner Edit & Delete Member State
  const [editingMember, setEditingMember] = useState<{
    id: string;
    type: 'driver' | 'passenger';
    name: string;
    phone: string;
    password?: string;
    vehicleType?: VehicleType;
    plateNumber?: string;
    verificationStatus?: DriverVerificationStatus;
    isBanned?: boolean;
  } | null>(null);

  const [deletingMember, setDeletingMember] = useState<{
    id: string;
    name: string;
    type: 'driver' | 'passenger';
  } | null>(null);

  useEffect(() => {
    setDraftSettings(settings);
  }, [settings]);

  useEffect(() => {
    setApiInput(activeApiUrl);
  }, [activeApiUrl]);

  useEffect(() => {
    setConfigUrlInput(configJsonUrl);
  }, [configJsonUrl]);

  const showToastMsg = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  };

  const pendingDriversCount = useMemo(
    () =>
      drivers.filter(
        (d) => (d.verificationStatus ?? (d.isActive ? 'approved' : 'pending')) === 'pending'
      ).length,
    [drivers]
  );

  const dailyTripsChart = useMemo(() => {
    const days: Array<{ label: string; count: number; revenue: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const dayEnd = dayStart + 24 * 60 * 60 * 1000;
      const dayLabel = d.toLocaleDateString('ar-EG', { weekday: 'short' });
      const dayOrders = orders.filter((o) => o.createdAt >= dayStart && o.createdAt < dayEnd);
      const count = dayOrders.length;
      const revenue = dayOrders.reduce((sum, o) => sum + (o.finalPrice || o.riderOfferPrice || 0), 0);
      days.push({ label: dayLabel, count, revenue });
    }
    return days;
  }, [orders]);

  const monthlyRevenuesChart = useMemo(() => {
    const months: Array<{ label: string; revenue: number; trips: number }> = [];
    for (let i = 3; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const mLabel = d.toLocaleDateString('ar-EG', { month: 'short' });
      const mYear = d.getFullYear();
      const mIndex = d.getMonth();
      const monthOrders = orders.filter((o) => {
        const od = new Date(o.createdAt);
        return od.getFullYear() === mYear && od.getMonth() === mIndex;
      });
      const revenue = monthOrders.reduce((sum, o) => sum + (o.finalPrice || o.riderOfferPrice || 0), 0);
      months.push({ label: mLabel, revenue, trips: monthOrders.length });
    }
    return months;
  }, [orders]);

  const isOwner = useMemo(() => {
    return Boolean(
      adminSession?.isOwner ||
      adminAccounts.find(
        (a) =>
          a.id === adminSession?.adminId ||
          a.username.toLowerCase() === adminSession?.adminUsername?.toLowerCase()
      )?.isOwner ||
      adminAccounts.length <= 1
    );
  }, [adminSession, adminAccounts]);

  const filteredDrivers = useMemo(() => {
    const q = driverQuery.trim().toLowerCase();
    return drivers.filter((d) => {
      const st = d.verificationStatus ?? (d.isActive ? 'approved' : 'pending');
      if (driverFilter === 'pending' && st !== 'pending') return false;
      if (driverFilter === 'approved' && !(st === 'approved' && d.isActive)) return false;
      if (driverFilter === 'blocked' && st !== 'suspended' && st !== 'banned' && d.isActive) {
        return false;
      }
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.phone.includes(q) ||
        d.plateNumber.toLowerCase().includes(q) ||
        (d.nationalId && d.nationalId.includes(q))
      );
    });
  }, [drivers, driverFilter, driverQuery]);

  // Compute live passenger trip counts
  const passengerTripCounts = useMemo(() => {
    const counts = new Map<string, { total: number; completed: number }>();
    orders.forEach((o) => {
      const phoneKey = normalizeDigits(o.customerPhone || '');
      if (!phoneKey) return;
      const cur = counts.get(phoneKey) ?? { total: 0, completed: 0 };
      cur.total += 1;
      if (o.status === 'completed') cur.completed += 1;
      counts.set(phoneKey, cur);
    });
    return counts;
  }, [orders]);

  const filteredPassengers = useMemo(() => {
    const q = passengerQuery.trim().toLowerCase();
    return riderAccounts.filter((r) => {
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || r.phone.includes(q);
    });
  }, [riderAccounts, passengerQuery]);

  const filteredRides = useMemo(() => {
    const sorted = [...orders].sort((a, b) => b.createdAt - a.createdAt);
    if (rideFilter === 'pending') return sorted.filter((o) => o.status === 'pending');
    if (rideFilter === 'active') {
      return sorted.filter(
        (o) => o.status === 'accepted' || o.status === 'arrived' || o.status === 'in_progress'
      );
    }
    if (rideFilter === 'completed') return sorted.filter((o) => o.status === 'completed');
    if (rideFilter === 'cancelled') return sorted.filter((o) => o.status === 'cancelled');
    return sorted;
  }, [orders, rideFilter]);

  const activeRidesCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'pending' ||
          o.status === 'accepted' ||
          o.status === 'arrived' ||
          o.status === 'in_progress'
      ).length,
    [orders]
  );

  // Admin Protected Gate when not authenticated as Admin
  if (!adminSession) {
    const isOwnerFirstSetup = adminAccounts.length === 0;

    const handleAdminSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setAuthError(null);
      setIsSubmittingAuth(true);
      try {
        const res = isOwnerFirstSetup
          ? await setupOwnerAdmin({
              username: admUsername,
              password: admPassword,
              nationalId: admNationalId,
            })
          : await loginAdmin({
              username: admUsername,
              password: admPassword,
              nationalId: admNationalId,
            });
        if (!res.ok) {
          setAuthError(res.error || 'بيانات الدخول غير صحيحة.');
        } else {
          setAdmPassword('');
        }
      } finally {
        setIsSubmittingAuth(false);
      }
    };

    return (
      <div
        dir="rtl"
        className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10 text-slate-900"
      >
        <div className="w-full max-w-md space-y-5">
          <div className="text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm">
              {isOwnerFirstSetup ? <Crown className="h-7 w-7 text-amber-400" /> : <Lock className="h-7 w-7" />}
            </div>
            <h1 className="font-display text-2xl font-extrabold text-slate-900">
              لوحة إدارة مشواري
            </h1>
            <p className="mt-1 text-xs text-slate-600">
              {isOwnerFirstSetup
                ? 'إعداد حساب المالك الأول (Owner) لحماية لوحة التحكم وتفعيل الكباتن'
                : 'مسار /admin محمي بكلمة مرور إدارية ورقم البطاقة القومي'}
            </p>
          </div>

          <form
            onSubmit={handleAdminSubmit}
            className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            {authError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
                {authError}
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700">
                اسم مستخدم الإدارة
              </label>
              <input
                type="text"
                required
                dir="ltr"
                value={admUsername}
                onChange={(e) => setAdmUsername(e.target.value)}
                placeholder="admin"
                className="min-h-[46px] w-full rounded-xl border border-slate-200 px-3.5 text-sm font-mono text-left focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700">
                كلمة المرور الإدارية
              </label>
              <input
                type="password"
                required
                minLength={4}
                value={admPassword}
                onChange={(e) => setAdmPassword(e.target.value)}
                placeholder="••••••••"
                className="min-h-[46px] w-full rounded-xl border border-slate-200 px-3.5 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <IdCard className="h-3.5 w-3.5 text-slate-500" />
                <span>الرقم القومي (14 رقم)</span>
              </label>
              <input
                type="text"
                required
                inputMode="numeric"
                maxLength={14}
                value={admNationalId}
                onChange={(e) => setAdmNationalId(e.target.value)}
                placeholder="29901011234567"
                className="min-h-[46px] w-full rounded-xl border border-slate-200 px-3.5 text-sm font-bold tabular-nums focus:border-slate-900 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmittingAuth}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>
                {isSubmittingAuth
                  ? 'جاري التحقق...'
                  : isOwnerFirstSetup
                  ? 'إنشاء حساب المالك وفتح الإدارة'
                  : 'دخول لوحة الإدارة'}
              </span>
            </button>
          </form>

          <div className="text-center">
            <button
              type="button"
              onClick={onBackToApp}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              <span>العودة لتطبيق مشواري (الراكب / الكابتن)</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleQuickAddDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDrvName.trim() || !newDrvPhone.trim()) return;
    await addDriver({
      name: newDrvName.trim(),
      phone: newDrvPhone.trim(),
      nationalId: newDrvNationalId.trim() || undefined,
      vehicleType: newDrvVehicle,
      plateNumber: newDrvPlate.trim() || 'بدون لوحة',
      verificationStatus: 'approved',
      isActive: true,
      isAvailable: true,
      mapAllowed: true,
      walletBalance: Number(newDrvWallet) || 0,
    });
    setNewDrvName('');
    setNewDrvPhone('');
    setNewDrvNationalId('');
    setNewDrvPlate('');
    setShowAddDriverForm(false);
    showToastMsg('تمت إضافة الكابتن وتفعيل حسابه فوراً.');
  };

  const handleTopUp = (driverId: string) => {
    const amt = Number(topUpAmounts[driverId] || '50');
    if (!amt || amt <= 0) return;
    void topUpDriverWallet(driverId, amt);
    setTopUpAmounts((p) => ({ ...p, [driverId]: '' }));
    showToastMsg(`تم شحن محفظة الكابتن بمبلغ ${amt} ج.م`);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(draftSettings);
    showToastMsg('تم حفظ إعدادات التسعير والتفاوض وتطبيقها فوراً.');
  };

  const handleSaveServerUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerSaveError(null);
    const res = await saveCustomUrl(apiInput);
    if (!res.ok) {
      setServerSaveError(res.message || 'رابط السيرفر غير صالح.');
      return;
    }
    showToastMsg(res.message || 'تم تحديث رابط السيرفر الأساسي في الإدارة والتطبيق.');
  };

  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 text-slate-900">
      {/* Admin Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-[58px] max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2 lg:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
              {isOwner ? (
                <Crown className="h-4 w-4 text-amber-400" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-base font-extrabold text-slate-900">
                  لوحة إدارة مشواري
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 font-mono">
                  /admin
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                {isOwner ? 'المالك الرئيسي' : 'مشرف إدارة'}:{' '}
                <strong>{adminSession.adminUsername}</strong> · حالة السيرفر:{' '}
                <strong className={health?.ok ? 'text-emerald-700' : 'text-amber-700'}>
                  {health?.ok ? 'متصل' : 'وضع محلي'}
                </strong>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshAllFromBackend()}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncingData ? 'animate-spin' : ''}`} />
              <span>تحديث البيانات</span>
            </button>

            <button
              type="button"
              onClick={onBackToApp}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              <span>تطبيق مشواري</span>
            </button>

            <button
              type="button"
              onClick={logoutAdminSession}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>خروج الإدارة</span>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-5 lg:grid lg:grid-cols-12 lg:gap-6 lg:px-6">
        {/* Responsive Navigation: Desktop Sidebar / Mobile Segmented Bar */}
        <aside className="mb-5 lg:col-span-3 lg:mb-0">
          <div className="rounded-2xl border border-slate-200 bg-white p-2 lg:sticky lg:top-20">
            <nav className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-1">
              {(
                [
                  {
                    id: 'drivers' as const,
                    label: 'إدارة السائقين',
                    icon: Car,
                    badge: pendingDriversCount > 0 ? `${pendingDriversCount} جديد` : undefined,
                  },
                  {
                    id: 'passengers' as const,
                    label: 'إدارة الركاب',
                    icon: Users,
                    badge: `${riderAccounts.length}`,
                  },
                  {
                    id: 'rides' as const,
                    label: 'مراقبة الرحلات الحية',
                    icon: Navigation,
                    badge: activeRidesCount > 0 ? `${activeRidesCount} نشطة` : undefined,
                  },
                  {
                    id: 'settings' as const,
                    label: 'إعدادات التسعير والتشغيل',
                    icon: Sliders,
                  },
                ]
              ).map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl px-3 py-2 text-right text-xs font-bold transition ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Quick Summary Metrics */}
            <div className="mt-3 hidden border-t border-slate-100 pt-3 lg:block">
              <div className="grid grid-cols-2 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-500">الكباتن</div>
                  <div className="mt-0.5 text-sm font-extrabold text-slate-900 tabular-nums">
                    {drivers.length}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-500">إجمالي الرحلات</div>
                  <div className="mt-0.5 text-sm font-extrabold text-slate-900 tabular-nums">
                    {orders.length}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Section Canvas */}
        <main className="space-y-4 lg:col-span-9">
          {toast && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              <span>{toast}</span>
            </div>
          )}

          {/* SECTION 1: Drivers Management & KYC Review */}
          {section === 'drivers' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      إدارة السائقين وطلبات التوثيق
                    </h2>
                    <p className="text-xs text-slate-500">
                      فحص بيانات التوثيق (البطاقة واللوحة) وتفعيل الحسابات الجديدة أو إيقافها/حظرها.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddDriverForm((v) => !v)}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{showAddDriverForm ? 'إخفاء النموذج' : 'إضافة كابتن'}</span>
                  </button>
                </div>

                {showAddDriverForm && (
                  <form
                    onSubmit={handleQuickAddDriver}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3"
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <input
                        type="text"
                        required
                        value={newDrvName}
                        onChange={(e) => setNewDrvName(e.target.value)}
                        placeholder="اسم الكابتن"
                        className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
                      />
                      <input
                        type="tel"
                        required
                        value={newDrvPhone}
                        onChange={(e) => setNewDrvPhone(e.target.value)}
                        placeholder="رقم الهاتف"
                        className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs tabular-nums"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={14}
                        value={newDrvNationalId}
                        onChange={(e) => setNewDrvNationalId(e.target.value)}
                        placeholder="الرقم القومي (14 رقم)"
                        className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs tabular-nums"
                      />
                      <select
                        value={newDrvVehicle}
                        onChange={(e) => setNewDrvVehicle(e.target.value as VehicleType)}
                        className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
                      >
                        <option value="tuktuk">توك توك</option>
                        <option value="motorcycle">موتوسيكل</option>
                        <option value="car">سيارة ملاكي</option>
                      </select>
                      <input
                        type="text"
                        value={newDrvPlate}
                        onChange={(e) => setNewDrvPlate(e.target.value)}
                        placeholder="رقم اللوحة"
                        className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
                      />
                      <input
                        type="number"
                        value={newDrvWallet}
                        onChange={(e) => setNewDrvWallet(e.target.value)}
                        placeholder="رصيد ابتدائي (ج.م)"
                        className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold tabular-nums"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[42px] rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      حفظ وتفعيل الكابتن
                    </button>
                  </form>
                )}

                {/* Filters & Search */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
                    {(
                      [
                        { id: 'all', label: `الكل (${drivers.length})` },
                        { id: 'pending', label: `مراجعة (${pendingDriversCount})` },
                        {
                          id: 'approved',
                          label: `مفعّل (${
                            drivers.filter(
                              (d) =>
                                (d.verificationStatus ?? (d.isActive ? 'approved' : 'pending')) ===
                                  'approved' && d.isActive
                            ).length
                          })`,
                        },
                        { id: 'blocked', label: 'موقوف/محظور' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setDriverFilter(f.id)}
                        className={`min-h-[36px] rounded-lg px-2 text-[11px] font-bold transition tabular-nums ${
                          driverFilter === f.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative sm:w-64">
                    <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={driverQuery}
                      onChange={(e) => setDriverQuery(e.target.value)}
                      placeholder="بحث بالاسم، الهاتف، اللوحة..."
                      className="min-h-[40px] w-full rounded-xl border border-slate-200 pr-9 pl-3 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Drivers List */}
              {filteredDrivers.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                  لا يوجد سائقون مطابقون للتصفية الحالية.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredDrivers.map((drv) => {
                    const statusInfo = getDriverStatusInfo(drv);
                    return (
                      <div
                        key={drv.id}
                        className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-extrabold text-slate-900">
                                {drv.name}
                              </span>
                              <span
                                className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${statusInfo.cls}`}
                              >
                                {statusInfo.label}
                              </span>
                              {drv.isAvailable && drv.isActive && (
                                <span className="rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                                  متاح (Online)
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums">
                              <span>المركبة: <strong>{VEHICLE_LABELS[drv.vehicleType]}</strong></span>
                              <span>اللوحة: <strong>{drv.plateNumber}</strong></span>
                              <span>الهاتف: <strong>{drv.phone}</strong></span>
                              {drv.nationalId && (
                                <span>الرقم القومي: <strong>{drv.nationalId}</strong></span>
                              )}
                            </div>

                            {(drv.documentName || drv.documentPreview) && (
                              <div className="flex items-center gap-2 pt-1">
                                <span className="flex items-center gap-1 text-[11px] text-slate-600">
                                  <FileCheck className="h-3.5 w-3.5 text-emerald-700" />
                                  <span>مرفق التوثيق: {drv.documentName || 'صورة المستند'}</span>
                                </span>
                                {drv.documentPreview && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewDoc({
                                        name: drv.documentName || drv.name,
                                        src: drv.documentPreview!,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-0.5 text-[11px] font-bold text-blue-700 hover:bg-blue-50"
                                  >
                                    <Eye className="h-3 w-3" />
                                    <span>عرض المستند</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Action Buttons */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {statusInfo.status !== 'approved' && (
                              <button
                                type="button"
                                onClick={() => {
                                  void setDriverVerificationStatus(drv.id, 'approved');
                                  showToastMsg(`تم تفعيل حساب الكابتن ${drv.name}`);
                                }}
                                className="flex min-h-[38px] items-center gap-1 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                <span>تفعيل الحساب</span>
                              </button>
                            )}

                            {statusInfo.status !== 'suspended' && (
                              <button
                                type="button"
                                onClick={() => {
                                  void setDriverVerificationStatus(drv.id, 'suspended');
                                  showToastMsg(`تم إيقاف حساب الكابتن ${drv.name} مؤقتاً`);
                                }}
                                className="min-h-[38px] rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-900 hover:bg-amber-100"
                              >
                                إيقاف
                              </button>
                            )}

                            {statusInfo.status !== 'banned' && (
                              <button
                                type="button"
                                onClick={() => {
                                  void setDriverVerificationStatus(drv.id, 'banned');
                                  showToastMsg(`تم حظر حساب الكابتن ${drv.name}`);
                                }}
                                className="flex min-h-[38px] items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 hover:bg-red-100"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                <span>حظر</span>
                              </button>
                            )}

                            {isOwner && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => toggleDriverMapAccess(drv.id)}
                                  className={`flex min-h-[38px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                                    drv.mapAllowed
                                      ? 'border-blue-200 bg-blue-50 text-blue-800'
                                      : 'border-slate-200 bg-slate-50 text-slate-600'
                                  }`}
                                >
                                  <MapIcon className="h-3.5 w-3.5" />
                                  <span>{drv.mapAllowed ? 'الخريطة: مسموح' : 'الخريطة: معطلة'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingMember({
                                      id: drv.id,
                                      type: 'driver',
                                      name: drv.name,
                                      phone: drv.phone,
                                      vehicleType: drv.vehicleType,
                                      plateNumber: drv.plateNumber,
                                      verificationStatus: drv.verificationStatus ?? 'approved',
                                    })
                                  }
                                  className="flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                                >
                                  <span>تعديل</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeletingMember({
                                      id: drv.id,
                                      name: drv.name,
                                      type: 'driver',
                                    })
                                  }
                                  className="flex min-h-[38px] items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 text-xs font-bold text-red-700 hover:bg-red-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>حذف</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Wallet Top-up Row */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                          <div className="flex items-center gap-1.5 text-xs font-bold tabular-nums">
                            <Wallet className="h-4 w-4 text-emerald-700" />
                            <span>الرصيد:</span>
                            <span
                              className={
                                drv.walletBalance < settings.minDriverWalletAlert
                                  ? 'text-red-700'
                                  : 'text-emerald-800'
                              }
                            >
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
                              className="h-9 w-24 rounded-lg border border-slate-200 px-2.5 text-xs font-bold tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() => handleTopUp(drv.id)}
                              className="h-9 rounded-lg bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800"
                            >
                              شحن الرصيد
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SECTION 2: Passengers Management */}
          {section === 'passengers' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    إدارة الركاب ({riderAccounts.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    عرض قائمة الركاب المسجلين وعدد رحلات كل راكب مع إمكانية الحظر أو فك الحظر.
                  </p>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={passengerQuery}
                    onChange={(e) => setPassengerQuery(e.target.value)}
                    placeholder="بحث باسم الراكب أو هاتفه..."
                    className="min-h-[40px] w-full rounded-xl border border-slate-200 pr-9 pl-3 text-xs"
                  />
                </div>
              </div>

              {filteredPassengers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
                  لا يوجد ركاب مسجلون حتى الآن. سيظهر كل راكب تلقائياً عند تسجيل الدخول بالاسم ورقم الهاتف.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2.5 px-2 font-bold">اسم الراكب</th>
                        <th className="py-2.5 px-2 font-bold">رقم الهاتف</th>
                        <th className="py-2.5 px-2 font-bold">عدد الرحلات</th>
                        <th className="py-2.5 px-2 font-bold">الحالة</th>
                        <th className="py-2.5 px-2 font-bold">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPassengers.map((rider) => {
                        const stats = passengerTripCounts.get(normalizeDigits(rider.phone)) ?? {
                          total: 0,
                          completed: 0,
                        };
                        const isBanned = Boolean(rider.isBanned || rider.isActive === false);
                        return (
                          <tr key={rider.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-2 font-bold text-slate-900">{rider.name}</td>
                            <td className="py-3 px-2 font-semibold text-slate-700 tabular-nums" dir="ltr">
                              {rider.phone}
                            </td>
                            <td className="py-3 px-2 tabular-nums">
                              <span className="font-extrabold text-slate-900">{stats.total} رحلة</span>
                              <span className="mr-1.5 text-[11px] text-slate-500">
                                ({stats.completed} مكتملة)
                              </span>
                            </td>
                            <td className="py-3 px-2">
                              <span
                                className={`inline-block rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                                  isBanned
                                    ? 'border-red-200 bg-red-50 text-red-700'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                }`}
                              >
                                {isBanned ? 'محظور' : 'نشط'}
                              </span>
                            </td>
                            <td className="py-3 px-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    void banRider(rider.id, !isBanned);
                                    showToastMsg(
                                      isBanned
                                        ? `تم فك الحظر عن الراكب ${rider.name}`
                                        : `تم حظر حساب الراكب ${rider.name}`
                                    );
                                  }}
                                  className={`min-h-[34px] rounded-lg px-3 text-[11px] font-bold ${
                                    isBanned
                                      ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                      : 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                                  }`}
                                >
                                  {isBanned ? 'فك حظر' : 'حظر'}
                                </button>
                                {isOwner && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => toggleRiderMapAccess(rider.id)}
                                      className={`min-h-[34px] rounded-lg border px-2.5 text-[11px] font-bold ${
                                        rider.mapAllowed
                                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                                          : 'border-slate-200 bg-slate-50 text-slate-600'
                                      }`}
                                    >
                                      {rider.mapAllowed ? 'الخريطة: مسموح' : 'الخريطة: معطلة'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingMember({
                                          id: rider.id,
                                          type: 'passenger',
                                          name: rider.name,
                                          phone: rider.phone,
                                          isBanned: rider.isBanned,
                                        })
                                      }
                                      className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                                    >
                                      تعديل
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDeletingMember({
                                          id: rider.id,
                                          name: rider.name,
                                          type: 'passenger',
                                        })
                                      }
                                      className="min-h-[34px] rounded-lg border border-red-200 bg-red-50 px-2 text-[11px] font-bold text-red-700 hover:bg-red-100"
                                    >
                                      حذف
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* SECTION 3: Live Rides Monitoring */}
          {section === 'rides' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    مراقبة الرحلات الحية ({filteredRides.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    متابعة لحظية لجميع الرحلات وحالاتها وأسعارها والراكب والكابتن المرتبط بها.
                  </p>
                </div>

                <div className="grid grid-cols-5 gap-1 rounded-xl bg-slate-100 p-1">
                  {(
                    [
                      { id: 'all', label: 'الكل' },
                      { id: 'pending', label: 'انتظار' },
                      { id: 'active', label: 'جارية' },
                      { id: 'completed', label: 'مكتملة' },
                      { id: 'cancelled', label: 'ملغية' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setRideFilter(f.id)}
                      className={`min-h-[34px] rounded-lg px-2 text-[11px] font-bold transition ${
                        rideFilter === f.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Analytics & Graphs Card */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Daily Trips Bar Chart */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900">عدد الرحلات اليومية (آخر 7 أيام)</span>
                    <span className="text-[11px] font-bold text-emerald-800">
                      إجمالي: {dailyTripsChart.reduce((a, b) => a + b.count, 0)} رحلة
                    </span>
                  </div>
                  <div className="flex h-32 items-end justify-between gap-2 pt-4">
                    {dailyTripsChart.map((d, idx) => {
                      const maxCount = Math.max(...dailyTripsChart.map((x) => x.count), 5);
                      const heightPercent = Math.max(12, Math.round((d.count / maxCount) * 100));
                      return (
                        <div key={idx} className="flex flex-1 flex-col items-center gap-1">
                          <span className="text-[10px] font-bold text-slate-700 tabular-nums">{d.count}</span>
                          <div
                            className="w-full rounded-t-md bg-emerald-600 transition-all hover:bg-emerald-700"
                            style={{ height: `${heightPercent}%` }}
                            title={`${d.label}: ${d.count} رحلة`}
                          />
                          <span className="text-[10px] text-slate-500">{d.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Monthly Revenues Bar Chart */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900">الإيرادات الشهرية (ج.م)</span>
                    <span className="text-[11px] font-bold text-emerald-800 tabular-nums">
                      إجمالي: {monthlyRevenuesChart.reduce((a, b) => a + b.revenue, 0)} ج.م
                    </span>
                  </div>
                  <div className="flex h-32 items-end justify-between gap-3 pt-4">
                    {monthlyRevenuesChart.map((m, idx) => {
                      const maxRev = Math.max(...monthlyRevenuesChart.map((x) => x.revenue), 100);
                      const heightPercent = Math.max(12, Math.round((m.revenue / maxRev) * 100));
                      return (
                        <div key={idx} className="flex flex-1 flex-col items-center gap-1">
                          <span className="text-[10px] font-bold text-slate-700 tabular-nums">{m.revenue}</span>
                          <div
                            className="w-full rounded-t-md bg-amber-500 transition-all hover:bg-amber-600"
                            style={{ height: `${heightPercent}%` }}
                            title={`${m.label}: ${m.revenue} ج.م`}
                          />
                          <span className="text-[10px] text-slate-500">{m.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {filteredRides.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
                  لا توجد رحلات في هذا التصنيف حالياً.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2.5 px-2 font-bold">الرحلة والمركبة</th>
                        <th className="py-2.5 px-2 font-bold">المسار</th>
                        <th className="py-2.5 px-2 font-bold">الراكب</th>
                        <th className="py-2.5 px-2 font-bold">الكابتن</th>
                        <th className="py-2.5 px-2 font-bold">السعر</th>
                        <th className="py-2.5 px-2 font-bold">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRides.map((order) => {
                        const badge = STATUS_BADGE_MAP[order.status];
                        return (
                          <tr key={order.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-2 align-top">
                              <div className="font-extrabold text-slate-900 tabular-nums">
                                #{order.id}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {VEHICLE_LABELS[order.vehicleType]} · {order.distanceKm} كم
                              </div>
                            </td>
                            <td className="py-3 px-2 align-top max-w-xs">
                              <div className="truncate font-semibold text-slate-800">
                                من: {order.pickup.label || 'موقع محدد'}
                              </div>
                              <div className="truncate text-slate-500">
                                إلى: {order.dropoff.label || 'وجهة محددة'}
                              </div>
                            </td>
                            <td className="py-3 px-2 align-top">
                              <div className="font-bold text-slate-900">{order.customerName}</div>
                              <div className="text-[11px] text-slate-500 tabular-nums" dir="ltr">
                                {order.customerPhone}
                              </div>
                            </td>
                            <td className="py-3 px-2 align-top font-bold text-slate-800">
                              {order.driverName || (
                                <span className="text-amber-700 font-semibold">بانتظار كابتن</span>
                              )}
                            </td>
                            <td className="py-3 px-2 align-top tabular-nums">
                              <div className="font-extrabold text-emerald-800">
                                {order.finalPrice || order.riderOfferPrice} ج.م
                              </div>
                              <div className="text-[10px] text-slate-500">
                                استرشادي: {order.suggestedPrice} ج.م
                              </div>
                            </td>
                            <td className="py-3 px-2 align-top">
                              <span
                                className={`inline-block rounded-lg border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* SECTION 4: Pricing, Negotiation & Server Config Settings */}
          {section === 'settings' && (
            <div className="space-y-4">
              <form
                onSubmit={handleSaveSettings}
                className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      إعدادات التسعير والتشغيل والتفاوض
                    </h2>
                    <p className="text-xs text-slate-500">
                      تحديد الحد الأدنى للأجرة وتفعيل/إيقاف التفاوض على السعر (inDriver).
                    </p>
                  </div>
                </div>

                {/* Negotiation Mode Toggle Card */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div>
                    <div className="text-xs font-extrabold text-slate-900">
                      التفاوض على السعر (ميزة inDriver)
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {draftSettings.negotiationEnabled
                        ? 'مفعّل: يمكن للراكب اقتراح السعر وللكابتن تقديم سعر مضاد.'
                        : 'متوقف: يلتزم الراكب والكابتن بالسعر المحسوب والحد الأدنى فقط.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftSettings((p) => ({
                        ...p,
                        negotiationEnabled: !p.negotiationEnabled,
                      }))
                    }
                    className={`min-h-[40px] rounded-xl px-4 text-xs font-extrabold transition ${
                      draftSettings.negotiationEnabled
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-300 text-slate-800'
                    }`}
                  >
                    {draftSettings.negotiationEnabled ? 'التفاوض: مفعّل' : 'التفاوض: متوقف'}
                  </button>
                </div>

                {/* Per-vehicle minFares and rates */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {(['tuktuk', 'motorcycle', 'car'] as VehicleType[]).map((vId) => {
                    const v = draftSettings.vehicles[vId];
                    return (
                      <div
                        key={vId}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5"
                      >
                        <div className="text-xs font-extrabold text-slate-900">
                          {VEHICLE_LABELS[vId]}
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-600">
                            الحد الأدنى للأجرة (ج.م)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={v.minFare}
                            onChange={(e) =>
                              setDraftSettings((p) => ({
                                ...p,
                                vehicles: {
                                  ...p.vehicles,
                                  [vId]: { ...v, minFare: Number(e.target.value) },
                                },
                              }))
                            }
                            className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-extrabold tabular-nums"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-1 block text-[11px] text-slate-600">
                              داخلي ثابت
                            </label>
                            <input
                              type="number"
                              step="0.5"
                              value={v.internalFlatRate}
                              onChange={(e) =>
                                setDraftSettings((p) => ({
                                  ...p,
                                  vehicles: {
                                    ...p.vehicles,
                                    [vId]: { ...v, internalFlatRate: Number(e.target.value) },
                                  },
                                }))
                              }
                              className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold tabular-nums"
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
                                setDraftSettings((p) => ({
                                  ...p,
                                  vehicles: {
                                    ...p.vehicles,
                                    [vId]: { ...v, outsidePerKm: Number(e.target.value) },
                                  },
                                }))
                              }
                              className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold tabular-nums"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Operational constants */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
                      نطاق القرية (كم)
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
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-600">
                      فترة الليل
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
                      تنبيه انخفاض المحفظة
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
                </div>

                {/* Support & Recharge Phone Number */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                  <label className="block text-xs font-extrabold text-slate-900">
                    رقم الشحن والشكاوي والاستفسارات (دعم التطبيق)
                  </label>
                  <p className="text-[11px] text-slate-600">
                    هذا الرقم يظهر للكباتن والركاب للتواصل بشأن شحن المحفظة والشكاوي والاستفسارات.
                  </p>
                  <input
                    type="tel"
                    dir="ltr"
                    value={draftSettings.supportPhone ?? '01093837752'}
                    onChange={(e) =>
                      setDraftSettings((p) => ({
                        ...p,
                        supportPhone: e.target.value,
                      }))
                    }
                    placeholder="01093837752"
                    className="min-h-[42px] w-full sm:w-72 rounded-xl border border-slate-200 bg-white px-3 text-xs font-mono font-bold text-left tabular-nums"
                  />
                </div>

                <button
                  type="submit"
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800"
                >
                  <Save className="h-4 w-4" />
                  <span>حفظ إعدادات التسعير والتشغيل</span>
                </button>
              </form>

              {/* Server & village-api.json Remote Config Panel */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-slate-800" />
                    <h3 className="text-sm font-extrabold text-slate-900">
                      رابط السيرفر والربط المرن (village-api.json)
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => void runHealthCheck()}
                    disabled={isCheckingHealth}
                    className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-800 hover:bg-slate-50"
                  >
                    <Activity className="h-3.5 w-3.5 text-emerald-700" />
                    <span>{isCheckingHealth ? 'جاري الفحص...' : 'فحص /health'}</span>
                  </button>
                </div>

                {health && (
                  <div
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      health.ok
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                    }`}
                  >
                    <span>{health.message}</span>
                  </div>
                )}

                {serverSaveError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                    {serverSaveError}
                  </div>
                )}

                <form onSubmit={handleSaveServerUrl} className="space-y-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">
                      الرابط الأساسي للسيرفر (Base API URL)
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="url"
                        dir="ltr"
                        value={apiInput}
                        onChange={(e) => setApiInput(e.target.value)}
                        placeholder="https://your-flask-server.trycloudflare.com"
                        className="min-h-[42px] flex-1 rounded-xl border border-slate-200 px-3 text-xs font-mono text-left"
                      />
                      <button
                        type="submit"
                        className="min-h-[42px] rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        حفظ الرابط
                      </button>
                    </div>
                  </div>
                </form>

                <div className="border-t border-slate-100 pt-3 space-y-2">
                  <label className="block text-[11px] font-bold text-slate-600">
                    رابط ملف village-api.json
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="url"
                      dir="ltr"
                      value={configUrlInput}
                      onChange={(e) => setConfigUrlInput(e.target.value)}
                      className="min-h-[40px] flex-1 rounded-xl border border-slate-200 px-3 text-[11px] font-mono text-left"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await updateConfigJsonUrl(configUrlInput);
                        if (!res.ok) {
                          setServerSaveError(res.message || 'رابط الملف غير صالح.');
                          return;
                        }
                        showToastMsg(res.message || 'تمت مزامنة village-api.json بنجاح.');
                      }}
                      disabled={isSyncingRemote}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800 hover:bg-slate-100"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isSyncingRemote ? 'animate-spin' : ''}`} />
                      <span>مزامنة الآن</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void resetToGitHubUrl()}
                      className="flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>الافتراضي</span>
                    </button>
                  </div>
                  {remoteSyncResult && !remoteSyncResult.ok && (
                    <div className="flex items-center gap-1.5 text-[11px] text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>{remoteSyncResult.message}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Landmarks & Owner Team Quick Tools */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Quick Landmarks */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                  <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                    <MapPin className="h-4 w-4 text-emerald-700" />
                    <span>معالم القرية ({landmarks.length})</span>
                  </h3>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!lmName.trim()) return;
                      await addLandmark({
                        name: lmName.trim(),
                        category: lmCat,
                        zone_id: lmZone,
                        lat: MAP_CENTER.lat + (Math.random() - 0.5) * 0.004,
                        lng: MAP_CENTER.lng + (Math.random() - 0.5) * 0.004,
                        is_partner: false,
                        keywords: [lmName.trim()],
                      });
                      setLmName('');
                      showToastMsg('تمت إضافة المعلم إلى الخريطة.');
                    }}
                    className="space-y-2"
                  >
                    <input
                      type="text"
                      value={lmName}
                      onChange={(e) => setLmName(e.target.value)}
                      placeholder="اسم معلم جديد..."
                      className="min-h-[40px] w-full rounded-xl border border-slate-200 px-3 text-xs"
                    />
                    <div className="flex gap-2">
                      <select
                        value={lmCat}
                        onChange={(e) => setLmCat(e.target.value as LandmarkCategory)}
                        className="min-h-[38px] flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs"
                      >
                        {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                      <select
                        value={lmZone}
                        onChange={(e) => setLmZone(e.target.value as ZoneId)}
                        className="min-h-[38px] flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs"
                      >
                        <option value="village_center">داخل القرية</option>
                        <option value="neighboring_village">خارج القرية</option>
                      </select>
                      <button
                        type="submit"
                        className="min-h-[38px] rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white"
                      >
                        إضافة
                      </button>
                    </div>
                  </form>
                  <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto text-xs">
                    {landmarks.map((lm) => (
                      <div key={lm.id} className="flex items-center justify-between py-1.5">
                        <span className="font-semibold text-slate-800">{lm.name}</span>
                        {lm.id !== 'lm-center' && (
                          <button
                            type="button"
                            onClick={() => void deleteLandmark(lm.id)}
                            className="p-1 text-red-600 hover:bg-red-50 rounded"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Owner-only Sub-Admins Manager */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                  <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                    <Settings2 className="h-4 w-4 text-slate-800" />
                    <span>فريق الإدارة ({adminAccounts.length})</span>
                  </h3>
                  {isOwner ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setSubErr(null);
                        const res = await createSubAdmin({
                          username: subUsername,
                          password: subPassword,
                          nationalId: subNid,
                        });
                        if (!res.ok) {
                          setSubErr(res.error || 'تعذر الإضافة');
                          return;
                        }
                        setSubUsername('');
                        setSubPassword('');
                        setSubNid('');
                        showToastMsg('تمت إضافة مشرف إدارة جديد.');
                      }}
                      className="space-y-2"
                    >
                      {subErr && (
                        <div className="rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700">
                          {subErr}
                        </div>
                      )}
                      <div className="grid grid-cols-3 gap-1.5">
                        <input
                          type="text"
                          required
                          dir="ltr"
                          value={subUsername}
                          onChange={(e) => setSubUsername(e.target.value)}
                          placeholder="اسم المستخدم"
                          className="min-h-[38px] rounded-lg border border-slate-200 px-2 text-xs font-mono text-left"
                        />
                        <input
                          type="password"
                          required
                          minLength={4}
                          value={subPassword}
                          onChange={(e) => setSubPassword(e.target.value)}
                          placeholder="كلمة المرور"
                          className="min-h-[38px] rounded-lg border border-slate-200 px-2 text-xs"
                        />
                        <input
                          type="text"
                          required
                          maxLength={14}
                          value={subNid}
                          onChange={(e) => setSubNid(e.target.value)}
                          placeholder="14 رقم بطاقة"
                          className="min-h-[38px] rounded-lg border border-slate-200 px-2 text-xs tabular-nums"
                        />
                      </div>
                      <button
                        type="submit"
                        className="flex min-h-[38px] w-full items-center justify-center gap-1 rounded-lg bg-slate-900 text-xs font-bold text-white"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>إضافة مشرف جديد</span>
                      </button>
                    </form>
                  ) : (
                    <div className="rounded-xl bg-amber-50 p-2.5 text-[11px] text-amber-900">
                      فقط المالك الأول يمتلك صلاحية إضافة أو حذف المشرفين.
                    </div>
                  )}
                  <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto text-xs">
                    {adminAccounts.map((adm) => (
                      <div key={adm.id} className="flex items-center justify-between py-2">
                        <div>
                          <span className="font-bold text-slate-900" dir="ltr">
                            @{adm.username}
                          </span>
                          <span className="mr-1.5 text-[10px] text-slate-500">
                            {adm.isOwner ? '(المالك)' : adm.isActive ? '(مشرف نشط)' : '(موقوف)'}
                          </span>
                        </div>
                        {isOwner && !adm.isOwner && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => toggleAdminActive(adm.id)}
                              className="rounded border border-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700"
                            >
                              {adm.isActive ? 'إيقاف' : 'تفعيل'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteSubAdmin(adm.id)}
                              className="rounded p-1 text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Document Image Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-900">{previewDoc.name}</span>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewDoc.src}
              alt={previewDoc.name}
              className="max-h-[65vh] w-full rounded-xl object-contain bg-slate-50"
            />
          </div>
        </div>
      )}

      {/* Edit Member Modal */}
      {editingMember && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await ownerUpdateUserAccount(editingMember.id, {
                name: editingMember.name,
                phone: editingMember.phone,
                password: editingMember.password,
                verificationStatus: editingMember.verificationStatus,
                vehicleType: editingMember.vehicleType,
                plateNumber: editingMember.plateNumber,
                isBanned: editingMember.isBanned,
              });
              if (!res.ok) {
                showToastMsg(res.error || 'تعذّر تحديث البيانات.');
                return;
              }
              setEditingMember(null);
              showToastMsg('تم تحديث بيانات العضو بنجاح.');
            }}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900">
                تعديل بيانات {editingMember.type === 'driver' ? 'الكابتن' : 'الراكب'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">اسم العضو</label>
                <input
                  type="text"
                  required
                  value={editingMember.name}
                  onChange={(e) => setEditingMember({ ...editingMember, name: e.target.value })}
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 px-3 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">رقم الهاتف</label>
                <input
                  type="tel"
                  required
                  value={editingMember.phone}
                  onChange={(e) => setEditingMember({ ...editingMember, phone: e.target.value })}
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 px-3 text-xs tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  كلمة المرور الجديدة (اختياري)
                </label>
                <input
                  type="password"
                  minLength={4}
                  value={editingMember.password ?? ''}
                  onChange={(e) => setEditingMember({ ...editingMember, password: e.target.value })}
                  placeholder="اتركه فارغاً إن لم ترد التغيير"
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 px-3 text-xs"
                />
              </div>

              {editingMember.type === 'driver' && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700">نوع المركبة</label>
                    <select
                      value={editingMember.vehicleType ?? 'tuktuk'}
                      onChange={(e) =>
                        setEditingMember({
                          ...editingMember,
                          vehicleType: e.target.value as VehicleType,
                        })
                      }
                      className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
                    >
                      <option value="tuktuk">توك توك</option>
                      <option value="motorcycle">موتوسيكل</option>
                      <option value="car">سيارة ملاكي</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700">رقم اللوحة</label>
                    <input
                      type="text"
                      value={editingMember.plateNumber ?? ''}
                      onChange={(e) =>
                        setEditingMember({ ...editingMember, plateNumber: e.target.value })
                      }
                      className="min-h-[42px] w-full rounded-xl border border-slate-200 px-3 text-xs"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700">حالة التوثيق</label>
                    <select
                      value={editingMember.verificationStatus ?? 'approved'}
                      onChange={(e) =>
                        setEditingMember({
                          ...editingMember,
                          verificationStatus: e.target.value as DriverVerificationStatus,
                        })
                      }
                      className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
                    >
                      <option value="approved">مفعّل</option>
                      <option value="pending">قيد المراجعة</option>
                      <option value="suspended">موقوف</option>
                      <option value="banned">محظور</option>
                    </select>
                  </div>
                </>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                className="flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-slate-900 text-xs font-bold text-white hover:bg-slate-800"
              >
                حفظ التعديلات
              </button>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingMember && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-700">
              <Trash2 className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">حذف العضو نهائياً</h3>
              <p className="mt-1 text-xs text-slate-600">
                هل أنت متأكد من حذف حساب {deletingMember.type === 'driver' ? 'الكابتن' : 'الراكب'}{' '}
                <strong>{deletingMember.name}</strong>؟ لا يمكن التراجع عن هذا الإجراء.
              </p>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await ownerDeleteUserAccount(deletingMember.id);
                  if (!res.ok) {
                    showToastMsg(res.error || 'تعذّر الحذف.');
                    return;
                  }
                  setDeletingMember(null);
                  showToastMsg('تم حذف الحساب نهائياً.');
                }}
                className="flex min-h-[42px] flex-1 items-center justify-center rounded-xl bg-red-700 text-xs font-bold text-white hover:bg-red-800"
              >
                تأكيد الحذف
              </button>
              <button
                type="button"
                onClick={() => setDeletingMember(null)}
                className="min-h-[42px] rounded-xl border border-slate-200 px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
