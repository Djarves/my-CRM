BEGIN;

-- =====================================================
-- 1. ДОПОЛНЯЕМ КАРТОЧКИ КЛИЕНТОВ
-- =====================================================

-- У клиента будет email и дата создания карточки.
-- Старые поля status и budget не удаляем:
-- они могут понадобиться для совместимости со старой CRM.

ALTER TABLE public.clients
    ADD COLUMN IF NOT EXISTS email VARCHAR(150),
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Нужен для проверки, что заказ связан
-- с клиентом именно своей организации.

CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_id_org_unique
    ON public.clients (id, organization_id);


-- =====================================================
-- 2. ПОДГОТАВЛИВАЕМ ТАБЛИЦУ ЗАЯВОК
-- =====================================================

-- Составной индекс нужен, чтобы заказ мог ссылаться
-- только на заявку своей организации.

CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_id_org_unique
    ON public.leads (id, organization_id);


-- =====================================================
-- 3. ВНУТРЕННИЙ КАТАЛОГ УСЛУГ И ТОВАРОВ
-- =====================================================

-- Это внутренний каталог автосервиса.
-- Он НЕ заменяет configurator_services:
-- публичный конфигуратор остаётся отдельным.

CREATE TABLE IF NOT EXISTS public.service_catalog (
    id BIGSERIAL PRIMARY KEY,

    organization_id BIGINT NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    name VARCHAR(150) NOT NULL,

    description TEXT,

    -- SERVICE — услуга
    -- WORK — работа
    -- PART — запчасть

    category VARCHAR(20) NOT NULL
        CHECK (category IN ('SERVICE', 'WORK', 'PART')),

    price NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (price >= 0),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    sort_order INTEGER NOT NULL DEFAULT 0,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_service_catalog_id_org_unique
    ON public.service_catalog (id, organization_id);

CREATE INDEX IF NOT EXISTS idx_service_catalog_org_active
    ON public.service_catalog (organization_id, is_active, sort_order);


-- =====================================================
-- 4. ЗАКАЗ-НАРЯДЫ
-- =====================================================

CREATE TABLE IF NOT EXISTS public.work_orders (
    id BIGSERIAL PRIMARY KEY,

    organization_id BIGINT NOT NULL
        REFERENCES public.organizations(id)
        ON DELETE CASCADE,

    -- Постоянная карточка клиента.
    -- Один клиент может иметь много заказ-нарядов.

    client_id INTEGER NOT NULL,

    -- Заявка с сайта.
    -- NULL означает, что клиент пришёл без заявки.

    lead_id INTEGER,

    -- Данные автомобиля относятся к конкретному заказу,
    -- а не к постоянной карточке клиента.

    car_brand VARCHAR(80),
    car_model VARCHAR(100),
    car_year SMALLINT,
    car_number VARCHAR(20),

    -- NEW — новый
    -- IN_PROGRESS — в работе
    -- COMPLETED — завершён

    status VARCHAR(20) NOT NULL DEFAULT 'NEW'
        CHECK (status IN ('NEW', 'IN_PROGRESS', 'COMPLETED')),

    -- Итоговая сумма заказа.
    -- Пересчитывается сервером после изменения позиций.

    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (total_amount >= 0),

    -- Оплата целиком, без частичных платежей.

    is_paid BOOLEAN NOT NULL DEFAULT FALSE,

    notes TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    completed_at TIMESTAMPTZ,

    -- Клиент должен принадлежать той же организации.

    CONSTRAINT fk_work_orders_client
        FOREIGN KEY (client_id, organization_id)
        REFERENCES public.clients (id, organization_id),

    -- Заявка необязательна, но если она указана,
    -- то должна принадлежать той же организации.

    CONSTRAINT fk_work_orders_lead
        FOREIGN KEY (lead_id, organization_id)
        REFERENCES public.leads (id, organization_id)
);

-- Составной индекс для ссылок из позиций заказа.

CREATE UNIQUE INDEX IF NOT EXISTS idx_work_orders_id_org_unique
    ON public.work_orders (id, organization_id);

-- Не позволяем случайно создать два заказ-наряда
-- из одной и той же заявки.

CREATE UNIQUE INDEX IF NOT EXISTS idx_work_orders_lead_unique
    ON public.work_orders (organization_id, lead_id)
    WHERE lead_id IS NOT NULL;

-- Индексы для поиска и статистики.

CREATE INDEX IF NOT EXISTS idx_work_orders_org_created
    ON public.work_orders (organization_id, created_at);

CREATE INDEX IF NOT EXISTS idx_work_orders_org_status
    ON public.work_orders (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_work_orders_org_client
    ON public.work_orders (organization_id, client_id);


-- =====================================================
-- 5. ПОЗИЦИИ ЗАКАЗ-НАРЯДА
-- =====================================================

CREATE TABLE IF NOT EXISTS public.work_order_items (
    id BIGSERIAL PRIMARY KEY,

    organization_id BIGINT NOT NULL,

    work_order_id BIGINT NOT NULL,

    -- Может быть NULL, если работа или запчасть
    -- добавлена вручную, без каталога.

    catalog_item_id BIGINT,

    -- Название и категория сохраняются в заказе.
    -- Изменение каталога не меняет старые заказы.

    name VARCHAR(150) NOT NULL,

    category VARCHAR(20) NOT NULL
        CHECK (category IN ('SERVICE', 'WORK', 'PART')),

    quantity NUMERIC(10, 2) NOT NULL DEFAULT 1
        CHECK (quantity > 0),

    unit_price NUMERIC(12, 2) NOT NULL
        CHECK (unit_price >= 0),

    -- Сумма позиции рассчитывается автоматически:
    -- количество × цена за единицу.

    line_total NUMERIC(14, 2)
        GENERATED ALWAYS AS (
            ROUND(quantity * unit_price, 2)
        ) STORED,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Позиция принадлежит заказу своей организации.

    CONSTRAINT fk_work_order_items_order
        FOREIGN KEY (work_order_id, organization_id)
        REFERENCES public.work_orders (id, organization_id)
        ON DELETE CASCADE,

    -- Ссылка на каталог необязательна.
    -- При ручном добавлении catalog_item_id будет NULL.

    CONSTRAINT fk_work_order_items_catalog
        FOREIGN KEY (catalog_item_id, organization_id)
        REFERENCES public.service_catalog (id, organization_id)
);

CREATE INDEX IF NOT EXISTS idx_work_order_items_order
    ON public.work_order_items (organization_id, work_order_id);


COMMIT;