import React, { useState } from 'react';
import {
  Compass,
  ExternalLink,
  Map,
  MapPinned,
  Navigation,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import {
  getAppleMapsUrl,
  getDeviceGeoUri,
  getGoogleMapsUrl,
  getOpenStreetMapUrl,
  getWazeUrl,
} from '@/src/lib/externalMaps';
import type { Coordinates } from '@/src/types/app';

interface ExternalMapLinksProps {
  pickup: Coordinates | null;
  dropoff: Coordinates | null;
  title?: string;
  compact?: boolean;
}

export const ExternalMapLinks: React.FC<ExternalMapLinksProps> = ({
  pickup,
  dropoff,
  title,
  compact = false,
}) => {
  const [chooserOpen, setChooserOpen] = useState(false);

  const googleUrl = getGoogleMapsUrl(pickup, dropoff);
  const appleUrl = getAppleMapsUrl(pickup, dropoff);
  const wazeUrl = getWazeUrl(pickup, dropoff);
  const osmUrl = getOpenStreetMapUrl(pickup, dropoff);
  const geoUri = getDeviceGeoUri(pickup, dropoff);

  if (!googleUrl || !appleUrl || !wazeUrl || !osmUrl || !geoUri) {
    return null;
  }

  const hasRoute = Boolean(pickup && dropoff);
  const labelText = title ?? (hasRoute ? 'فتح المسار في تطبيقات الخرائط' : 'فتح الموقع في الخرائط');
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleNativeShare = async () => {
    if (!canShare) return;
    try {
      await navigator.share({
        title: hasRoute ? 'مسار الرحلة - توصيلة كفر الشيخ' : 'الموقع المحدد',
        text: hasRoute
          ? `من ${pickup?.label || 'نقطة الانطلاق'} إلى ${dropoff?.label || 'نقطة الوصول'}`
          : pickup?.label || dropoff?.label || 'الموقع المحدد',
        url: googleUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <>
      <div className={compact ? 'pt-2' : ''}>
        <button
          type="button"
          onClick={() => setChooserOpen(true)}
          className={`flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-800 shadow-xs transition hover:border-emerald-700 hover:bg-emerald-50 hover:text-emerald-900 active:scale-[0.98] ${
            compact
              ? 'min-h-[40px] px-3 text-xs'
              : 'min-h-[44px] w-full px-4 text-xs'
          }`}
          title={labelText}
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800">
            <MapPinned className="h-3.5 w-3.5" />
          </span>
          <span>{labelText}</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        </button>
      </div>

      {chooserOpen && (
        <div
          className="fixed inset-0 z-[1050] flex items-end justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:items-center"
          role="dialog"
          aria-modal="true"
          onClick={() => setChooserOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                  <MapPinned className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900">
                    اختر تطبيق الخرائط على جهازك
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {hasRoute
                      ? `${pickup?.label || 'الانطلاق'} ← ${dropoff?.label || 'الوصول'}`
                      : pickup?.label || dropoff?.label || 'الموقع المحدد'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChooserOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              <a
                href={geoUri}
                onClick={() => setChooserOpen(false)}
                className="flex min-h-[48px] items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 text-xs font-bold text-emerald-950 transition hover:bg-emerald-100"
              >
                <span className="flex items-center gap-2.5">
                  <Smartphone className="h-4 w-4 text-emerald-700" />
                  <span>فتح بتطبيق الخرائط الافتراضي للهاتف</span>
                </span>
                <ExternalLink className="h-3.5 w-3.5 text-emerald-700" />
              </a>

              <a
                href={googleUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setChooserOpen(false)}
                className="flex min-h-[46px] items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 text-xs font-bold text-slate-900 transition hover:border-emerald-700 hover:bg-white"
              >
                <span className="flex items-center gap-2.5">
                  <Navigation className="h-4 w-4 text-emerald-700" />
                  <span>خرائط جوجل (Google Maps)</span>
                </span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
              </a>

              <a
                href={wazeUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setChooserOpen(false)}
                className="flex min-h-[46px] items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 text-xs font-bold text-slate-900 transition hover:border-emerald-700 hover:bg-white"
              >
                <span className="flex items-center gap-2.5">
                  <Compass className="h-4 w-4 text-sky-700" />
                  <span>تطبيق Waze</span>
                </span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
              </a>

              <a
                href={appleUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setChooserOpen(false)}
                className="flex min-h-[46px] items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 text-xs font-bold text-slate-900 transition hover:border-emerald-700 hover:bg-white"
              >
                <span className="flex items-center gap-2.5">
                  <Map className="h-4 w-4 text-slate-700" />
                  <span>خرائط أبل (Apple Maps)</span>
                </span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
              </a>

              <a
                href={osmUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setChooserOpen(false)}
                className="flex min-h-[46px] items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 text-xs font-bold text-slate-900 transition hover:border-emerald-700 hover:bg-white"
              >
                <span className="flex items-center gap-2.5">
                  <Map className="h-4 w-4 text-amber-700" />
                  <span>OpenStreetMap</span>
                </span>
                <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
              </a>

              {canShare && (
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Share2 className="h-4 w-4 text-slate-600" />
                  <span>مشاركة الإحداثيات مع تطبيق آخر</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
