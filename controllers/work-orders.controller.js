
const pool = require('../db/database');

// Повторяем транзакцию до 3 раз, если провайдер оборвал связь с облачной БД.
async function runWithRetry(workFn) {
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            return await workFn();
        } catch (err) {
            const isNetworkDrop =
                err.message?.includes('Connection terminated') ||
                err.code === 'ECONNRESET';
            if (!isNetworkDrop || attempt === 3) throw err;
            console.log(`🔄 Обрыв связи при оформлении заказа, попытка ${attempt + 1}...`);
        }
    }
}


// Допустимые статусы заказ-наряда.
const ALLOWED_STATUSES = [
    'NEW',
    'IN_PROGRESS',
    'COMPLETED',
];

// Проверяем ID.
function isValidId(value) {
    return Number.isSafeInteger(Number(value)) && Number(value) > 0;
}

// Проверяем и очищаем строковое поле.
function cleanString(value, maxLength) {
    if (value === undefined || value === null || value === '') {
        return null;
    }

    if (typeof value !== 'string' || value.trim().length > maxLength) {
        return undefined;
    }

    return value.trim() || null;
}

// Проверяем данные автомобиля.
function validateCar(body) {
    const car = {
        carBrand: cleanString(body.carBrand, 80),
        carModel: cleanString(body.carModel, 100),
        carNumber: cleanString(body.carNumber, 20),
        carYear: null,
    };

    if (
        car.carBrand === undefined ||
        car.carModel === undefined ||
        car.carNumber === undefined
    ) {
        return null;
    }

    if (body.carYear !== undefined && body.carYear !== null && body.carYear !== '') {
        const year = Number(body.carYear);

        if (
            !Number.isInteger(year) ||
            year < 1900 ||
            year > 2100
        ) {
            return null;
        }

        car.carYear = year;
    }

    return car;
}

// Создаём заказ-наряд.
async function insertWorkOrder(client, data) {
    const result = await client.query(
        `
        INSERT INTO work_orders (
            organization_id,
            client_id,
            lead_id,
            car_brand,
            car_model,
            car_year,
            car_number,
            notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *;
        `,
        [
            data.organizationId,
            data.clientId,
            data.leadId,
            data.car.carBrand,
            data.car.carModel,
            data.car.carYear,
            data.car.carNumber,
            data.notes,
        ]
    );

    return result.rows[0];
}

// Получаем заказ-наряды текущей организации.
async function getWorkOrders(req, res) {
    try {
        const organizationId = req.user.organizationId;

        const result = await pool.query(
            `
            SELECT
                wo.*,
                c.name AS client_name,
                c.phone AS client_phone,
                c.email AS client_email,

                COALESCE(
                    (
                        SELECT JSON_AGG(
                            JSON_BUILD_OBJECT(
                                'id', item.id,
                                'name', item.name,
                                'category', item.category,
                                'quantity', item.quantity,
                                'unit_price', item.unit_price,
                                'line_total', item.line_total
                            )
                            ORDER BY item.id
                        )
                        FROM work_order_items item
                        WHERE item.work_order_id = wo.id
                          AND item.organization_id = wo.organization_id
                    ),
                    '[]'::json
                ) AS items

            FROM work_orders wo

            JOIN clients c
                ON c.id = wo.client_id
               AND c.organization_id = wo.organization_id

            WHERE wo.organization_id = $1

            ORDER BY wo.created_at DESC;
            `,
            [organizationId]
        );

        return res.json({
            success: true,
            workOrders: result.rows,
        });

    } catch (error) {
        console.error('Ошибка получения заказ-нарядов:', error);

        return res.status(500).json({
            success: false,
            error: 'Ошибка сервера',
        });
    }
}

