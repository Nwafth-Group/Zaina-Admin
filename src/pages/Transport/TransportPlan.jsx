import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import axiosInstance from '../../api/axios.js';
import { hasPermission } from '../../utils/permissions.js';
import { format12Hour } from '../../utils/timeFormat.js';

// Local calendar date (not UTC), so the page opens on the right day after midnight.
const todayLocal = () => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

const toMinutes = (hhmm) => {
    if (!hhmm || !hhmm.includes(':')) return null;
    const [h, m] = hhmm.split(':').map(Number);
    return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
};

const addMinutesToHHMM = (hhmm, mins) => {
    const base = toMinutes(hhmm);
    if (base === null) return hhmm;
    const total = (base + mins) % 1440;
    const h = Math.floor(total / 60);
    const m = total % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const ISSUE_TEXT = {
    depot_missing: {
        ar: 'لا توجد نقطة انطلاق بإحداثيات لتكون مقر الشركة. أضف نقطة انطلاق أولاً.',
        en: 'No departure point with coordinates to act as the depot. Add one first.',
    },
    no_active_vehicles: {
        ar: 'لا توجد حافلات نشطة. أضف الحافلات من صفحة المركبات.',
        en: 'No active buses. Add buses on the Vehicles page.',
    },
    team_mixed_points: {
        ar: 'الفريق بلا نقطة تجمّع محددة وأفراده على نقاط مختلفة، فجُمعوا من نقطة الأغلبية. حدّد نقطة التجمّع في بيانات الفريق. الحجز',
        en: 'The team has no gathering point and its members are at different points, so the majority point was used. Set the point on the team. Booking',
    },
    zone_without_vehicle: {
        ar: 'منطقة فيها حجوزات اليوم وليس لها حافلة. خصّص لها حافلة من صفحة المركبات أو انقل العاملات يدوياً. المنطقة:',
        en: 'A zone has bookings today but no bus. Give it a bus on the Vehicles page or place the workers by hand. Zone:',
    },
    worker_in_two_zones: {
        ar: 'عاملة لها حجوزات في منطقتين في اليوم نفسه، والحافلات لا تنتقل بين المناطق. راجع تنقّلها يدوياً:',
        en: 'A worker is booked in two zones on the same day, and buses do not cross zones. Check her transport by hand:',
    },
    booking_without_workers: { ar: 'حجز بلا عاملين معيّنين', en: 'Booking has no assigned workers' },
    booking_missing_location: { ar: 'حجز بلا موقع على الخريطة', en: 'Booking address has no coordinates' },
    booking_invalid_time: { ar: 'حجز بوقت بدء أو انتهاء غير صالح', en: 'Booking has an invalid start or end time' },
};

const REASON_TEXT = {
    no_capacity: { ar: 'لا توجد حافلة تصل في الوقت المطلوب', en: 'No bus can make it in time' },
    gender_separation: { ar: 'مرفوض بسبب فصل الجنسين: الحافلة المتاحة تقلّ جنساً آخر', en: 'Rejected due to gender separation: available bus carries the other gender' },
    too_late: { ar: 'الوقت المتبقي لا يكفي للوصول', en: 'Not enough time left to get there' },
    no_vehicle_in_zone: { ar: 'لا توجد حافلة مخصصة لمنطقة العميل', en: 'No bus is assigned to the customer’s zone' },
};

const LEG_TEXT = {
    outbound: { ar: 'ذهاب إلى العميل', en: 'To customer' },
    transfer: { ar: 'تنقّل إلى عميل آخر', en: 'Transfer to next customer' },
    return: { ar: 'عودة إلى المقر', en: 'Back to depot' },
};

const MANUAL_REASON = {
    does_not_fit: { ar: 'لا يمكن وضع العامل على هذه الحافلة ضمن المهلة المحددة. جرّب مهلة أطول أو حافلة أخرى.', en: 'The worker does not fit on this bus within the allowed delay. Try a longer delay or another bus.' },
    gender_separation: { ar: 'مرفوض بسبب الجنس: هذه الحافلة تقلّ ركاباً من الجنس الآخر ولا يمكن خلط الرجال والنساء في نفس الرحلة.', en: 'Rejected due to gender separation: this bus carries passengers of the other gender and cannot be mixed.' },
    others_lose_transport: { ar: 'مرفوض: هذا التعديل يُبقي عاملين آخرين بلا حافلة.', en: 'Refused: this change would leave other workers without a bus.' },
    leg_not_found: { ar: 'هذا المشوار لم يعد موجوداً. حدّث الصفحة.', en: 'This leg no longer exists. Refresh the page.' },
};

const TRIP_STATUS = {
    planned: { ar: 'مخططة', en: 'Planned', className: 'bg-gray-100 text-gray-600 border-gray-200' },
    frozen: { ar: 'مثبتة للسائق', en: 'Confirmed', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
    in_progress: { ar: 'جارية الآن', en: 'In progress', className: 'bg-amber-50 text-amber-700 border-amber-200' },
    completed: { ar: 'منتهية', en: 'Completed', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};

export default function TransportPlan() {
    const { i18n } = useTranslation('common');
    const isArabic = i18n.language?.startsWith('ar');
    const lang = isArabic ? 'ar' : 'en';
    const queryClient = useQueryClient();
    const canEdit = hasPermission('transport_dispatch.edit');

    const [selectedDate, setSelectedDate] = useState(todayLocal);

    const { data: response, isLoading, isError, error } = useQuery({
        queryKey: ['transport-plan', selectedDate],
        queryFn: async () => (await axiosInstance.get(`/admin/transport-plan?service_date=${selectedDate}`)).data,
        refetchInterval: 60000,
    });

    const replanMutation = useMutation({
        mutationFn: async () => (await axiosInstance.post('/admin/transport-plan/replan', { service_date: selectedDate })).data,
        onSuccess: (res) => {
            queryClient.setQueryData(['transport-plan', selectedDate], res);
            toast.success(isArabic ? 'تم تحديث خطة النقل' : 'Transport plan updated');
        },
        onError: (err) => {
            toast.error(err.response?.data?.message || (isArabic ? 'تعذر تحديث الخطة' : 'Could not update the plan'));
        },
    });

    // Manual change dialog: { leg } while open
    const [manual, setManual] = useState(null);
    const [manualForm, setManualForm] = useState({ mode: 'vehicle', vehicle_id: '', allow_minutes: 0 });
    const [preview, setPreview] = useState(null);

    const openManual = (leg) => {
        setManual({ leg });
        setManualForm({ mode: leg.manual_mode || 'vehicle', vehicle_id: leg.vehicle_id ? String(leg.vehicle_id) : '', allow_minutes: leg.allow_minutes || 0 });
        setPreview(null);
    };

    const manualPayload = () => ({
        service_date: selectedDate,
        leg_key: manual.leg.leg_key,
        mode: manualForm.mode,
        vehicle_id: manualForm.mode === 'vehicle' ? Number(manualForm.vehicle_id) : null,
        allow_minutes: manualForm.mode === 'vehicle' ? Number(manualForm.allow_minutes) : 0,
    });

    const previewMutation = useMutation({
        mutationFn: async () => (await axiosInstance.post('/admin/transport-plan/manual/preview', manualPayload())).data,
        onSuccess: (res) => setPreview(res.data),
        onError: (err) => toast.error(err.response?.data?.message || (isArabic ? 'تعذر الفحص' : 'Check failed')),
    });

    const saveManualMutation = useMutation({
        mutationFn: async () => (await axiosInstance.post('/admin/transport-plan/manual', manualPayload())).data,
        onSuccess: (res) => {
            queryClient.setQueryData(['transport-plan', selectedDate], res);
            toast.success(res.message || (isArabic ? 'تم الحفظ' : 'Saved'));
            setManual(null);
        },
        onError: (err) => {
            if (err.response?.data?.data) setPreview(err.response.data.data);
            toast.error(err.response?.data?.message || (isArabic ? 'تعذر الحفظ' : 'Could not save'));
        },
    });

    const removeManualMutation = useMutation({
        mutationFn: async (leg) => (await axiosInstance.delete('/admin/transport-plan/manual', { data: { service_date: selectedDate, leg_key: leg.leg_key } })).data,
        onSuccess: (res) => {
            queryClient.setQueryData(['transport-plan', selectedDate], res);
            toast.success(res.message || (isArabic ? 'أُعيد للتخطيط الآلي' : 'Returned to automatic planning'));
            setManual(null);
        },
        onError: (err) => toast.error(err.response?.data?.message || (isArabic ? 'تعذر الإلغاء' : 'Could not undo')),
    });

    const plan = response?.data;

    // Booking window and lock time, set by the owner.
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [settingsForm, setSettingsForm] = useState({ booking_min_lead_hours: 24, plan_lock_time: '18:00' });
    const openSettings = () => {
        setSettingsForm({
            booking_min_lead_hours: plan?.settings?.booking_min_lead_hours ?? 24,
            plan_lock_time: plan?.settings?.plan_lock_time ?? '18:00',
        });
        setSettingsOpen(true);
    };
    const saveSettingsMutation = useMutation({
        mutationFn: async () => (await axiosInstance.put('/admin/transport-plan/settings', {
            booking_min_lead_hours: Number(settingsForm.booking_min_lead_hours),
            plan_lock_time: settingsForm.plan_lock_time,
        })).data,
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: ['transport-plan'] });
            toast.success(res.message || (isArabic ? 'تم الحفظ' : 'Saved'));
            setSettingsOpen(false);
        },
        onError: (err) => toast.error(err.response?.data?.message || (isArabic ? 'تعذر الحفظ' : 'Could not save')),
    });

    const [downloading, setDownloading] = useState(null);
    const downloadSheet = async (kind) => {
        setDownloading(kind);
        try {
            const res = await axiosInstance.get(`/admin/transport-plan/export/${kind}?service_date=${selectedDate}`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/vnd.ms-excel' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = `transport_${kind}_${selectedDate}.xls`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch {
            toast.error(isArabic ? 'تعذر تنزيل الملف' : 'Could not download the file');
        } finally {
            setDownloading(null);
        }
    };
    const lockLabel = plan?.locks_at
        ? new Date(plan.locks_at).toLocaleString(isArabic ? 'ar-EG' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })
        : '';
    const summary = plan?.summary || {};
    const vehicles = plan?.vehicles || [];
    const unserved = plan?.unserved || [];
    const external = plan?.external || [];
    const issues = plan?.issues || [];
    const rules = plan?.rules || {};
    const time = (value) => format12Hour(value, isArabic);

    const cards = [
        { label: isArabic ? 'العاملون اليوم' : 'Workers today', value: summary.workers ?? 0 },
        { label: isArabic ? 'الرحلات' : 'Trips', value: summary.trips ?? 0, hint: `${summary.vehicles_used ?? 0} / ${summary.vehicles_available ?? 0} ${isArabic ? 'حافلة مستخدمة' : 'buses used'}` },
        { label: isArabic ? 'أقصى انتظار بعد العمل' : 'Longest wait after work', value: `${summary.max_wait_minutes ?? 0} ${isArabic ? 'د' : 'min'}`, hint: `${isArabic ? 'المتوسط' : 'Average'} ${summary.average_wait_minutes ?? 0} ${isArabic ? 'د' : 'min'}` },
        { label: isArabic ? 'بلا وسيلة نقل' : 'Without transport', value: summary.legs_unserved ?? 0, alert: (summary.legs_unserved ?? 0) > 0 },
    ];

    const renderPerson = (leg) => (
        <li key={leg.leg_id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            {leg.worker_id ? (
                <Link to={`/admin/workers/${leg.worker_id}`} className="font-bold text-gray-900 hover:text-[#E91E63] hover:underline transition">
                    {leg.worker_name || '—'}
                </Link>
            ) : (
                <span className="font-bold text-gray-900">{leg.worker_name || '—'}</span>
            )}
            {leg.booking_ref && (
                leg.booking_id ? (
                    <Link to={`/admin/bookings/${leg.booking_id}`} className="text-gray-500 hover:text-[#E91E63] hover:underline font-mono transition" dir="ltr">
                        {leg.booking_ref}
                    </Link>
                ) : (
                    <span className="text-gray-400" dir="ltr">{leg.booking_ref}</span>
                )
            )}
            {leg.booked_start && leg.service_start && leg.type !== 'return' && leg.service_start !== leg.booked_start && (
                <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-semibold">
                    {isArabic ? `وصول مرن: تبدأ الخدمة ${time(leg.service_start)} بدل ${time(leg.booked_start)}` : `Flexible: starts ${time(leg.service_start)} instead of ${time(leg.booked_start)}`}
                </span>
            )}
            {leg.type === 'transfer' && (
                <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">{LEG_TEXT.transfer[lang]}</span>
            )}
            {leg.manual_mode === 'vehicle' && (
                <span className="px-1.5 py-0.5 rounded bg-fuchsia-50 text-fuchsia-700 font-semibold">
                    {isArabic ? 'مثبّت يدوياً' : 'Placed by hand'}{leg.allow_minutes > 0 ? ` (+${leg.allow_minutes} ${isArabic ? 'د' : 'min'})` : ''}
                </span>
            )}
            {leg.wait_minutes > 0 && (
                <span className={`font-semibold ${leg.wait_minutes > (rules.target_wait_minutes ?? 15) ? 'text-amber-600' : 'text-gray-500'}`}>
                    {isArabic ? `انتظار ${leg.wait_minutes} د` : `waits ${leg.wait_minutes} min`}
                </span>
            )}
            {canEdit && (
                <button type="button" onClick={() => openManual(leg)} className="text-[#E91E63] font-bold hover:underline cursor-pointer">
                    {isArabic ? 'تعديل' : 'Change'}
                </button>
            )}
        </li>
    );

    return (
        <div className="space-y-6 font-main w-full">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                <div>
                    <h1 className="text-xl font-black text-gray-900 tracking-tight">
                        {isArabic ? 'خطة النقل الآلية' : 'Automatic Transport Plan'}
                    </h1>
                    <p className="text-xs text-gray-500 mt-1 max-w-2xl">
                        {isArabic
                            ? 'النظام يوزّع العاملين على الحافلات ويرتّب المحطات تلقائياً من الحجوزات، ويحدّث الخطة عند كل تغيير.'
                            : 'The system seats workers on buses and orders the stops from the bookings, and updates the plan on every change.'}
                    </p>
                </div>
                <div className="flex items-end gap-2">
                    <div>
                        <label className="block text-[11px] font-bold text-gray-600 mb-1">{isArabic ? 'تاريخ الخدمة' : 'Service date'}</label>
                        <input
                            type="date"
                            value={selectedDate}
                            onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                            className="border border-gray-200 rounded-lg px-3 py-2 text-xs focus:ring-1 focus:ring-[#E91E63] focus:border-[#E91E63] outline-none font-medium bg-white"
                        />
                    </div>
                    {canEdit && (
                        <button
                            type="button"
                            onClick={() => replanMutation.mutate()}
                            disabled={replanMutation.isPending}
                            className="bg-[#E91E63] text-white px-4 py-2 rounded-lg text-xs font-bold hover:bg-[#D81B60] transition disabled:opacity-60 cursor-pointer"
                        >
                            {replanMutation.isPending ? (isArabic ? 'جارٍ التحديث…' : 'Updating…') : (isArabic ? 'تحديث الخطة الآن' : 'Update plan now')}
                        </button>
                    )}
                    <Link to="/vehicles" className="px-4 py-2 rounded-lg text-xs font-bold border border-gray-200 bg-white text-gray-700 hover:border-gray-300 transition">
                        {isArabic ? 'المركبات' : 'Vehicles'}
                    </Link>
                </div>
            </div>

            {isLoading && <div className="p-10 text-center text-sm text-gray-500">{isArabic ? 'جارٍ تجهيز الخطة…' : 'Preparing the plan…'}</div>}
            {isError && <div className="p-6 text-rose-600 font-bold text-sm">{error.response?.data?.message || error.message}</div>}

            {plan && (
                <>
                    <div className={`rounded-2xl border p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 ${plan.is_locked ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-gray-200'}`}>
                        <div className="text-xs">
                            <p className={`font-black text-sm ${plan.is_locked ? 'text-emerald-800' : 'text-gray-900'}`}>
                                {plan.is_locked
                                    ? (isArabic ? 'الخطة مقفلة' : 'Plan locked')
                                    : (isArabic ? 'الخطة ما زالت مفتوحة' : 'Plan still open')}
                            </p>
                            <p className="text-gray-600 mt-1">
                                {plan.is_locked
                                    ? (isArabic
                                        ? `أُقفلت ${lockLabel}. لا أحد يُنقل من حافلته، وأي حجز جديد يُضاف حول الخطة فقط.`
                                        : `Locked ${lockLabel}. Nobody changes bus; a new booking is only added around the plan.`)
                                    : (isArabic
                                        ? `تُقفل ${lockLabel}، وبعدها تُرسل الكشوف للسائقين والعاملين.`
                                        : `Locks ${lockLabel}; the sheets are sent to drivers and workers after that.`)}
                            </p>
                            <p className="text-gray-500 mt-1">
                                {isArabic
                                    ? `حجز العميل قبل الموعد بـ ${plan.settings?.booking_min_lead_hours ?? 24} ساعة على الأقل.`
                                    : `Customers book at least ${plan.settings?.booking_min_lead_hours ?? 24} hours ahead.`}
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <button type="button" onClick={() => downloadSheet('drivers')} disabled={downloading !== null} className="px-3 py-2 rounded-lg text-xs font-bold border border-gray-200 bg-white text-gray-700 hover:border-gray-300 disabled:opacity-60 cursor-pointer">
                                {downloading === 'drivers' ? (isArabic ? 'جارٍ التنزيل…' : 'Downloading…') : (isArabic ? 'كشف السائقين (Excel)' : 'Drivers sheet (Excel)')}
                            </button>
                            <button type="button" onClick={() => downloadSheet('workers')} disabled={downloading !== null} className="px-3 py-2 rounded-lg text-xs font-bold border border-gray-200 bg-white text-gray-700 hover:border-gray-300 disabled:opacity-60 cursor-pointer">
                                {downloading === 'workers' ? (isArabic ? 'جارٍ التنزيل…' : 'Downloading…') : (isArabic ? 'كشف العاملين (Excel)' : 'Workers sheet (Excel)')}
                            </button>
                            {canEdit && (
                                <button type="button" onClick={openSettings} className="px-3 py-2 rounded-lg text-xs font-bold text-[#E91E63] border border-[#E91E63]/30 bg-white hover:bg-rose-50 cursor-pointer">
                                    {isArabic ? 'مواعيد الحجز والإقفال' : 'Booking & lock times'}
                                </button>
                            )}
                        </div>
                    </div>

                    {settingsOpen && (
                        <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-[11px] font-bold text-gray-600 mb-1">
                                        {isArabic ? 'أقل مدة بين الحجز وبداية الموعد (ساعات)' : 'Minimum hours between booking and start'}
                                    </label>
                                    <input
                                        type="number"
                                        min="0"
                                        max="168"
                                        value={settingsForm.booking_min_lead_hours}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, booking_min_lead_hours: e.target.value })}
                                        className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:ring-1 focus:ring-[#E91E63] focus:border-[#E91E63]"
                                    />
                                    <p className="text-[11px] text-gray-400 mt-1">{isArabic ? 'صفر يلغي الشرط. لا يُطبَّق على الحجوزات التي يدخلها الأدمن.' : '0 turns it off. Not applied to bookings entered by an admin.'}</p>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-gray-600 mb-1">
                                        {isArabic ? 'ساعة إقفال خطة اليوم التالي' : 'Lock time for the next day’s plan'}
                                    </label>
                                    <input
                                        type="time"
                                        value={settingsForm.plan_lock_time}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, plan_lock_time: e.target.value })}
                                        className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs outline-none focus:ring-1 focus:ring-[#E91E63] focus:border-[#E91E63]"
                                    />
                                    <p className="text-[11px] text-gray-400 mt-1">{isArabic ? 'فتح حجوزات اليوم نفسه وساعة إغلاقها يُضبطان من قواعد كل خدمة.' : 'Same-day booking and its closing hour are set in each service’s rules.'}</p>
                                </div>
                            </div>
                            <div className="flex justify-end gap-2">
                                <button type="button" onClick={() => setSettingsOpen(false)} className="px-3 py-2 rounded-lg text-xs font-bold border border-gray-200 text-gray-700 cursor-pointer">{isArabic ? 'إلغاء' : 'Cancel'}</button>
                                <button type="button" onClick={() => saveSettingsMutation.mutate()} disabled={saveSettingsMutation.isPending || !settingsForm.plan_lock_time} className="bg-[#E91E63] text-white px-4 py-2 rounded-lg text-xs font-bold hover:bg-[#D81B60] disabled:opacity-60 cursor-pointer">
                                    {isArabic ? 'حفظ' : 'Save'}
                                </button>
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        {cards.map((card) => (
                            <div key={card.label} className={`bg-white p-4 rounded-2xl border shadow-sm ${card.alert ? 'border-rose-300' : 'border-gray-200'}`}>
                                <p className="text-xs font-bold text-gray-500">{card.label}</p>
                                <p className={`text-2xl font-black mt-1 ${card.alert ? 'text-rose-600' : 'text-gray-900'}`}>{card.value}</p>
                                {card.hint && <p className="text-[11px] font-semibold text-gray-400 mt-0.5">{card.hint}</p>}
                            </div>
                        ))}
                    </div>

                    {(issues.length > 0 || unserved.length > 0) && (
                        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 space-y-3">
                            <h2 className="text-sm font-black text-rose-800">
                                {isArabic ? 'يحتاج إلى تدخّل' : 'Needs attention'}
                            </h2>
                            {issues.length > 0 && (
                                <ul className="space-y-1 text-xs text-rose-900">
                                    {issues.map((issue, index) => (
                                        <li key={`${issue.code}-${index}`}>
                                            • {ISSUE_TEXT[issue.code]?.[lang] || issue.code}
                                            {issue.booking_ref && <span className="font-bold" dir="ltr"> {issue.booking_ref}</span>}
                                            {(issue.zone_name || issue.worker_name) && <span className="font-bold"> {issue.zone_name || issue.worker_name}</span>}
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {unserved.length > 0 && (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-xs text-start">
                                        <thead>
                                            <tr className="text-rose-800 font-bold">
                                                <th className="py-1.5 pe-3 text-start">{isArabic ? 'العامل' : 'Worker'}</th>
                                                <th className="py-1.5 pe-3 text-start">{isArabic ? 'المشوار' : 'Leg'}</th>
                                                <th className="py-1.5 pe-3 text-start">{isArabic ? 'الحجز' : 'Booking'}</th>
                                                <th className="py-1.5 pe-3 text-start">{isArabic ? 'وقت الالتقاط المطلوب' : 'Pickup needed'}</th>
                                                <th className="py-1.5 pe-3 text-start">{isArabic ? 'السبب' : 'Reason'}</th>
                                                <th className="py-1.5" />
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {unserved.map((leg) => (
                                                <tr key={leg.leg_id} className="border-t border-rose-200 text-rose-950">
                                                    <td className="py-1.5 pe-3 font-bold">
                                                        {leg.worker_id ? (
                                                            <Link to={`/admin/workers/${leg.worker_id}`} className="hover:text-[#E91E63] hover:underline transition">
                                                                {leg.worker_name || '—'}
                                                            </Link>
                                                        ) : (leg.worker_name || '—')}{' '}
                                                        <span className="font-normal text-rose-700" dir="ltr">{leg.worker_phone}</span>
                                                    </td>
                                                    <td className="py-1.5 pe-3">{LEG_TEXT[leg.type]?.[lang] || leg.type}</td>
                                                    <td className="py-1.5 pe-3" dir="ltr">
                                                        {leg.booking_ref && leg.booking_id ? (
                                                            <Link to={`/admin/bookings/${leg.booking_id}`} className="hover:text-[#E91E63] hover:underline font-mono transition">
                                                                {leg.booking_ref}
                                                            </Link>
                                                        ) : (leg.booking_ref || '—')}
                                                    </td>
                                                    <td className="py-1.5 pe-3">{time(leg.pickup_earliest)} – {time(leg.pickup_latest)}</td>
                                                    <td className="py-1.5 pe-3">{REASON_TEXT[leg.reason]?.[lang] || leg.reason}</td>
                                                    <td className="py-1.5 text-end whitespace-nowrap">
                                                        {canEdit && (
                                                            <button type="button" onClick={() => openManual(leg)} className="bg-rose-700 text-white px-3 py-1 rounded-lg font-bold hover:bg-rose-800 cursor-pointer">
                                                                {isArabic ? 'حلّ يدوي' : 'Resolve'}
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}

                    {vehicles.length === 0 && issues.length === 0 && (
                        <div className="bg-white border border-gray-200 rounded-2xl p-8 text-center text-sm text-gray-500">
                            {isArabic ? 'لا توجد حافلات نشطة بعد.' : 'No active buses yet.'}
                        </div>
                    )}

                    <div className="space-y-4">
                        {vehicles.map((vehicle) => (
                            <section key={vehicle.id} className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
                                <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-gray-50 border-b border-gray-200">
                                    <div>
                                        <h2 className="text-sm font-black text-gray-900">
                                            <Link to="/admin/vehicles" className="hover:text-[#E91E63] hover:underline transition">
                                                {vehicle.name}
                                            </Link>
                                            {vehicle.plate && <span className="ms-2 text-xs font-semibold text-gray-500" dir="ltr">· {vehicle.plate}</span>}
                                            {vehicle.zone && (
                                                <Link to={`/admin/service-zones/${vehicle.zone.id}/edit`} className="ms-2 px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 hover:bg-sky-100 text-[11px] font-bold transition">
                                                    {vehicle.zone.name}
                                                </Link>
                                            )}
                                        </h2>
                                        <p className="text-[11px] text-gray-500 mt-0.5">
                                            {vehicle.capacity} {isArabic ? 'مقعداً' : 'seats'} ·{' '}
                                            {vehicle.driver
                                                ? <>{isArabic ? 'السائق' : 'Driver'}: <Link to={`/admin/drivers/${vehicle.driver.id}/edit`} className="font-bold text-gray-800 hover:text-[#E91E63] hover:underline transition">{vehicle.driver.name}</Link> <span dir="ltr">{vehicle.driver.mobile}</span></>
                                                : <span className="text-amber-600 font-bold">{isArabic ? 'بلا سائق معيّن' : 'No driver assigned'}</span>}
                                        </p>
                                    </div>
                                    <span className="text-xs font-bold text-gray-500">
                                        {vehicle.trips.length} {isArabic ? 'رحلات' : 'trips'}
                                    </span>
                                </header>

                                {vehicle.trips.length === 0 ? (
                                    <p className="px-4 py-5 text-xs text-gray-400">{isArabic ? 'لا رحلات لهذه الحافلة في هذا اليوم.' : 'No trips for this bus on this day.'}</p>
                                ) : (
                                    <div className="divide-y divide-gray-100">
                                        {vehicle.trips.map((trip) => {
                                            const status = TRIP_STATUS[trip.status] || TRIP_STATUS.planned;
                                            return (
                                                <article key={trip.id} className="px-4 py-3">
                                                    <div className="flex flex-wrap items-center gap-2 mb-2">
                                                        <h3 className="text-xs font-black text-gray-900">
                                                            {isArabic ? `الرحلة ${trip.sequence}` : `Trip ${trip.sequence}`} · {time(trip.planned_start_time)} – {time(trip.planned_end_time)}
                                                        </h3>
                                                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${status.className}`}>{status[lang]}</span>
                                                        <span className="text-[11px] text-gray-500 font-semibold">
                                                            {isArabic ? `أقصى حمولة ${trip.max_load} من ${vehicle.capacity}` : `Peak load ${trip.max_load} of ${vehicle.capacity}`} · {trip.drive_minutes} {isArabic ? 'د قيادة' : 'min driving'}
                                                            {trip.below_minimum && (
                                                                <span className="ms-2 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-bold">
                                                                    {isArabic ? `أقل من الحد الأدنى (${rules.min_passengers} ركاب)` : `Below the minimum (${rules.min_passengers} passengers)`}
                                                                </span>
                                                            )}
                                                        </span>
                                                    </div>
                                                    <ol className="space-y-3">
                                                        {trip.stops.map((stop) => (
                                                            <li key={stop.id} className="grid grid-cols-[5.5rem_1fr] gap-4 text-xs items-start">
                                                                <span className="font-black text-gray-900 tabular-nums pt-0.5">{time(stop.planned_arrival_time)}</span>
                                                                <div className="min-w-0 space-y-1.5">
                                                                    <p className="font-bold text-gray-800">
                                                                        {stop.location_type === 'depot'
                                                                            ? `${isArabic ? 'المقر' : 'Depot'}${stop.label ? ` · ${stop.label}` : ''}`
                                                                            : stop.location_type === 'point'
                                                                                ? `${isArabic ? 'نقطة تجمّع' : 'Gathering point'}${stop.label ? ` · ${stop.label}` : ''}`
                                                                                : (stop.dropoffs[0]?.customer_name || stop.pickups[0]?.customer_name || (isArabic ? 'عميل' : 'Customer'))}
                                                                        {(() => {
                                                                            const hasActivity = (stop.pickups?.length > 0) || (stop.dropoffs?.length > 0);
                                                                            const arrMin = toMinutes(stop.planned_arrival_time);
                                                                            const depMin = toMinutes(stop.planned_departure_time);
                                                                            const stopServiceMin = Number(rules.stop_service_minutes ?? 3);
                                                                            if (!hasActivity && stop.planned_departure_time === stop.planned_arrival_time) {
                                                                                return null;
                                                                            }
                                                                            const waitDiff = (arrMin !== null && depMin !== null && depMin > arrMin) ? (depMin - arrMin) : 0;
                                                                            const totalStopMin = waitDiff + (hasActivity ? stopServiceMin : 0);
                                                                            const effectiveDep = waitDiff > 0
                                                                                ? stop.planned_departure_time
                                                                                : addMinutesToHHMM(stop.planned_arrival_time, stopServiceMin);
                                                                            return (
                                                                                <span className="ms-2 inline-flex items-center gap-1 font-semibold text-gray-500">
                                                                                    <span>{isArabic ? `توقف ${totalStopMin} د` : `${totalStopMin} min stop`}</span>
                                                                                    <span>·</span>
                                                                                    <span>{isArabic ? `المغادرة ${time(effectiveDep)}` : `leaves ${time(effectiveDep)}`}</span>
                                                                                </span>
                                                                            );
                                                                        })()}
                                                                    </p>
                                                                    {stop.location_type === 'customer' && stop.label && (
                                                                        <p className="text-[11px] text-gray-500 truncate">{stop.label}</p>
                                                                    )}
                                                                    {stop.dropoffs.length > 0 && (
                                                                        <div className="mt-2 ps-2.5 border-s-2 border-emerald-200">
                                                                            <p className="text-[11px] font-bold text-emerald-700 mb-1">{isArabic ? `ينزل (${stop.dropoffs.length})` : `Getting off (${stop.dropoffs.length})`}</p>
                                                                            <ul className="space-y-1">{stop.dropoffs.map(renderPerson)}</ul>
                                                                        </div>
                                                                    )}
                                                                    {stop.pickups.length > 0 && (
                                                                        <div className="mt-2 ps-2.5 border-s-2 border-indigo-200">
                                                                            <p className="text-[11px] font-bold text-indigo-700 mb-1">{isArabic ? `يصعد (${stop.pickups.length})` : `Boarding (${stop.pickups.length})`}</p>
                                                                            <ul className="space-y-1">{stop.pickups.map(renderPerson)}</ul>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </li>
                                                        ))}
                                                    </ol>
                                                </article>
                                            );
                                        })}
                                    </div>
                                )}
                            </section>
                        ))}
                    </div>

                    {external.length > 0 && (
                        <section className="bg-white border border-gray-200 rounded-2xl p-4">
                            <h2 className="text-sm font-black text-gray-900 mb-2">
                                {isArabic ? `مشاوير رُتّبت خارج الحافلات (${external.length})` : `Arranged outside the buses (${external.length})`}
                            </h2>
                            <ul className="space-y-1 text-xs">
                                {external.map((leg) => (
                                    <li key={leg.leg_key} className="flex flex-wrap items-center gap-x-2">
                                        {leg.worker_id ? (
                                            <Link to={`/admin/workers/${leg.worker_id}`} className="font-bold text-gray-900 hover:text-[#E91E63] hover:underline transition">
                                                {leg.worker_name || '—'}
                                            </Link>
                                        ) : (
                                            <span className="font-bold text-gray-900">{leg.worker_name || '—'}</span>
                                        )}
                                        <span className="text-gray-500">{LEG_TEXT[leg.type]?.[lang] || leg.type}</span>
                                        {leg.booking_ref && (
                                            leg.booking_id ? (
                                                <Link to={`/admin/bookings/${leg.booking_id}`} className="text-gray-500 hover:text-[#E91E63] hover:underline font-mono transition" dir="ltr">
                                                    {leg.booking_ref}
                                                </Link>
                                            ) : (
                                                <span className="text-gray-400" dir="ltr">{leg.booking_ref}</span>
                                            )
                                        )}
                                        {canEdit && (
                                            <button type="button" onClick={() => removeManualMutation.mutate(leg)} disabled={removeManualMutation.isPending} className="text-[#E91E63] font-bold hover:underline cursor-pointer">
                                                {isArabic ? 'إعادة للتخطيط الآلي' : 'Return to automatic'}
                                            </button>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {plan.generated_at && (
                        <p className="text-[11px] text-gray-400">
                            {isArabic ? 'آخر تحديث للخطة: ' : 'Plan last updated: '}
                            {new Date(plan.generated_at).toLocaleString(isArabic ? 'ar-EG' : 'en-GB')}
                        </p>
                    )}
                </>
            )}

            {manual && (
                <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4" onClick={() => setManual(null)}>
                    <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-lg overflow-hidden text-xs">
                        <div className="flex items-start justify-between gap-3 px-6 py-4 bg-gray-50/80 border-b border-gray-100">
                            <div>
                                <h2 className="text-base font-black text-gray-900">{isArabic ? 'تعديل يدوي للمشوار' : 'Manual change'}</h2>
                                <p className="text-xs text-gray-500 mt-1 flex flex-wrap items-center gap-x-1.5">
                                    <span className="font-bold text-gray-800">{manual.leg.worker_name}</span>
                                    <span>·</span>
                                    <span className="px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-700 font-semibold text-[11px]">{LEG_TEXT[manual.leg.type]?.[lang]}</span>
                                    {manual.leg.booking_ref && <span className="text-gray-400 font-mono" dir="ltr">{manual.leg.booking_ref}</span>}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setManual(null)}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-200/60 transition cursor-pointer text-base font-bold"
                                aria-label={isArabic ? 'إغلاق' : 'Close'}
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-6 space-y-5">
                            <div className="grid grid-cols-2 gap-1.5 bg-gray-100 p-1 rounded-xl">
                                {[['vehicle', isArabic ? 'وضعه على حافلة' : 'Place on a bus'], ['external', isArabic ? 'رُتّب خارج الحافلات' : 'Arranged outside the buses']].map(([value, label]) => (
                                    <button
                                        key={value}
                                        type="button"
                                        onClick={() => { setManualForm({ ...manualForm, mode: value }); setPreview(null); }}
                                        className={`px-3 py-2.5 rounded-lg font-bold transition cursor-pointer ${manualForm.mode === value ? 'bg-[#E91E63] text-white shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>

                            {manualForm.mode === 'vehicle' ? (
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-700 mb-1.5">{isArabic ? 'الحافلة' : 'Bus'}</label>
                                        <select
                                            value={manualForm.vehicle_id}
                                            onChange={(e) => { setManualForm({ ...manualForm, vehicle_id: e.target.value }); setPreview(null); }}
                                            className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-gray-800 bg-white outline-none transition focus:border-[#E91E63] focus:ring-2 focus:ring-[#E91E63]/15"
                                        >
                                            <option value="">-- {isArabic ? 'اختر الحافلة' : 'Choose bus'} --</option>
                                            {(() => {
                                                const active = vehicles.filter((v) => v.status === 'active');
                                                const legZoneId = manual.leg?.zone_id ?? vehicles.find((v) => String(v.id) === String(manual.leg?.vehicle_id))?.zone?.id ?? null;
                                                const isPreferred = (v) => (v.trips?.length || 0) === 0 || !v.zone || (legZoneId !== null && v.zone?.id === legZoneId);
                                                const preferred = active.filter(isPreferred);
                                                const others = active.filter((v) => !isPreferred(v));
                                                const label = (v) => {
                                                    const zoneText = v.zone?.name || (isArabic ? 'كل المناطق' : 'All zones');
                                                    const loadText = (v.trips?.length || 0) === 0
                                                        ? (isArabic ? 'فارغة' : 'empty')
                                                        : `${v.trips.length} ${isArabic ? 'رحلات' : 'trips'}`;
                                                    return `${v.name} (${zoneText} · ${loadText})`;
                                                };
                                                return (
                                                    <>
                                                        {preferred.length > 0 && (
                                                            <optgroup label={isArabic ? 'حافلات المنطقة أو الفارغة' : 'Zone or empty buses'}>
                                                                {preferred.map((v) => <option key={v.id} value={v.id}>{label(v)}</option>)}
                                                            </optgroup>
                                                        )}
                                                        {others.length > 0 && (
                                                            <optgroup label={isArabic ? 'حافلات مناطق أخرى (إعارة)' : 'Other zones (lend)'}>
                                                                {others.map((v) => <option key={v.id} value={v.id}>{label(v)}</option>)}
                                                            </optgroup>
                                                        )}
                                                    </>
                                                );
                                            })()}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-700 mb-1.5">{isArabic ? 'تأخير مقبول' : 'Accepted delay'}</label>
                                        <select
                                            value={manualForm.allow_minutes}
                                            onChange={(e) => { setManualForm({ ...manualForm, allow_minutes: e.target.value }); setPreview(null); }}
                                            className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-gray-800 bg-white outline-none transition focus:border-[#E91E63] focus:ring-2 focus:ring-[#E91E63]/15"
                                        >
                                            {[0, 15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m === 0 ? (isArabic ? 'بلا تأخير' : 'None') : `${m} ${isArabic ? 'دقيقة' : 'min'}`}</option>)}
                                        </select>
                                        <p className="text-[11px] text-gray-400 mt-1">
                                            {isArabic ? 'يُسمح به فقط عند الحاجة لإدراج المشوار دون التأثير على الآخرين.' : 'Used only when needed to fit the leg without displacing others.'}
                                        </p>
                                    </div>
                                </div>
                            ) : (
                                <p className="text-gray-600 bg-gray-50 border border-gray-200 rounded-xl p-4 leading-relaxed">
                                    {isArabic
                                        ? 'يُستبعد هذا المشوار من الحافلات ومن التنبيهات (تاكسي أو وسيلة خاصة). باقي الخطة لا يتغير.'
                                        : 'This leg leaves the buses and the alerts (taxi or own transport). The rest of the plan does not change.'}
                                </p>
                            )}

                            {preview && (
                                <div className={`rounded-xl p-4 border space-y-1.5 ${preview.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
                                    {preview.ok ? (
                                        <>
                                            <p className="font-bold text-xs">{isArabic ? 'يمكن تنفيذه، ولا يفقد أي عامل آخر حافلته.' : 'This works, and nobody else loses their bus.'}</p>
                                            {preview.legs?.length > 1 && <p className="text-[11px]">{isArabic ? `يُطبَّق على كامل الفريق (${preview.legs.length} أفراد).` : `Applies to the whole team (${preview.legs.length} members).`}</p>}
                                            {preview.legs?.[0]?.planned_pickup_time && (
                                                <p className="text-[11px] font-semibold">
                                                    {isArabic ? 'الالتقاط' : 'Pickup'}: <span className="font-black">{time(preview.legs[0].planned_pickup_time)}</span> · {isArabic ? 'الوصول' : 'Arrival'}: <span className="font-black">{time(preview.legs[0].planned_dropoff_time)}</span>
                                                </p>
                                            )}
                                        </>
                                    ) : (
                                        <p className="font-bold text-xs">{MANUAL_REASON[preview.reason]?.[lang] || preview.reason}</p>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 bg-gray-50/70 border-t border-gray-100">
                            <div>
                                {manual.leg.manual_mode && (
                                    <button type="button" onClick={() => removeManualMutation.mutate(manual.leg)} disabled={removeManualMutation.isPending} className="px-3.5 py-2 rounded-xl font-bold border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 transition cursor-pointer">
                                        {isArabic ? 'إعادة للتخطيط الآلي' : 'Return to automatic'}
                                    </button>
                                )}
                            </div>
                            <div className="flex items-center gap-2">
                                <button type="button" onClick={() => setManual(null)} className="px-4 py-2 rounded-xl font-bold border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 transition cursor-pointer">{isArabic ? 'إغلاق' : 'Close'}</button>
                                {preview?.ok ? (
                                    <button type="button" onClick={() => saveManualMutation.mutate()} disabled={saveManualMutation.isPending} className="bg-[#E91E63] text-white px-5 py-2 rounded-xl font-bold hover:bg-[#D81B60] disabled:opacity-60 transition shadow-sm cursor-pointer">
                                        {saveManualMutation.isPending ? (isArabic ? 'جارٍ الحفظ…' : 'Saving…') : (isArabic ? 'تأكيد' : 'Confirm')}
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => previewMutation.mutate()}
                                        disabled={previewMutation.isPending || (manualForm.mode === 'vehicle' && !manualForm.vehicle_id)}
                                        className="bg-gray-900 text-white px-5 py-2 rounded-xl font-bold hover:bg-gray-800 disabled:opacity-50 transition shadow-sm cursor-pointer"
                                    >
                                        {previewMutation.isPending ? (isArabic ? 'جارٍ الفحص…' : 'Checking…') : (isArabic ? 'فحص الأثر' : 'Check effect')}
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
