// Подключаем bcrypt для хеширования паролей.
const bcrypt = require('bcrypt');

// Подключаем JWT для создания токенов.
const jwt = require('jsonwebtoken');

// Подключаем crypto для случайного slug.
const crypto = require('crypto');

// Подключаем PostgreSQL Pool.
const pool = require('../db/database');


// Регистрация нового пользователя.
async function register(req, res) {

    // Получаем данные из формы.
    const {
        name,
        email,
        password,
        organizationName,
    } = req.body;

    // Проверяем обязательные поля.
    if (
        typeof name !== 'string' ||
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        typeof organizationName !== 'string' ||
        !name.trim() ||
        !email.trim() ||
        !organizationName.trim() ||
        !password
    ) {
        return res.status(400).json({
            message: 'Заполните все поля',
        });
    }

    // Нормализуем email.
    const normalizedEmail = email.trim().toLowerCase();

    // Проверяем длину пароля.
    if (password.length < 8) {
        return res.status(400).json({
            message: 'Пароль должен содержать минимум 8 символов',
        });
    }
// Пока соединение с базой не получено.
let client;

// Отслеживаем, началась ли транзакция.
let transactionStarted = false;

try {
    // Получаем соединение с PostgreSQL.
    client = await pool.connect();

        // Проверяем, существует ли пользователь.
        const existingUser = await client.query(
            `
            SELECT id
            FROM users
            WHERE LOWER(TRIM(email)) = $1
            `,
            [normalizedEmail]
        );

        // Если пользователь найден, останавливаем регистрацию.
        if (existingUser.rows.length > 0) {
            return res.status(409).json({
                message: 'Пользователь с таким email уже зарегистрирован',
            });
        }

        // Хешируем пароль.
        const passwordHash = await bcrypt.hash(password, 12);

        // Начинаем транзакцию.
        await client.query('BEGIN');
        transactionStarted = true;
        // Создаём пользователя.
        const userResult = await client.query(
            `
            INSERT INTO users (
                name,
                email,
                password_hash
            )
            VALUES ($1, $2, $3)
            RETURNING id, name, email
            `,
            [
                name.trim(),
                normalizedEmail,
                passwordHash,
            ]
        );

        // Получаем созданного пользователя.
        const user = userResult.rows[0];

        // Создаём основу slug.
        const slugBase = organizationName
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'organization';

        // Добавляем случайный суффикс.
        const organizationSlug =
            `${slugBase}-${crypto.randomBytes(4).toString('hex')}`;

        // Создаём организацию.
        const organizationResult = await client.query(
            `
            INSERT INTO organizations (
                name,
                slug
            )
            VALUES ($1, $2)
            RETURNING id, name, slug
            `,
            [
                organizationName.trim(),
                organizationSlug,
            ]
        );

        // Получаем созданную организацию.
        const organization = organizationResult.rows[0];

        // Назначаем пользователю роль владельца.
        await client.query(
            `
            INSERT INTO organization_members (
                organization_id,
                user_id,
                role
            )
            VALUES ($1, $2, $3)
            `,
            [
                organization.id,
                user.id,
                'owner',
            ]
        );
        // Создаём JWT-токен для нового пользователя.
const token = jwt.sign(
    {
        organizationId: String(organization.id),
        role: 'owner',
    },
    process.env.JWT_SECRET,
    {
        subject: String(user.id),
        expiresIn: '7d',
    }
);
        // Сохраняем все три записи.
        await client.query('COMMIT');
        transactionStarted = false;
    // Сохраняем JWT в защищённой cookie браузера.
res.cookie('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
});
        // Пока возвращаем результат регистрации.
        return res.status(201).json({
            message: 'Регистрация успешна',
            user,
            organization,
            role: 'owner',
        });

    } catch (error) {

    // Отменяем изменения, только если транзакция началась.
    if (transactionStarted) {
        await client.query('ROLLBACK');
    }

        console.error(
            'Ошибка регистрации:',
            error.message
        );

        // Обрабатываем конфликт уникального email.
        if (error.code === '23505') {
            return res.status(409).json({
                message: 'Пользователь с таким email уже зарегистрирован',
            });
        }

        return res.status(500).json({
            message: 'Ошибка сервера при регистрации',
        });

    } finally {

       if (client) {
    client.release();
}
    }
}

