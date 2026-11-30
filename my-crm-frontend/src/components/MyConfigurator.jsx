import { useState, useEffect } from 'react';
import {
  getMe,
  getMyConfiguratorServices,
  createConfiguratorService,
  deleteConfiguratorService,
} from '../services/api';

function MyConfigurator() {
  const [organization, setOrganization] = useState(null);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceFrom, setPriceFrom] = useState('');
  const [priceTo, setPriceTo] = useState('');

  useEffect(() => {
    async function init() {
      try {
        const me = await getMe();
        setOrganization(me.organization);
        const list = await getMyConfiguratorServices();
        setServices(list);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    init();
  }, []);

  const publicUrl = organization?.slug
    ? `${window.location.origin}/configurator/${organization.slug}`
    : '';

  async function handleAdd(e) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      setSaving(true);
      await createConfiguratorService({
        name: name.trim(),
        description: description.trim(),
        price_from: Number(priceFrom) || 0,
        price_to: priceTo ? Number(priceTo) : null,
      });
      setName('');
      setDescription('');
      setPriceFrom('');
      setPriceTo('');
      const list = await getMyConfiguratorServices();
      setServices(list);
    } catch (err) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id) {
    if (!window.confirm('Удалить услугу?')) return;
    await deleteConfiguratorService(id);
    setServices((prev) => prev.filter((s) => s.id !== id));
  }

  function handleCopy() {
    navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div
      className="crm-container"
      style={{
        minHeight: '100vh',
        width: '100%',
        boxSizing: 'border-box',
        background: '#0f172a',
        color: '#f8fafc',
        padding: '24px 32px',
      }}
    >
      <header className="crm-header" style={{ marginBottom: '24px' }}>
        <h1 style={{ margin: 0 }}>
          🧩 Мой конфигуратор ({organization?.name || '...'})
        </h1>
        <button onClick={() => { window.location.href = '/'; }}>
          ⬅️ Назад в CRM
        </button>
      </header>

      <div
        style={{
          background: '#1e293b',
          padding: '20px',
          borderRadius: '12px',
          marginBottom: '24px',
          border: '1px solid #334155',
        }}
      >
        <p style={{ margin: '0 0 12px 0', color: '#cbd5e1', fontWeight: '500' }}>
          🔗 Публичная ссылка для ваших клиентов (отправьте её клиенту или разместите в соцсетях):
        </p>
        {publicUrl && (
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              readOnly
              value={publicUrl}
              style={{
                flex: 1,
                minWidth: '280px',
                padding: '10px 14px',
                background: '#0f172a',
                color: '#f8fafc',
                border: '1px solid #475569',
                borderRadius: '8px',
                fontSize: '14px',
              }}
            />
            <button type="button" onClick={handleCopy}>
              {copied ? '✅ Скопировано' : '📋 Копировать'}
            </button>
            <a
              href={publicUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                padding: '10px 18px',
                background: '#2563eb',
                color: '#fff',
                borderRadius: '8px',
                textDecoration: 'none',
                fontWeight: '500',
              }}
            >
              ↗ Открыть квиз
            </a>
          </div>
        )}
      </div>

      <form
        onSubmit={handleAdd}
        className="client-form"
        style={{ marginBottom: '28px', maxWidth: '100%' }}
      >
        <h3>➕ Добавить услугу</h3>
        <div className="form-inputs" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <input
            type="text"
            placeholder="Название услуги"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            style={{ flex: '2 1 260px' }}
          />
          <input
            type="number"
            placeholder="Цена от (₽)"
            value={priceFrom}
            onChange={(e) => setPriceFrom(e.target.value)}
            min="0"
            style={{ flex: '1 1 140px' }}
          />
          <input
            type="number"
            placeholder="Цена до (₽)"
            value={priceTo}
            onChange={(e) => setPriceTo(e.target.value)}
            min="0"
            style={{ flex: '1 1 140px' }}
          />
          <input
            type="text"
            placeholder="Описание для клиента"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            style={{ flex: '3 1 320px' }}
          />
          <button type="submit" disabled={saving}>
            {saving ? 'Сохраняем...' : 'Добавить'}
          </button>
        </div>
      </form>

      <h3 style={{ marginBottom: '16px' }}>📦 Список услуг ({services.length})</h3>
      {loading ? (
        <p>Загрузка...</p>
      ) : services.length === 0 ? (
        <p style={{ color: '#94a3b8' }}>
          Пока нет ни одной услуги — добавьте первую выше, чтобы проверить работу квиза.
        </p>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
            gap: '16px',
          }}
        >
          {services.map((s) => (
            <div
              key={s.id}
              style={{
                background: '#1e293b',
                padding: '16px 20px',
                borderRadius: '10px',
                border: '1px solid #334155',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ fontSize: '16px', fontWeight: '600', marginBottom: '6px' }}>
                  {s.name}
                </div>
                <div style={{ color: '#38bdf8', fontWeight: '500', marginBottom: '6px' }}>
                  от {Number(s.price_from).toLocaleString('ru-RU')} ₽{' '}
                  {s.price_to ? `до ${Number(s.price_to).toLocaleString('ru-RU')} ₽` : ''}
                </div>
                {s.description && (
                  <div style={{ color: '#94a3b8', fontSize: '13px' }}>{s.description}</div>
                )}
              </div>
              <button
                type="button"
                className="btn-delete"
                onClick={() => handleDelete(s.id)}
                title="Удалить услугу"
              >
                🗑️
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default MyConfigurator;
