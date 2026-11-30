import { useParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import {
    createUniversalLead,
    getPublicOrganization,
    getPublicOrganizationServices,
} from '../services/api';

import './UniversalConfigurator.css';

function UniversalConfigurator() {
    const { slug } = useParams();

    const [organization, setOrganization] = useState(null);
    const [services, setServices] = useState([]);
    const [selectedServices, setSelectedServices] = useState([]);
    const [isOrganizationLoading, setIsOrganizationLoading] = useState(true);

    // Данные клиента.
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [description, setDescription] = useState('');

    const [isLoading, setIsLoading] = useState(false);
    const [message, setMessage] = useState('');

    useEffect(() => {
        async function loadOrganization() {
            try {
                const data = await getPublicOrganization(slug);
                setOrganization(data);

                const organizationServices =
                    await getPublicOrganizationServices(slug);
                setServices(organizationServices);
            } catch (error) {
                console.error('Ошибка загрузки организации:', error);
                setMessage(
                    error.message || 'Не удалось загрузить организацию.'
                );
            } finally {
                setIsOrganizationLoading(false);
            }
        }

        loadOrganization();
    }, [slug]);

    // Считаем итоговую стоимость выбранных услуг.
    const chosenItems = services.filter((s) =>
        selectedServices.includes(s.id)
    );
    const totalFrom = chosenItems.reduce(
        (sum, s) => sum + (Number(s.price_from) || 0),
        0
    );
    const totalTo = chosenItems.reduce(
        (sum, s) => sum + (Number(s.price_to) || Number(s.price_from) || 0),
        0
    );

    async function handleSubmit(event) {
        event.preventDefault();
        setMessage('');

        try {
            setIsLoading(true);

            await createUniversalLead(slug, {
                name: name.trim(),
                phone: phone.trim(),
                serviceIds: selectedServices,
                businessType: organization?.name || 'Автосервис',
                goal: 'Расчёт через онлайн-калькулятор',
                description: description.trim(),
                budget: totalFrom,
                options: {},
            });

            setName('');
            setPhone('');
            setDescription('');
            setSelectedServices([]);
            setMessage('✅ Заявка отправлена! Мы скоро свяжемся с вами.');
        } catch (error) {
            console.error('Ошибка отправки заявки:', error);
            setMessage(error.message || 'Не удалось отправить заявку.');
        } finally {
            setIsLoading(false);
        }
    }

    if (isOrganizationLoading) {
        return (
            <div className="universal-configurator">
                <div className="configurator-card">
                    <h1>Загрузка...</h1>
                    <p>Подождите, загружаем прайс-лист.</p>
                </div>
            </div>
        );
    }

    if (!organization) {
        return (
            <div className="universal-configurator">
                <div className="configurator-card">
                    <h1>Страница недоступна</h1>
                    <p>К сожалению, эта страница сейчас недоступна.</p>
                </div>
            </div>
        );
    }

    return (
        <div className="universal-configurator">
            <div className="configurator-card">
                <h1>{organization.name}</h1>
                <p>
                    Отметьте нужные услуги, чтобы узнать примерную стоимость и
                    оставить заявку.
                </p>

                <div className="configurator-services">
                    <h2>Выберите нужные услуги</h2>

                    {services.length === 0 ? (
                        <p>Прайс-лист пока наполняется.</p>
                    ) : (
                        <div className="services-list">
                            {services.map((service) => (
                                <div
                                    className={
                                        selectedServices.includes(service.id)
                                            ? 'service-card selected'
                                            : 'service-card'
                                    }
                                    key={service.id}
                                    onClick={() => {
                                        setSelectedServices((current) =>
                                            current.includes(service.id)
                                                ? current.filter(
                                                      (id) => id !== service.id
                                                  )
                                                : [...current, service.id]
                                        );
                                    }}
                                >
                                    <h3>{service.name}</h3>
                                    {service.description && (
                                        <p>{service.description}</p>
                                    )}
                                    <div className="service-price">
                                        от{' '}
                                        {Number(
                                            service.price_from
                                        ).toLocaleString('ru-RU')}{' '}
                                        ₽
                                        {service.price_to &&
                                            ` — ${Number(
                                                service.price_to
                                            ).toLocaleString('ru-RU')} ₽`}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Итоговый блок расчёта */}
                {chosenItems.length > 0 && (
                    <div
                        style={{
                            background: '#0f172a',
                            border: '1px solid #38bdf8',
                            borderRadius: '10px',
                            padding: '14px 18px',
                            margin: '18px 0',
                            color: '#f8fafc',
                        }}
                    >
                        <div style={{ fontSize: '14px', color: '#94a3b8' }}>
                            Выбрано услуг: {chosenItems.length}
                        </div>
                        <div
                            style={{
                                fontSize: '20px',
                                fontWeight: '700',
                                color: '#38bdf8',
                                marginTop: '4px',
                            }}
                        >
                            Итого ориентировочно: от{' '}
                            {totalFrom.toLocaleString('ru-RU')} ₽
                            {totalTo > totalFrom
                                ? ` до ${totalTo.toLocaleString('ru-RU')} ₽`
                                : ''}
                        </div>
                    </div>
                )}

                <form onSubmit={handleSubmit}>
                    <label>
                        Ваше имя
                        <input
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Например: Алексей"
                            required
                        />
                    </label>

                    <label>
                        Номер телефона
                        <input
                            type="tel"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="+7 (999) 000-00-00"
                            required
                        />
                    </label>

                    <label>
                        Марка авто и комментарий (необязательно)
                        <input
                            type="text"
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="Например: Toyota Corolla, стук спереди"
                        />
                    </label>

                    <button type="submit" disabled={isLoading}>
                        {isLoading ? 'Отправляем...' : 'Записаться / Узнать точную цену'}
                    </button>
                </form>

                {message && <p className="configurator-message">{message}</p>}
            </div>
        </div>
    );
}

export default UniversalConfigurator;
