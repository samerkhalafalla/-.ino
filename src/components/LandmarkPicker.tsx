import React, { useMemo, useState } from 'react';
import { MapPin, Search, Crosshair, Star } from 'lucide-react';
import { CATEGORY_LABELS } from '@/src/lib/constants';
import { searchLandmarks } from '@/src/lib/search';
import type { Coordinates, Landmark } from '@/src/types/app';

interface LandmarkPickerProps {
  label: string;
  placeholder: string;
  selected: Coordinates | null;
  landmarks: Landmark[];
  isPickingOnMap: boolean;
  onToggleMapPick: () => void;
  onSelect: (coords: Coordinates) => void;
  accentColor?: 'emerald' | 'amber';
  canUseMap?: boolean;
}

export const LandmarkPicker: React.FC<LandmarkPickerProps> = ({
  label,
  placeholder,
  selected,
  landmarks,
  isPickingOnMap,
  onToggleMapPick,
  onSelect,
  accentColor = 'emerald',
  canUseMap = true,
}) => {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);

  const filtered = useMemo(() => searchLandmarks(landmarks, query), [landmarks, query]);

  const handleSelectLandmark = (lm: Landmark) => {
    onSelect({
      lat: lm.lat,
      lng: lm.lng,
      label: lm.name,
      landmarkId: lm.id,
      zone_id: lm.zone_id,
    });
    setQuery('');
    setIsOpen(false);
  };

  const ringClass =
    accentColor === 'emerald'
      ? 'focus-within:border-emerald-700 focus-within:ring-emerald-700/15'
      : 'focus-within:border-amber-600 focus-within:ring-amber-600/15';

  const dotColor = accentColor === 'emerald' ? 'bg-emerald-700' : 'bg-amber-600';

  return (
    <div className="relative">
      <div className="mb-1.5 flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          <span className={`h-2.5 w-2.5 rounded-full ${dotColor}`} />
          <span>{label}</span>
        </label>

        {canUseMap && (
          <button
            type="button"
            onClick={onToggleMapPick}
            className={`flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition whitespace-nowrap ${
              isPickingOnMap
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span>{isPickingOnMap ? 'اضغط على الخريطة الآن' : 'تحديد من الخريطة'}</span>
          </button>
        )}
      </div>

      <div
        className={`flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 transition focus-within:ring-2 ${ringClass}`}
      >
        <Search className="h-4 w-4 shrink-0 text-slate-400" />
        <input
          type="text"
          value={isOpen ? query : selected?.label ?? query}
          placeholder={placeholder}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          className="w-full bg-transparent py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />
        {selected && !isOpen && (
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="shrink-0 text-xs font-semibold text-emerald-700 hover:underline"
          >
            تغيير
          </button>
        )}
      </div>

      {isOpen && (
        <div className="absolute right-0 left-0 z-30 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 text-xs text-slate-500">
            <span>معالم القرية ({filtered.length})</span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="font-semibold text-slate-700 hover:text-slate-900"
            >
              إغلاق
            </button>
          </div>

          {filtered.length === 0 ? (
            <div className="px-4 py-5 text-center text-xs text-slate-500">
              لا توجد معالم مطابقة لـ «{query}». يمكنك الضغط على «تحديد من الخريطة» لاختيار أي نقطة.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filtered.map((lm) => (
                <li key={lm.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectLandmark(lm)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-right transition hover:bg-slate-50"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MapPin className="h-4 w-4 shrink-0 text-emerald-700" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 truncate">
                          <span className="truncate">{lm.name}</span>
                          {lm.is_partner && (
                            <Star className="h-3.5 w-3.5 shrink-0 fill-amber-500 text-amber-500" />
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          {CATEGORY_LABELS[lm.category]} ·{' '}
                          {lm.zone_id === 'village_center' ? 'داخل القرية' : 'خارج القرية'}
                        </div>
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
