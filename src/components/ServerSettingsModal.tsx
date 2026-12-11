import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  X,
} from 'lucide-react';
import { useApiConfig } from '@/src/context/ApiConfigContext';

interface ServerSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const ServerSettingsModal: React.FC<ServerSettingsModalProps> = ({ open, onClose }) => {
  const {
    activeApiUrl,
    configJsonUrl,
    source,
    health,
    isCheckingHealth,
    isSyncingRemote,
    remoteSyncResult,
    remoteOperationalConfig,
    syncRemoteConfig,
    saveCustomUrl,
    updateConfigJsonUrl,
    resetToGitHubUrl,
    runHealthCheck,
  } = useApiConfig();

  const [apiUrlInput, setApiUrlInput] = useState(activeApiUrl);
  const [configUrlInput, setConfigUrlInput] = useState(configJsonUrl);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (open) {
      setApiUrlInput(activeApiUrl);
      setConfigUrlInput(configJsonUrl);
      setFeedback(null);
    }
  }, [open, activeApiUrl, configJsonUrl]);

  if (!open) return null;

  const handleSaveManualUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await saveCustomUrl(apiUrlInput);
    setFeedback({ ok: res.ok, text: res.message });
  };

  const handleSyncConfigJson = async () => {
    setFeedback(null);
    const trimmed = configUrlInput.trim();
    const res =
      trimmed && trimmed !== configJsonUrl
        ? await updateConfigJsonUrl(trimmed)
        : await syncRemoteConfig();
    setFeedback({ ok: res.ok, text: res.message });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="إعدادات السيرفر والربط المرن"
    >
      <div className="w-full max-w-lg rounded-t-3xl border border-slate-200 bg-white p-5 shadow-xl sm:rounded-2xl space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Server className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">إعدادات السيرفر والربط المرن</h2>
              <p className="text-[11px] text-slate-500">
                تحديث رابط Flask API يدوياً أو المزامنة من village-api.json
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Active Server & Health Status */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>الرابط النشط حالياً ({source === 'remote' ? 'من ملف الإعدادات' : source === 'manual' ? 'يدوي' : source === 'localStorage' ? 'محفوظ محلياً' : 'وضع المحاكاة'}):</span>
            <span className={health?.ok ? 'font-bold text-emerald-700' : 'font-bold text-amber-700'}>
              {health?.ok ? 'متصل بالسيرفر' : 'وضع المحاكاة المحلي'}
            </span>
          </div>
          <div
            dir="ltr"
            className="break-all font-mono text-xs font-bold text-slate-900 text-left select-all"
          >
            {activeApiUrl || 'غير محدد — يعمل التطبيق بوضع المحاكاة المحلي'}
          </div>
          {remoteOperationalConfig && (
            <div className="pt-1 text-[11px] text-slate-600 tabular-nums">
              إعدادات التشغيل: التفاوض{' '}
              <strong>{remoteOperationalConfig.negotiationEnabled === false ? 'معطل' : 'مفعل'}</strong>
              {remoteOperationalConfig.minFares?.tuktuk
                ? ` · أدنى أجرة توكتوك ${remoteOperationalConfig.minFares.tuktuk} ج.م`
                : ''}
            </div>
          )}
        </div>

        {feedback && (
          <div
            className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold ${
              feedback.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Manual Base API URL Override */}
        <form onSubmit={handleSaveManualUrl} className="space-y-2.5">
          <label className="block text-xs font-bold text-slate-800">
            رابط السيرفر اليدوي (Base API URL — يُحفظ في localStorage)
          </label>
          <input
            type="url"
            dir="ltr"
            value={apiUrlInput}
            onChange={(e) => setApiUrlInput(e.target.value)}
            placeholder="https://example.trycloudflare.com"
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-mono text-left text-slate-900 focus:border-emerald-700 focus:outline-none"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
            >
              <Save className="h-4 w-4" />
              <span>حفظ الرابط في localStorage</span>
            </button>
            <button
              type="button"
              disabled={isCheckingHealth || !activeApiUrl}
              onClick={() => void runHealthCheck(activeApiUrl)}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Activity className="h-4 w-4" />
              <span>{isCheckingHealth ? 'جاري الفحص...' : 'فحص /health'}</span>
            </button>
          </div>
        </form>

        {/* village-api.json Remote Config URL */}
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <label className="block text-xs font-bold text-slate-800">
            رابط ملف الإعدادات عن بُعد (village-api.json)
          </label>
          <input
            type="url"
            dir="ltr"
            value={configUrlInput}
            onChange={(e) => setConfigUrlInput(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono text-left text-slate-800 focus:border-emerald-700 focus:bg-white focus:outline-none"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isSyncingRemote}
              onClick={() => void handleSyncConfigJson()}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${isSyncingRemote ? 'animate-spin' : ''}`} />
              <span>{isSyncingRemote ? 'جاري المزامنة...' : 'جلب وتطبيق village-api.json'}</span>
            </button>
            {source === 'manual' && (
              <button
                type="button"
                onClick={async () => {
                  await resetToGitHubUrl();
                  setFeedback({ ok: true, text: 'تمت استعادة الرابط تلقائياً من village-api.json.' });
                }}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-4 w-4" />
                <span>الوضع التلقائي</span>
              </button>
            )}
          </div>
          {remoteSyncResult && (
            <p className="text-[11px] text-slate-500">{remoteSyncResult.message}</p>
          )}
        </div>
      </div>
    </div>
  );
};