// Функция входа пользователя в CRM.
async function login(req, res) {
    try {
        // Получаем email и пароль из запроса.
        const { email, password } = req.body;

        // Проверяем, что оба поля заполнены.
        if (
            typeof email !== 'string' ||
            typeof password !== 'string' ||
            !email.trim() ||
            !password
        ) {
            return res.status(400).json({
                message: 'Введите email и пароль'
            });
        }

        // Приводим email к единому формату.
        const normalizedEmail = email.trim().toLowerCase();

        // Ищем пользователя и его организацию в базе.
           const result = await pool.query(
    `SELECT
        u.id,
        u.name,
        u.email,
        u.password_hash,
        u.is_blocked AS user_is_blocked,
        o.id AS organization_id,
        o.name AS organization_name,
        o.slug AS organization_slug,
        o.is_blocked AS organization_is_blocked,
        m.role,
        pa.role AS platform_role
    FROM users u
    JOIN organization_members m
        ON m.user_id = u.id
    JOIN organizations o
        ON o.id = m.organization_id
    LEFT JOIN platform_admins pa
        ON pa.user_id = u.id
    WHERE LOWER(TRIM(u.email)) = $1
    ORDER BY m.created_at ASC
    LIMIT 1`,
    [normalizedEmail]
);
        // Если пользователь не найден, возвращаем ошибку входа.
        if (result.rows.length === 0) {
            return res.status(401).json({
                message: 'Неверный email или пароль'
            });
        }

        // Получаем найденную запись.
const user = result.rows[0];

        // Проверяем, не заблокирован ли пользователь.
if (user.user_is_blocked) {
    return res.status(403).json({
        message: 'Ваш аккаунт заблокирован. Обратитесь в поддержку SKLAD.'
    });
}

// Проверяем блокировку организации.
// Super Admin сохраняет доступ к управлению платформой.
if (
    user.organization_is_blocked &&
    user.platform_role !== 'super_admin'
) {
    return res.status(403).json({
        message: 'Организация заблокирована. Обратитесь в поддержку SKLAD.'
    });
}

        // Сравниваем введённый пароль с хешем из базы.
        const passwordIsValid = await bcrypt.compare(
            password,
            user.password_hash
        );

        // Если пароль не совпадает, запрещаем вход.
        if (!passwordIsValid) {
            return res.status(401).json({
                message: 'Неверный email или пароль'
            });
        }

        // Создаём JWT-токен с данными пользователя и организации.
        const token = jwt.sign(
            {
                organizationId: String(user.organization_id),
                role: user.role
            },
            process.env.JWT_SECRET,
            {
                subject: String(user.id),
                expiresIn: '7d'
            }
        );

        // Устанавливаем токен в защищённую cookie.
        res.cookie('token', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
            maxAge: 7 * 24 * 60 * 60 * 1000,
            path: '/'
        });

        // Возвращаем информацию об успешно вошедшем пользователе.
        return res.status(200).json({
            message: 'Вход выполнен успешно',
            user: {
                id: user.id,
                name: user.name,
                email: user.email
            },
            organization: {
                id: user.organization_id,
                name: user.organization_name,
                slug: user.organization_slug
            },
            role: user.role
        });

    } catch (error) {
        // Записываем подробность ошибки в серверный терминал.
        console.error('Ошибка входа:', error.message);

        // Возвращаем клиенту общую ошибку.
        return res.status(500).json({
            message: 'Ошибка сервера при входе'
        });
    }
}

// Функция выхода пользователя из CRM.
function logout(req, res) {

    // Удаляем авторизационную cookie из браузера.
    res.clearCookie('token', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
        path: '/'
    });

    // Подтверждаем успешный выход.
    return res.status(200).json({
        message: 'Выход выполнен успешно'
    });
}

// Получаем данные текущего авторизованного пользователя.
async function getMe(req, res) {
    try {
        // Берём ID пользователя и организации из проверенного JWT.
        const userId = req.user.sub;
        const organizationId = req.user.organizationId;

        // Проверяем пользователя и его членство в организации.
        const result = await pool.query(
            `SELECT
                u.id,
                u.name,
                u.email,
                o.id AS organization_id,
                o.name AS organization_name,
                o.slug AS organization_slug,
                m.role,
                pa.role AS platform_role
             FROM users u
             JOIN organization_members m ON m.user_id = u.id
             JOIN organizations o ON o.id = m.organization_id
             LEFT JOIN platform_admins pa ON pa.user_id = u.id
             WHERE u.id = $1 AND o.id = $2
             LIMIT 1`,
            [userId, organizationId]
        );

        // Если пользователь или его членство не найдены.
        if (result.rows.length === 0) {
            return res.status(401).json({
                message: 'Пользователь или организация не найдены'
            });
        }

        // Получаем подтверждённые данные из базы.
        const user = result.rows[0];

        // Возвращаем информацию о текущем пользователе.
        return res.status(200).json({
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                platformRole: user.platform_role
            },
            organization: {
                id: user.organization_id,
                name: user.organization_name,
                slug: user.organization_slug
            },
            role: user.role
        });

    } catch (error) {
        // Выводим подробность ошибки в терминал сервера.
        console.error('Ошибка получения пользователя:', error.message);
        return res.status(500).json({
            message: 'Ошибка сервера'
        });
    }
}

