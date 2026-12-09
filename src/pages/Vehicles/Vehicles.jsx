import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import axiosInstance from '../../api/axios.js';
import { hasPermission } from '../../utils/permissions.js';

const EMPTY_FORM = { name: '', plate: '', type: '', capacity: 12, driver_id: '', service_zone_id: '', status: 'active', notes: '' };

// The API returns validation errors as `params: { field: message }`.
const firstError = (err, fallback) => {
    const params = err.response?.data?.params;
    if (params && typeof params === 'object') {
        const first = Object.values(params)[0];
        if (first) return first;
    }
    return err.response?.data?.message || fallback;
};

export default function Vehicles() {
    const { i18n } = useTranslation('common');
    const isArabic = i18n.language?.startsWith('ar');
    const queryClient = useQueryClient();

    const canCreate = hasPermission('drivers.create');
    const canEdit = hasPermission('drivers.edit');
    const canDelete = hasPermission('drivers.delete');

    const [editing, setEditing] = useState(null); // null = closed, {} = new, {id} = existing
    const [form, setForm] = useState(EMPTY_FORM);

    const { data: response, isLoading, isError, error } = useQuery({
        queryKey: ['vehicles'],
        queryFn: async () => (await axiosInstance.get('/admin/vehicles?per_page=100')).data,
    });

    const { data: driversResponse } = useQuery({
        queryKey: ['drivers-lookup'],
        queryFn: async () => (await axiosInstance.get('/admin/drivers?per_page=100')).data,
    });

    const vehicles = response?.data?.items || [];
    const drivers = driversResponse?.data?.items || [];

    const { data: zones = [] } = useQuery({
        queryKey: ['service-zones-lookup'],
        queryFn: async () => (await axiosInstance.get('/admin/service-zones?per_page=100')).data?.data?.items || [],
    });

    const refresh = () => {
        queryClient.invalidateQueries({ queryKey: ['vehicles'] });
        queryClient.invalidateQueries({ queryKey: ['transport-plan'] });
    };

    const saveMutation = useMutation({
        mutationFn: async (payload) => (editing?.id
            ? axiosInstance.put(`/admin/vehicles/${editing.id}`, payload)
            : axiosInstance.post('/admin/vehicles', payload)),
        onSuccess: () => {
            toast.success(isArabic ? 'تم حفظ المركبة' : 'Vehicle saved', { id: 'vehicle-save' });
            setEditing(null);
            refresh();
        },
        onError: (err) => toast.error(firstError(err, isArabic ? 'تعذر حفظ المركبة' : 'Could not save the vehicle'), { id: 'vehicle-save' }),
    });

    const deleteMutation = useMutation({
        mutationFn: (id) => axiosInstance.delete(`/admin/vehicles/${id}`),
        onSuccess: () => {
            toast.success(isArabic ? 'تم حذف المركبة' : 'Vehicle deleted');
            refresh();
        },
        onError: (err) => toast.error(firstError(err, isArabic ? 'تعذر حذف المركبة' : 'Could not delete the vehicle')),
    });

    const openForm = (vehicle = null) => {
        setEditing(vehicle || {});
        setForm(vehicle ? {
            name: vehicle.name || '',
            plate: vehicle.plate || '',
            type: vehicle.type || '',
            capacity: vehicle.capacity ?? 12,
            driver_id: vehicle.driver_id || '',
            service_zone_id: vehicle.service_zone_id || '',
            status: vehicle.status || 'active',
            notes: vehicle.notes || '',
        } : EMPTY_FORM);
    };

    const submit = (e) => {
        e.preventDefault();
        if (saveMutation.isPending) return;
        saveMutation.mutate({
            ...form,
            capacity: Number(form.capacity),
            driver_id: form.driver_id ? Number(form.driver_id) : null,
            service_zone_id: form.service_zone_id ? Number(form.service_zone_id) : null,
        });
    };

    const remove = (vehicle) => {
        const message = isArabic
            ? `حذف «${vehicle.name}»؟ ستُعاد خطة النقل بدونها.`
            : `Delete "${vehicle.name}"? The transport plan will be rebuilt without it.`;
        if (window.confirm(message)) deleteMutation.mutate(vehicle.id);
    };

    const field = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-xs focus:ring-1 focus:ring-[#E91E63] focus:border-[#E91E63] outline-none bg-white';
    const label = 'block text-[11px] font-bold text-gray-600 mb-1';

    return (
        <div className="space-y-6 font-main w-full">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-xl font-black text-gray-900 tracking-tight">{isArabic ? 'المركبات' : 'Vehicles'}</h1>
                    <p className="text-xs text-gray-500 mt-1">
                        {isArabic
                            ? 'الحافلات التي يوزّع عليها النظام العاملين تلقائياً. السعة والسائق يُستخدمان في خطة النقل.'
                            : 'The buses the system seats workers on automatically. Capacity and driver feed the transport plan.'}
                    </p>
                </div>
                {canCreate && (
                    <button
                        type="button"
                        onClick={() => openForm()}
                        className="bg-[#E91E63] text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-[#D81B60] transition self-start sm:self-auto cursor-pointer"
                    >
                        {isArabic ? 'إضافة مركبة' : 'Add vehicle'}
                    </button>
                )}
            </div>

            {isError && <div className="p-6 text-rose-600 font-bold text-sm">{error.response?.data?.message || error.message}</div>}

            <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-x-auto">
                <table className="w-full text-xs">
                    <thead className="bg-gray-50 text-gray-500 font-bold">
                        <tr>
                            <th className="px-4 py-3 text-start">{isArabic ? 'المركبة' : 'Vehicle'}</th>
                            <th className="px-4 py-3 text-start">{isArabic ? 'اللوحة' : 'Plate'}</th>
                            <th className="px-4 py-3 text-start">{isArabic ? 'السعة' : 'Seats'}</th>
                            <th className="px-4 py-3 text-start">{isArabic ? 'المنطقة' : 'Zone'}</th>
                            <th className="px-4 py-3 text-start">{isArabic ? 'السائق' : 'Driver'}</th>
                            <th className="px-4 py-3 text-start">{isArabic ? 'الحالة' : 'Status'}</th>
                            <th className="px-4 py-3" />
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {isLoading && (
                            <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-400">{isArabic ? 'جارٍ التحميل…' : 'Loading…'}</td></tr>
                        )}
                        {!isLoading && vehicles.length === 0 && (
                            <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-400">{isArabic ? 'لا توجد مركبات بعد. أضف حافلاتك ليبدأ النظام بالتخطيط.' : 'No vehicles yet. Add your buses so planning can start.'}</td></tr>
                        )}
                        {vehicles.map((vehicle) => (
                            <tr key={vehicle.id}>
                                <td className="px-4 py-3 font-bold text-gray-900">{vehicle.name}{vehicle.type && <span className="block font-normal text-gray-400">{vehicle.type}</span>}</td>
                                <td className="px-4 py-3" dir="ltr">{vehicle.plate || '—'}</td>
                                <td className="px-4 py-3 font-bold">{vehicle.capacity}</td>
                                <td className="px-4 py-3">{vehicle.service_zone?.name || <span className="text-gray-400">{isArabic ? 'كل المناطق' : 'All zones'}</span>}</td>
                                <td className="px-4 py-3">
                                    {vehicle.driver ? vehicle.driver.name : <span className="text-amber-600 font-bold">{isArabic ? 'بلا سائق' : 'No driver'}</span>}
                                </td>
                                <td className="px-4 py-3">
                                    <span className={`px-2 py-0.5 rounded-full font-bold border ${vehicle.status === 'active' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-100 text-gray-500 border-gray-200'}`}>
                                        {vehicle.status === 'active' ? (isArabic ? 'نشطة' : 'Active') : (isArabic ? 'متوقفة' : 'Inactive')}
                                    </span>
                                </td>
                                <td className="px-4 py-3 text-end whitespace-nowrap">
                                    {canEdit && <button type="button" onClick={() => openForm(vehicle)} className="text-[#E91E63] font-bold hover:underline cursor-pointer">{isArabic ? 'تعديل' : 'Edit'}</button>}
                                    {canDelete && <button type="button" onClick={() => remove(vehicle)} className="ms-3 text-rose-600 font-bold hover:underline cursor-pointer">{isArabic ? 'حذف' : 'Delete'}</button>}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {editing && (
                <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setEditing(null)}>
                    <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-3">
                        <h2 className="text-sm font-black text-gray-900">
                            {editing.id ? (isArabic ? 'تعديل المركبة' : 'Edit vehicle') : (isArabic ? 'إضافة مركبة' : 'Add vehicle')}
                        </h2>
                        <div>
                            <label className={label}>{isArabic ? 'اسم المركبة' : 'Vehicle name'}</label>
                            <input required className={field} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={isArabic ? 'حافلة 1' : 'Bus 1'} />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className={label}>{isArabic ? 'رقم اللوحة' : 'Plate'}</label>
                                <input className={field} value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value })} />
                            </div>
                            <div>
                                <label className={label}>{isArabic ? 'عدد المقاعد' : 'Seats'}</label>
                                <input required type="number" min={1} max={60} className={field} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} />
                            </div>
                        </div>
                        <div>
                            <label className={label}>{isArabic ? 'منطقة العمل' : 'Working zone'}</label>
                            <select className={field} value={form.service_zone_id} onChange={(e) => setForm({ ...form, service_zone_id: e.target.value })}>
                                <option value="">{isArabic ? 'كل المناطق (بلا تقييد)' : 'All zones (not restricted)'}</option>
                                {zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
                            </select>
                            <p className="text-[11px] text-gray-400 mt-1">
                                {isArabic ? 'الحافلة وسائقها يخدمان عملاء هذه المنطقة فقط وينطلقان من نقطة انطلاقها.' : 'The bus and its driver only serve this zone and start from its point.'}
                            </p>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className={label}>{isArabic ? 'السائق' : 'Driver'}</label>
                                <select className={field} value={form.driver_id} onChange={(e) => setForm({ ...form, driver_id: e.target.value })}>
                                    <option value="">{isArabic ? 'بلا سائق' : 'No driver'}</option>
                                    {drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className={label}>{isArabic ? 'الحالة' : 'Status'}</label>
                                <select className={field} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                                    <option value="active">{isArabic ? 'نشطة' : 'Active'}</option>
                                    <option value="inactive">{isArabic ? 'متوقفة' : 'Inactive'}</option>
                                </select>
                            </div>
                        </div>
                        <div>
                            <label className={label}>{isArabic ? 'نوع المركبة' : 'Vehicle type'}</label>
                            <input className={field} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} />
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-lg text-xs font-bold border border-gray-200 text-gray-700 cursor-pointer">{isArabic ? 'إلغاء' : 'Cancel'}</button>
                            <button type="submit" disabled={saveMutation.isPending} className="bg-[#E91E63] text-white px-4 py-2 rounded-lg text-xs font-bold hover:bg-[#D81B60] disabled:opacity-60 cursor-pointer">
                                {saveMutation.isPending ? (isArabic ? 'جارٍ الحفظ…' : 'Saving…') : (isArabic ? 'حفظ' : 'Save')}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