// Создаём заказ из существующей заявки.
async function createWorkOrderFromLead(req, res) {
    const organizationId = req.user.organizationId;
    const leadId = Number(req.params.leadId);

    if (!isValidId(leadId)) {
        return res.status(400).json({ success: false, error: 'Некорректный ID заявки' });
    }

    const car = validateCar(req.body || {});
    if (!car) {
        return res.status(400).json({ success: false, error: 'Проверьте данные автомобиля' });
    }

    const notes = cleanString(req.body?.notes, 3000);
    if (notes === undefined) {
        return res.status(400).json({ success: false, error: 'Некорректное примечание' });
    }

    try {
        return await runWithRetry(async () => {
            const db = await pool.connect();
            try {
                await db.query('BEGIN');

                const leadResult = await db.query(
                    `SELECT * FROM leads WHERE id = $1 AND organization_id = $2 FOR UPDATE;`,
                    [leadId, organizationId]
                );
                if (leadResult.rowCount === 0) {
                    await db.query('ROLLBACK');
                    return res.status(404).json({ success: false, error: 'Заявка не найдена' });
                }

                const lead = leadResult.rows[0];
                const existingOrder = await db.query(
                    `SELECT id FROM work_orders WHERE lead_id = $1 AND organization_id = $2;`,
                    [leadId, organizationId]
                );
                if (existingOrder.rowCount > 0) {
                    await db.query('ROLLBACK');
                    return res.status(409).json({
                        success: false,
                        error: 'Для этой заявки заказ-наряд уже создан',
                        workOrderId: existingOrder.rows[0].id,
                    });
                }

                let customerResult = lead.phone
                    ? await db.query(`SELECT id FROM clients WHERE organization_id = $1 AND phone = $2 LIMIT 1;`, [organizationId, lead.phone])
                    : null;

                let clientId;
                if (customerResult && customerResult.rowCount > 0) {
                    clientId = customerResult.rows[0].id;
                } else {
                    const newCustomer = await db.query(
                        `INSERT INTO clients (organization_id, name, phone, email) VALUES ($1, $2, $3, $4) RETURNING id;`,
                        [organizationId, lead.name, lead.phone, lead.email]
                    );
                    clientId = newCustomer.rows[0].id;
                }

                const workOrder = await insertWorkOrder(db, {
                    organizationId,
                    clientId,
                    leadId,
                    car,
                    notes,
                });

                // Если клиент выбрал услуги в конфигураторе — сразу добавляем их в заказ-наряд.
                const services = Array.isArray(lead.options?.services) ? lead.options.services : [];
                if (services.length > 0) {
                    for (const srv of services) {
                        await db.query(
                            `INSERT INTO work_order_items (organization_id, work_order_id, name, category, quantity, unit_price)
                             VALUES ($1, $2, $3, 'SERVICE', 1, $4)`,
                            [organizationId, workOrder.id, srv.name, Number(srv.price_from) || 0]
                        );
                    }
                    await recalculateWorkOrderTotal(db, organizationId, workOrder.id);
                }

                await db.query('COMMIT');
                return res.status(201).json({ success: true, workOrder });
            } catch (error) {
                await db.query('ROLLBACK').catch(() => { });
                throw error;
            } finally {
                db.release();
            }
        });
    } catch (error) {
        console.error('Ошибка создания заказа из заявки:', error);
        if (error.code === '23505') {
            return res.status(409).json({ success: false, error: 'Для этой заявки заказ-наряд уже существует' });
        }
        return res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
}



// Создаём заказ для клиента без заявки.
async function createWalkInWorkOrder(req, res) {
    const organizationId = req.user.organizationId;

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({
            success: false,
            error: 'Некорректные данные запроса',
        });
    }

    const car = validateCar(req.body);

    if (!car) {
        return res.status(400).json({
            success: false,
            error: 'Проверьте данные автомобиля',
        });
    }

    const notes = cleanString(req.body.notes, 3000);

    if (notes === undefined) {
        return res.status(400).json({
            success: false,
            error: 'Некорректное примечание',
        });
    }

    const db = await pool.connect();

    try {
        await db.query('BEGIN');

        let clientId;

        // Вариант 1: выбираем существующего клиента.
        if (req.body.clientId !== undefined) {
            const requestedClientId = Number(req.body.clientId);

            if (!isValidId(requestedClientId)) {
                await db.query('ROLLBACK');

                return res.status(400).json({
                    success: false,
                    error: 'Некорректный ID клиента',
                });
            }

            const customerResult = await db.query(
                `
                SELECT id
                FROM clients
                WHERE id = $1
                  AND organization_id = $2;
                `,
                [requestedClientId, organizationId]
            );

            if (customerResult.rowCount === 0) {
                await db.query('ROLLBACK');

                return res.status(404).json({
                    success: false,
                    error: 'Клиент не найден',
                });
            }

            clientId = customerResult.rows[0].id;

        } else {
            // Вариант 2: создаём новую карточку клиента.
            const name = cleanString(req.body.name, 100);
            const phone = cleanString(req.body.phone, 30);
            const email = cleanString(req.body.email, 150);

            if (
                name === undefined ||
                phone === undefined ||
                email === undefined ||
                !name
            ) {
                await db.query('ROLLBACK');

                return res.status(400).json({
                    success: false,
                    error: 'Укажите корректное имя клиента, телефон и email',
                });
            }

            if (
                phone !== null &&
                phone.length < 5
            ) {
                await db.query('ROLLBACK');

                return res.status(400).json({
                    success: false,
                    error: 'Проверьте номер телефона',
                });
            }

            if (
                email !== null &&
                (
                    email.length > 150 ||
                    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
                )
            ) {
                await db.query('ROLLBACK');

                return res.status(400).json({
                    success: false,
                    error: 'Проверьте email',
                });
            }

            const newCustomer = await db.query(
                `
                INSERT INTO clients (
                    organization_id,
                    name,
                    phone,
                    email
                )
                VALUES ($1, $2, $3, $4)
                RETURNING id;
                `,
                [
                    organizationId,
                    name,
                    phone,
                    email,
                ]
            );

            clientId = newCustomer.rows[0].id;
        }

        // Создаём заказ без привязки к заявке.
        const workOrder = await insertWorkOrder(db, {
            organizationId,
            clientId,
            leadId: null,
            car,
            notes,
        });

        await db.query('COMMIT');

        return res.status(201).json({
            success: true,
            workOrder,
        });

    } catch (error) {
        await db.query('ROLLBACK').catch(() => { });

        console.error('Ошибка создания заказ-наряда:', error);

        return res.status(500).json({
            success: false,
            error: 'Ошибка сервера',
        });

    } finally {
        db.release();
    }
}

