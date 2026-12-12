import { useState, useEffect } from 'react';
import {
    getWorkOrders,
    createWalkInWorkOrder,
    addWorkOrderItem,
    deleteWorkOrderItem,
    updateWorkOrderStatus,
} from '../services/api';

function WorkOrders() {
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedId, setSelectedId] = useState(null);
    const [showNew, setShowNew] = useState(false);

    const [clientName, setClientName] = useState('');
    const [clientPhone, setClientPhone] = useState('');
    const [carBrand, setCarBrand] = useState('');
    const [carModel, setCarModel] = useState('');
    const [carNumber, setCarNumber] = useState('');
    const [notes, setNotes] = useState('');

    const [category, setCategory] = useState('WORK');
    const [itemName, setItemName] = useState('');
    const [qty, setQty] = useState('1');
    const [price, setPrice] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => { loadOrders(); }, []);

    async function loadOrders() {
        try {
            setLoading(true);
            const list = await getWorkOrders();
            setOrders(list);
            const openId = Number(new URLSearchParams(window.location.search).get('open'));
            if (openId && list.some((o) => Number(o.id) === openId)) setSelectedId(openId);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    }

    const active = orders.find((o) => Number(o.id) === Number(selectedId)) || null;

    async function handleCreate(e) {
        e.preventDefault();
        if (!clientName.trim()) return;
        try {
            const created = await createWalkInWorkOrder({
                name: clientName.trim(),
                phone: clientPhone.trim(),
                carBrand: carBrand.trim(),
                carModel: carModel.trim(),
                carNumber: carNumber.trim(),
                notes: notes.trim(),
            });
            setClientName(''); setClientPhone(''); setCarBrand(''); setCarModel(''); setCarNumber(''); setNotes('');
            setShowNew(false);
            await loadOrders();
            setSelectedId(created.id);
        } catch (err) {
            alert(err.message);
        }
    }

    async function handleAddItem(e) {
        e.preventDefault();
        if (!active || !itemName.trim()) return;
        try {
            setSaving(true);
            await addWorkOrderItem(active.id, {
                category,
                name: itemName.trim(),
                quantity: Number(qty) || 1,
                unitPrice: Number(price) || 0,
            });
            setItemName(''); setQty('1'); setPrice('');
            await loadOrders();
        } catch (err) {
            alert(err.message);
        } finally {
            setSaving(false);
        }
    }

    async function handleDeleteItem(itemId) {
        if (!active) return;
        await deleteWorkOrderItem(active.id, itemId);
        await loadOrders();
    }

    const statuses = { NEW: 'Новый', IN_PROGRESS: 'В работе', COMPLETED: 'Завершен' };
    const cats = { WORK: 'Работа', PART: 'Запчасть', SERVICE: 'Услуга' };
    // Считаем статистику за сегодня и за текущий месяц
    const now = new Date();
    const isSameDay = (d) => {
        const dt = new Date(d);
        return dt.getDate() === now.getDate() && dt.getMonth() === now.getMonth() && dt.getFullYear() === now.getFullYear();
    };
    const isSameMonth = (d) => {
        const dt = new Date(d);
        return dt.getMonth() === now.getMonth() && dt.getFullYear() === now.getFullYear();
    };

    const paidOrders = orders.filter((o) => o.is_paid);
    const todayRevenue = paidOrders
        .filter((o) => isSameDay(o.completed_at || o.updated_at || o.created_at))
        .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
    const monthRevenue = paidOrders
        .filter((o) => isSameMonth(o.completed_at || o.updated_at || o.created_at))
        .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
    const inProgressCount = orders.filter((o) => o.status === 'IN_PROGRESS').length;

    return (
        <div style={{ minHeight: '100vh', width: '100%', boxSizing: 'border-box', overflowX: 'hidden', background: '#0f172a', color: '#f8fafc', padding: '20px' }}>
            <header className="crm-header" style={{ marginBottom: '20px' }}>
                <h1 style={{ margin: 0 }}>Заказ-наряды ({orders.length})</h1>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <button onClick={() => setShowNew(!showNew)}>{showNew ? 'Скрыть' : '+ Новый без заявки'}</button>
                    <button onClick={() => { window.location.href = '/'; }}>Назад в CRM</button>
                </div>
            </header>

            {/* Блок статистики за день и месяц */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '20px' }}>
                <div style={{ background: '#1e293b', padding: '14px', borderRadius: '10px', border: '1px solid #334155' }}>
                    <div style={{ color: '#94a3b8', fontSize: '13px' }}>Выручка за сегодня</div>
                    <div style={{ fontSize: '20px', fontWeight: '700', color: '#4ade80', marginTop: '4px' }}>{todayRevenue.toLocaleString('ru-RU')} руб.</div>
                </div>
                <div style={{ background: '#1e293b', padding: '14px', borderRadius: '10px', border: '1px solid #334155' }}>
                    <div style={{ color: '#94a3b8', fontSize: '13px' }}>Выручка за месяц</div>
                    <div style={{ fontSize: '20px', fontWeight: '700', color: '#38bdf8', marginTop: '4px' }}>{monthRevenue.toLocaleString('ru-RU')} руб.</div>
                </div>
                <div style={{ background: '#1e293b', padding: '14px', borderRadius: '10px', border: '1px solid #334155' }}>
                    <div style={{ color: '#94a3b8', fontSize: '13px' }}>Машин в работе</div>
                    <div style={{ fontSize: '20px', fontWeight: '700', color: '#fbbf24', marginTop: '4px' }}>{inProgressCount}</div>
                </div>
            </div>



            {showNew && (
                <form onSubmit={handleCreate} className="client-form" style={{ marginBottom: '20px', maxWidth: '100%' }}>
                    <h3>Оформить заказ-наряд на месте</h3>
                    <div className="form-inputs" style={{ flexWrap: 'wrap', gap: '10px' }}>
                        <input placeholder="Имя клиента *" value={clientName} onChange={(e) => setClientName(e.target.value)} required />
                        <input placeholder="Телефон" value={clientPhone} onChange={(e) => setClientPhone(e.target.value)} />
                        <input placeholder="Марка авто" value={carBrand} onChange={(e) => setCarBrand(e.target.value)} />
                        <input placeholder="Модель" value={carModel} onChange={(e) => setCarModel(e.target.value)} />
                        <input placeholder="Госномер" value={carNumber} onChange={(e) => setCarNumber(e.target.value)} />
                        <input placeholder="Причина обращения" value={notes} onChange={(e) => setNotes(e.target.value)} style={{ flex: '1 1 100%' }} />
                        <button type="submit">Создать</button>
                    </div>
                </form>
            )}

            {loading ? <p>Загрузка...</p> : (
                <div style={{ display: 'grid', gridTemplateColumns: active ? '1fr 1.3fr' : '1fr', gap: '20px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {orders.length === 0 ? <p style={{ color: '#94a3b8' }}>Заказ-нарядов пока нет.</p> : orders.map((o) => (
                            <div
                                key={o.id}
                                onClick={() => setSelectedId(o.id)}
                                style={{
                                    background: Number(selectedId) === Number(o.id) ? '#1e3a8a' : '#1e293b',
                                    border: '1px solid #334155', borderRadius: '10px', padding: '14px', cursor: 'pointer',
                                }}
                            >
                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                    <strong>N {o.id} — {o.client_name}</strong>
                                    <span>{statuses[o.status] || o.status}</span>
                                </div>
                                <div style={{ color: '#cbd5e1', fontSize: '14px', margin: '6px 0' }}>
                                    {[o.car_brand, o.car_model, o.car_number].filter(Boolean).join(' ') || 'Авто не указано'}
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                    <strong style={{ color: '#38bdf8' }}>{Number(o.total_amount).toLocaleString('ru-RU')} руб.</strong>
                                    <span style={{ color: o.is_paid ? '#4ade80' : '#f87171', fontSize: '13px' }}>
                                        {o.is_paid ? 'Оплачено' : 'Не оплачено'}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>

                    {active && (
                        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: '12px', padding: '20px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                                <h2 style={{ margin: 0 }}>Заказ-наряд N {active.id}</h2>
                                <button onClick={() => setSelectedId(null)}>X</button>
                            </div>
                            <p><strong>Клиент:</strong> {active.client_name} ({active.client_phone || '—'})</p>
                            <p><strong>Авто:</strong> {[active.car_brand, active.car_model, active.car_number].filter(Boolean).join(' ') || '—'}</p>
                            {active.notes && <p style={{ color: '#94a3b8' }}><strong>Заметка:</strong> {active.notes}</p>}

                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', margin: '14px 0' }}>
                                <button
                                    onClick={async () => { await updateWorkOrderStatus(active.id, { status: 'IN_PROGRESS' }); loadOrders(); }}
                                    style={{ background: active.status === 'IN_PROGRESS' ? '#2563eb' : '#334155', color: '#fff' }}
                                >
                                    В работу
                                </button>
                                <button
                                    onClick={async () => { await updateWorkOrderStatus(active.id, { status: 'COMPLETED' }); loadOrders(); }}
                                    style={{ background: active.status === 'COMPLETED' ? '#15803d' : '#334155', color: '#fff' }}
                                >
                                    Завершить
                                </button>
                                <button
                                    onClick={async () => { await updateWorkOrderStatus(active.id, { isPaid: !active.is_paid }); loadOrders(); }}
                                    style={{ background: active.is_paid ? '#059669' : '#334155', color: '#fff' }}
                                >
                                    {active.is_paid ? 'Оплачено' : 'Отметить оплату'}
                                </button>
                            </div>


                            <form onSubmit={handleAddItem} style={{ background: '#0f172a', padding: '12px', borderRadius: '8px', marginBottom: '14px' }}>
                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                    <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ padding: '8px', background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '6px' }}>
                                        <option value="WORK">Работа</option>
                                        <option value="PART">Запчасть</option>
                                        <option value="SERVICE">Услуга</option>
                                    </select>
                                    <input placeholder="Название" value={itemName} onChange={(e) => setItemName(e.target.value)} required style={{ flex: 2, padding: '8px', background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '6px' }} />
                                    <input type="number" placeholder="Кол-во" value={qty} onChange={(e) => setQty(e.target.value)} step="0.1" min="0.1" style={{ width: '70px', padding: '8px', background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '6px' }} />
                                    <input type="number" placeholder="Цена" value={price} onChange={(e) => setPrice(e.target.value)} min="0" required style={{ width: '110px', padding: '8px', background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '6px' }} />
                                    <button type="submit" disabled={saving}>{saving ? '...' : 'Добавить'}</button>
                                </div>
                            </form>

                            {(active.items || []).map((item) => (
                                <div key={item.id} style={{ background: '#0f172a', padding: '10px', borderRadius: '6px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <div>
                                        <span style={{ color: '#38bdf8', fontSize: '12px', marginRight: '6px' }}>[{cats[item.category]}]</span>
                                        <strong>{item.name}</strong> — {Number(item.quantity)} x {Number(item.unit_price).toLocaleString('ru-RU')} = <strong>{Number(item.line_total).toLocaleString('ru-RU')} руб.</strong>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleDeleteItem(item.id)}
                                        style={{ background: '#7f1d1d', color: '#fecaca', padding: '6px 10px', borderRadius: '6px' }}
                                    >
                                        Удалить
                                    </button>

                                </div>
                            ))}

                            <div style={{ borderTop: '1px solid #334155', paddingTop: '12px', marginTop: '12px', textAlign: 'right', fontSize: '18px', fontWeight: '700', color: '#38bdf8' }}>
                                Итого: {Number(active.total_amount).toLocaleString('ru-RU')} руб.
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export default WorkOrders;
