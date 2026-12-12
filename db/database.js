// Получаем Pool из библиотеки pg.
// Pool управляет подключениями к PostgreSQL.
const { Pool } = require('pg');

// Загружаем переменные из файла .env.
require('dotenv').config();

// Создаём пул подключения к PostgreSQL.
const pool = new Pool({
    // Берём строку подключения из .env.
    connectionString: process.env.DATABASE_URL,

    // Обязательно для облачных БД (Neon / Render), чтобы не обрывалось SSL-соединение.
    ssl: {
        rejectUnauthorized: false,
    },

    // Максимум 10 одновременных подключений.
    max: 10,
    maxUses: 3,
    // Закрываем простаивающее соединение через 10 секунд (раньше, чем его сбросит облако).
    idleTimeoutMillis: 10000,

    // Даём 15 секунд на подключение, если база "просыпается" после сна.
    connectionTimeoutMillis: 15000,

    // Разрешаем TCP keep-alive.
    keepAlive: true,

    // Начинаем keep-alive через 10 секунд.
    keepAliveInitialDelayMillis: 10000,
});

// Если Pool обнаружил ошибку у фонового соединения,
// выводим её в терминал без падения всего сервера.
pool.on('error', (err) => {
    console.error('⚠️ Ошибка фонового соединения PostgreSQL:', err.message);
});

const originalConnect = pool.connect.bind(pool);
pool.connect = (...args) => {
    const res = originalConnect(...args);
    if (res && typeof res.then === 'function') {
        return res.then((client) => {
            if (client && typeof client.on === 'function') {
                client.on('error', (err) => {
                    console.error('⚠️ Ошибка клиента PostgreSQL:', err.message);
                });
            }
            return client;
        });
    }
    return res;
};



// Экспортируем Pool.
module.exports = pool;