// Вспомогательная функция пересчёта итоговой суммы заказ-наряда.
async function recalculateWorkOrderTotal(db, organizationId, workOrderId) {
    const sumResult = await db.query(
        `SELECT COALESCE(SUM(line_total), 0) AS total
         FROM work_order_items
         WHERE work_order_id = $1 AND organization_id = $2`,
        [workOrderId, organizationId]
    );
    const total = sumResult.rows[0].total;

    const updated = await db.query(
        `UPDATE work_orders
         SET total_amount = $1, updated_at = NOW()
         WHERE id = $2 AND organization_id = $3
         RETURNING *`,
        [total, workOrderId, organizationId]
    );
    return updated.rows[0];
}

// Добавление работы или запчасти в заказ-наряд.
async function addWorkOrderItem(req, res) {
    const organizationId = req.user.organizationId;
    const workOrderId = Number(req.params.id);

    if (!isValidId(workOrderId)) {
        return res.status(400).json({ success: false, error: 'Некорректный ID заказа' });
    }

    const name = cleanString(req.body?.name, 150);
    const category = req.body?.category;
    const quantity = Number(req.body?.quantity) || 1;
    const unitPrice = Number(req.body?.unitPrice);

    if (!name || !['SERVICE', 'WORK', 'PART'].includes(category) || quantity <= 0 || unitPrice < 0 || Number.isNaN(unitPrice)) {
        return res.status(400).json({ success: false, error: 'Проверьте название, тип, количество и цену позиции' });
    }

    try {
        return await runWithRetry(async () => {
            const db = await pool.connect();
            try {
                await db.query('BEGIN');

                const orderCheck = await db.query(
                    `SELECT id FROM work_orders WHERE id = $1 AND organization_id = $2`,
                    [workOrderId, organizationId]
                );
                if (orderCheck.rowCount === 0) {
                    await db.query('ROLLBACK');
                    return res.status(404).json({ success: false, error: 'Заказ-наряд не найден' });
                }

                await db.query(
                    `INSERT INTO work_order_items (organization_id, work_order_id, name, category, quantity, unit_price)
                     VALUES ($1, $2, $3, $4, $5, $6)`,
                    [organizationId, workOrderId, name, category, quantity, unitPrice]
                );

                const updatedOrder = await recalculateWorkOrderTotal(db, organizationId, workOrderId);
                await db.query('COMMIT');

                return res.status(201).json({ success: true, workOrder: updatedOrder });
            } catch (error) {
                await db.query('ROLLBACK').catch(() => { });
                throw error;
            } finally {
                db.release();
            }
        });
    } catch (error) {
        console.error('Ошибка добавления позиции:', error);
        return res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
}


// Удаление позиции из заказ-наряда.
async function deleteWorkOrderItem(req, res) {
    const organizationId = req.user.organizationId;
    const workOrderId = Number(req.params.id);
    const itemId = Number(req.params.itemId);

    if (!isValidId(workOrderId) || !isValidId(itemId)) {
        return res.status(400).json({ success: false, error: 'Некорректные параметры' });
    }

    const db = await pool.connect();
    try {
        await db.query('BEGIN');

        await db.query(
            `DELETE FROM work_order_items
             WHERE id = $1 AND work_order_id = $2 AND organization_id = $3`,
            [itemId, workOrderId, organizationId]
        );

        const updatedOrder = await recalculateWorkOrderTotal(db, organizationId, workOrderId);
        await db.query('COMMIT');

        return res.json({ success: true, workOrder: updatedOrder });
    } catch (error) {
        await db.query('ROLLBACK').catch(() => { });
        console.error('Ошибка удаления позиции:', error);
        return res.status(500).json({ success: false, error: 'Ошибка сервера' });
    } finally {
        db.release();
    }
}

// Обновление статуса заказ-наряда, отметки об оплате и синхронизация с воронкой лидов.
async function updateWorkOrderStatus(req, res) {
    const organizationId = req.user.organizationId;
    const workOrderId = Number(req.params.id);
    const { status, isPaid } = req.body || {};

    if (!isValidId(workOrderId)) {
        return res.status(400).json({ success: false, error: 'Некорректный ID заказа' });
    }

    if (status !== undefined && !ALLOWED_STATUSES.includes(status)) {
        return res.status(400).json({ success: false, error: 'Недопустимый статус' });
    }

    try {
        const result = await pool.query(
            `UPDATE work_orders
             SET
                status = COALESCE($1, status),
                is_paid = COALESCE($2, is_paid),
                completed_at = CASE WHEN $1 = 'COMPLETED' THEN NOW() ELSE completed_at END,
                updated_at = NOW()
             WHERE id = $3 AND organization_id = $4
             RETURNING *`,
            [status ?? null, typeof isPaid === 'boolean' ? isPaid : null, workOrderId, organizationId]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ success: false, error: 'Заказ-наряд не найден' });
        }

        const updatedOrder = result.rows[0];

        // Если заказ-наряд связан с заявкой — двигаем заявку по воронке и обновляем бюджет.
        if (updatedOrder.lead_id && status) {
            const leadStatus =
                status === 'IN_PROGRESS' ? 'CONTACTED' :
                    status === 'COMPLETED' ? 'WON' : null;

            if (leadStatus) {
                const roundedBudget = Math.round(Number(updatedOrder.total_amount) || 0);
                await pool.query(
                    `UPDATE leads
                     SET status = $1, budget = $2, updated_at = NOW()
                     WHERE id = $3 AND organization_id = $4`,
                    [leadStatus, roundedBudget, updatedOrder.lead_id, organizationId]
                );
            }
        }

        return res.json({ success: true, workOrder: updatedOrder });
    } catch (error) {
        console.error('Ошибка обновления статуса заказа:', error);
        return res.status(500).json({ success: false, error: 'Ошибка сервера' });
    }
}


module.exports = {
    getWorkOrders,
    createWorkOrderFromLead,
    createWalkInWorkOrder,
    addWorkOrderItem,
    deleteWorkOrderItem,
    updateWorkOrderStatus,
};