// Вход в демо-версию CRM (создаёт демо-организацию автоматически при первом запуске).
async function demoLogin(req, res) {
    let client;
    let transactionStarted = false;

    try {
        client = await pool.connect();

        const demoEmail = 'demo@sklad-nk.ru';
        const demoSlug = 'demo-sklad';

        // Проверяем, существует ли уже демо-пользователь.
        let userResult = await client.query(
            `SELECT
                u.id,
                u.name,
                u.email,
                o.id AS organization_id,
                o.name AS organization_name,
                o.slug AS organization_slug,
                m.role
             FROM users u
             JOIN organization_members m ON m.user_id = u.id
             JOIN organizations o ON o.id = m.organization_id
             WHERE u.email = $1
             LIMIT 1`,
            [demoEmail]
        );

        let demoAccount;

        if (userResult.rows.length > 0) {
            demoAccount = userResult.rows[0];
        } else {
            // Если демо-аккаунта ещё нет — создаём его с тестовыми данными.
            await client.query('BEGIN');
            transactionStarted = true;

            const passwordHash = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10);

            const newUser = await client.query(
                `INSERT INTO users (name, email, password_hash)
                 VALUES ($1, $2, $3)
                 RETURNING id, name, email`,
                ['Демо-пользователь', demoEmail, passwordHash]
            );

            const newOrg = await client.query(
                `INSERT INTO organizations (name, slug)
                 VALUES ($1, $2)
                 RETURNING id, name, slug`,
                ['Демо-компания «АвтоМастер»', demoSlug]
            );

            const u = newUser.rows[0];
            const o = newOrg.rows[0];

            await client.query(
                `INSERT INTO organization_members (organization_id, user_id, role)
                 VALUES ($1, $2, 'owner')`,
                [o.id, u.id]
            );

            // Добавляем 3 тестовые услуги в конфигуратор демо-организации.
            await client.query(
                `INSERT INTO configurator_services (organization_id, name, description, price_from, price_to, sort_order)
                 VALUES
                 ($1, 'Компьютерная диагностика', 'Полная проверка электронных систем и чтение ошибок', 1500, 2500, 1),
                 ($1, 'Замена масла и фильтров', 'Замена масла в ДВС, масляного и воздушного фильтров', 1200, 2000, 2),
                 ($1, 'Ремонт ходовой части', 'Диагностика подвески и замена изношенных деталей', 3000, 12000, 3)`,
                [o.id]
            );

            // Добавляем 2 тестовые заявки в воронку, чтобы CRM не была пустой.
            await client.query(
                `INSERT INTO leads (organization_id, name, phone, business_type, goal, description, budget, price_from, price_to, source, status)
                 VALUES
                 ($1, 'Иван Петров (Toyota Camry)', '+7 914 123-45-67', 'Автосервис', 'Заявка через конфигуратор', 'Нужна диагностика и замена масла перед поездкой', 4000, 2700, 4500, 'universal_configurator', 'NEW'),
                 ($1, 'Сергей Николаев', '+7 924 987-65-43', 'Автосервис', 'Ремонт подвески', 'Стук спереди справа при проезде кочек', 8000, 3000, 12000, 'crm', 'CONTACTED')`,
                [o.id]
            );

            await client.query('COMMIT');
            transactionStarted = false;

            demoAccount = {
                id: u.id,
                name: u.name,
                email: u.email,
                organization_id: o.id,
                organization_name: o.name,
                organization_slug: o.slug,
                role: 'owner',
            };
        }

        // Создаём JWT-токен для демо-входа.
        const token = jwt.sign(
            {
                organizationId: String(demoAccount.organization_id),
                role: demoAccount.role,
            },
            process.env.JWT_SECRET,
            {
                subject: String(demoAccount.id),
                expiresIn: '1d',
            }
        );

        res.cookie('token', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
            maxAge: 24 * 60 * 60 * 1000,
            path: '/',
        });

        return res.status(200).json({
            message: 'Вход в демо-версию выполнен',
            user: {
                id: demoAccount.id,
                name: demoAccount.name,
                email: demoAccount.email,
            },
            organization: {
                id: demoAccount.organization_id,
                name: demoAccount.organization_name,
                slug: demoAccount.organization_slug,
            },
            role: demoAccount.role,
        });

    } catch (error) {
        if (transactionStarted) {
            await client.query('ROLLBACK');
        }
        console.error('Ошибка демо-входа:', error);
        return res.status(500).json({
            message: 'Не удалось запустить демо-версию',
        });
    } finally {
        if (client) {
            client.release();
        }
    }
}


// Экспортируем функцию регистрации.
module.exports = { register, login, logout, getMe, demoLogin };
