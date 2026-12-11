import React, { useState } from 'react';
import {
  Car,
  Phone,
  Server,
  ShieldCheck,
  User,
} from 'lucide-react';
import { ServerSettingsModal } from '@/src/components/ServerSettingsModal';
import { useAppStore } from '@/src/context/AppStoreContext';

interface RoleAuthGateProps {
  onOpenAdminRoute: () => void;
}

export const RoleAuthGate: React.FC<RoleAuthGateProps> = ({ onOpenAdminRoute }) => {
  const { loginUnifiedUser } = useAppStore();

  const [name, setName] = useState(
    () => localStorage.getItem('tawsila_customer_name') || ''
  );
  const [phone, setPhone] = useState(
    () => localStorage.getItem('tawsila_customer_phone') || ''
  );
  const [initialMode, setInitialMode] = useState<'customer' | 'driver'>('customer');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsBusy(true);
    try {
      const res = await loginUnifiedUser({ name, phone, initialMode });
      if (!res.ok) {
        setErrorMsg(res.error || 'تعذر تسجيل الدخول، يرجى مراجعة البيانات.');
      }
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-center px-4 py-8">
      <div className="mx-auto w-full max-w-md">
        {/* Brand Header */}
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-sm">
            <Car className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900 sm:text-3xl">
            مشواري — توصيلة القرية
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            تطبيق موحد للراكب والكابتن · بدّل وضعك في أي لحظة من الشريط العلوي
          </p>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7 space-y-5">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
              {errorMsg}
            </div>
          )}

          {/* Initial Mode Segmented Control */}
          <div>
            <div className="mb-1.5 text-xs font-bold text-slate-700">ابدأ الآن بصفة:</div>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setInitialMode('customer')}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                  initialMode === 'customer'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <User className="h-4 w-4" />
                <span>الراكب (Passenger)</span>
              </button>
              <button
                type="button"
                onClick={() => setInitialMode('driver')}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                  initialMode === 'driver'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Car className="h-4 w-4" />
                <span>الكابتن (Driver)</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <User className="h-3.5 w-3.5 text-emerald-700" />
                <span>الاسم الكامل</span>
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: أحمد محمد"
                className="min-h-[48px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-semibold text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Phone className="h-3.5 w-3.5 text-emerald-700" />
                <span>رقم الهاتف</span>
              </label>
              <input
                type="tel"
                required
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01012345678"
                className="min-h-[48px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 tabular-nums focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white transition hover:bg-emerald-800 active:scale-[0.99] disabled:bg-slate-300"
            >
              <span>{isBusy ? 'جاري الدخول...' : 'تسجيل الدخول / متابعة'}</span>
            </button>
          </form>

          {/* Subtle Footer Actions: Server Config & Admin Web Route */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5 text-xs">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex min-h-[40px] items-center gap-1.5 font-semibold text-slate-600 hover:text-slate-900"
            >
              <Server className="h-3.5 w-3.5" />
              <span>إعدادات السيرفر</span>
            </button>

            <button
              type="button"
              onClick={onOpenAdminRoute}
              className="flex min-h-[40px] items-center gap-1.5 font-bold text-emerald-800 hover:underline"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>لوحة الإدارة (/admin)</span>
            </button>
          </div>
        </div>
      </div>

      <ServerSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};
