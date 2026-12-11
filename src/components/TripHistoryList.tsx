import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  History,
  MapPin,
  Moon,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { ExternalMapLinks } from '@/src/components/ExternalMapLinks';
import { VEHICLE_LABELS } from '@/src/lib/constants';
import type { Order } from '@/src/types/app';

interface TripHistoryListProps {
  role: 'customer' | 'driver';
  orders: Order[];
  isSyncing?: boolean;
  onRefresh: () => void;
}

type HistoryFilter = 'all' | 'completed' | 'cancelled';

export const TripHistoryList: React.FC<TripHistoryListProps> = ({
  role,
  orders,
  isSyncing = false,
  onRefresh,
}) => {
  const [filter, setFilter] = useState<HistoryFilter>('all');

  const sortedOrders = useMemo(
    () =>
      [...orders].sort(
        (a, b) => (b.completedAt ?? b.createdAt) - (a.completedAt ?? a.createdAt)
      ),
    [orders]
  );

  const completedOrders = useMemo(
    () => sortedOrders.filter((o) => o.status === 'completed'),
    [sortedOrders]
  );
  const cancelledOrders = useMemo(
    () => sortedOrders.filter((o) => o.status === 'cancelled'),
    [sortedOrders]
  );

  const filteredOrders = useMemo(() => {
    if (filter === 'completed') return completedOrders;
    if (filter === 'cancelled') return cancelledOrders;
    return sortedOrders;
  }, [filter, sortedOrders, completedOrders, cancelledOrders]);

  const totalCompletedFare = useMemo(
    () =>
      Number(
        completedOrders.reduce((sum, o) => sum + (o.finalPrice || 0), 0).toFixed(2)
      ),
    [completedOrders]
  );

  const totalDriverNet = useMemo(
    () =>
      Number(
        completedOrders.reduce((sum, o) => sum + (o.driverNetAmount || 0), 0).toFixed(2)
      ),
    [completedOrders]
  );

  const totalCommission = useMemo(
    () =>
      Number(
        completedOrders.reduce((sum, o) => sum + (o.commissionAmount || 0), 0).toFixed(2)
      ),
    [completedOrders]
  );

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <History className="h-4 w-4 text-emerald-700" />
            <span>
              {role === 'driver' ? 'سجل رحلات السائق السابقة' : 'سجل رحلاتك السابقة'}
            </span>
          </h3>
          <button
            type="button"
            onClick={onRefresh}
            className="flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-[11px] text-slate-500">الرحلات المكتملة</div>
            <div className="mt-0.5 text-base font-extrabold text-slate-900 tabular-nums">
              {completedOrders.length} رحلة
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-[11px] text-slate-500">
              {role === 'driver' ? 'إجمالي الأجرة المتفق عليها' : 'إجمالي المدفوعات'}
            </div>
            <div className="mt-0.5 text-base font-extrabold text-emerald-800 tabular-nums">
              {totalCompletedFare} ج.م
            </div>
          </div>

          {role === 'driver' ? (
            <div className="col-span-2 sm:col-span-1 rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
              <div className="text-[11px] text-emerald-900">صافي الربح (بعد {totalCommission} ج.م عمولة)</div>
              <div className="mt-0.5 text-base font-extrabold text-emerald-800 tabular-nums">
                {totalDriverNet} ج.م
              </div>
            </div>
          ) : (
            <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[11px] text-slate-500">الطلبات الملغية</div>
              <div className="mt-0.5 text-base font-extrabold text-slate-700 tabular-nums">
                {cancelledOrders.length} طلب
              </div>
            </div>
          )}
        </div>

        {/* Filter Segmented Bar */}
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
          {(
            [
              { id: 'all', label: `الكل (${sortedOrders.length})` },
              { id: 'completed', label: `مكتملة (${completedOrders.length})` },
              { id: 'cancelled', label: `ملغية (${cancelledOrders.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`min-h-[38px] rounded-lg px-2 text-xs font-bold transition tabular-nums ${
                filter === item.id
                  ? 'bg-white text-emerald-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Trip History Cards */}
        {filteredOrders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            لا توجد رحلات سابقة في هذا التصنيف حتى الآن.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredOrders.map((order) => {
              const ts = order.completedAt ?? order.createdAt;
              const dateText = new Date(ts).toLocaleDateString('ar-EG', {
                month: 'short',
                day: 'numeric',
              });
              const timeText = new Date(ts).toLocaleTimeString('ar-EG', {
                hour: '2-digit',
                minute: '2-digit',
              });
              const isCompleted = order.status === 'completed';

              return (
                <div
                  key={order.id}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900 tabular-nums">
                      #{order.id} · {order.serviceType === 'ride' ? 'مشوار ركاب' : 'توصيل طلب'} ·{' '}
                      {VEHICLE_LABELS[order.vehicleType]}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      {isCompleted ? (
                        <span className="flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>مكتملة</span>
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-red-700">
                          <XCircle className="h-3.5 w-3.5" />
                          <span>ملغية</span>
                        </span>
                      )}
                      <span className="text-[11px] font-normal text-slate-400 tabular-nums">
                        · {dateText} {timeText}
                      </span>
                    </div>
                  </div>

                  {/* Route Details */}
                  <div className="rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs space-y-1">
                    <div className="flex items-start gap-1.5 text-slate-800">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                      <span>
                        <strong>الانطلاق:</strong> {order.pickup.label || 'موقع محدد على الخريطة'}
                      </span>
                    </div>
                    <div className="flex items-start gap-1.5 text-slate-800">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span>
                        <strong>الوصول:</strong> {order.dropoff.label || 'وجهة محددة على الخريطة'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-slate-500 tabular-nums">
                      <span>المسافة: {order.distanceKm} كم</span>
                      <span>
                        النطاق: {order.isOutsideVillage ? 'خارج القرية' : 'داخل القرية'}
                      </span>
                      {order.extraStops > 0 && (
                        <span>محطات إضافية: {order.extraStops}</span>
                      )}
                      {order.nightSurchargeApplied && (
                        <span className="flex items-center gap-1 text-amber-700">
                          <Moon className="h-3 w-3" />
                          تعريفة ليلية
                        </span>
                      )}
                    </div>
                    {order.deliveryNotes && (
                      <div className="text-[11px] text-slate-600">
                        <strong>ملاحظات الطلب:</strong> {order.deliveryNotes}
                      </div>
                    )}
                  </div>

                  {/* Pricing Breakdown */}
                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 text-center text-xs tabular-nums">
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
                      </div>
                    </div>
                  </div>

                  {/* Role-specific details */}
                  {role === 'driver' ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 tabular-nums">
                      <span>
                        الراكب: <strong>{order.customerName}</strong> ({order.customerPhone})
                      </span>
                      <span>
                        العمولة: {order.commissionAmount} ج.م · الصافي:{' '}
                        <strong className="text-emerald-800">{order.driverNetAmount} ج.م</strong>
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span>
                        السائق: <strong>{order.driverName || 'لم يُعيّن سائق'}</strong>
                      </span>
                      {order.cashOrderAmount && order.cashOrderAmount > 0 ? (
                        <span className="tabular-nums">
                          قيمة الطلب النقدي: {order.cashOrderAmount} ج.م
                        </span>
                      ) : null}
                    </div>
                  )}

                  <ExternalMapLinks pickup={order.pickup} dropoff={order.dropoff} compact />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
