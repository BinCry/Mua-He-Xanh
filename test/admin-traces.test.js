const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdminTraceController } = require('../src/controllers/AdminTraceController');
const { createTraceViewerClient } = require('../src/services/TraceViewerClient');
function response() { return { code: 200, set() {}, status(n) { this.code = n; return this; }, send(v) { this.body = v; return this; }, render(view, data) { this.view = view; this.data = data; return this; } }; }
const filters = { email: 'Somebody@example.com', start: '2026-11-29T00:00:00Z', end: '2026-11-30T00:00:00Z' };
const admin = { id: 'admin-id', role: 'admin' };
test('time presets and custom Vietnamese dates produce UTC viewer bounds', async () => {
    const now = Date.parse('2026-11-29T03:00:00Z');
    const queries = [];
    const controller = createAdminTraceController({ now: () => now,
        database: { async query() { return [[]]; } },
        client: { async search(query) { queries.push(query); return { runs: [] }; } } });
    for (const [period, start, end] of [
        ['last24h', '2026-11-28T03:00:00.000Z', '2026-11-29T03:00:00.000Z'],
        ['today', '2026-11-28T17:00:00.000Z', '2026-11-29T03:00:00.000Z'],
        ['last7d', '2026-11-22T03:00:00.000Z', '2026-11-29T03:00:00.000Z'],
        ['custom', '2026-11-29T02:00:00.000Z', '2026-11-29T04:00:00.000Z']
    ]) {
        const res = response();
        await controller.search({ user: admin, body: { run_id: 'r1', period,
            custom_start: '2026-11-29T09:00', custom_end: '2026-11-29T11:00' } }, res);
        assert.equal(res.code, 200);
        assert.equal(queries.at(-1).start, start);
        assert.equal(queries.at(-1).end, end);
        assert.equal(res.data.filters.period, period);
    }
    for (const body of [
        { period: 'custom', custom_start: '2026-02-30T09:00', custom_end: '2026-03-03T09:00' },
        { period: 'custom', custom_start: '2026-11-29T11:00', custom_end: '2026-11-29T09:00' },
        { period: 'custom', custom_start: '2026-11-01T09:00', custom_end: '2026-11-29T09:00' },
        { period: 'invalid' }
    ]) {
        const res = response();
        await controller.search({ user: admin, body: { run_id: 'r1', ...body } }, res);
        assert.equal(res.code, 400);
    }
});
test('email lookup sends canonical ID only and persists audit before query', async () => {
    const calls = [];
    const controller = createAdminTraceController({ database: { async query(sql, args) { calls.push({ sql, args }); return [sql.startsWith('SELECT') ? [{ id: 'canonical-id' }] : []]; } }, client: { async search(query) { calls.push(query); return { runs: [{ run_id: 'run-1', spans: [] }] }; } } });
    const res = response(); await controller.search({ user: admin, body: filters }, res);
    assert.equal(res.code, 200); assert.equal(res.data.runs.length, 1);
    assert.equal(calls[2].principal_id, 'canonical-id'); assert.equal(calls[2].email, undefined);
    assert.match(calls[1].sql, /^INSERT/); assert.ok(!calls[1].args.includes(filters.email));
});
test('unknown user gives same empty result and never queries viewer', async () => {
    const controller = createAdminTraceController({ database: { async query() { return [[]]; } }, client: { search() { assert.fail('must not access viewer'); } } });
    const res = response(); await controller.search({ user: admin, body: filters }, res);
    assert.equal(res.data.message, 'No matching traces in this range.');
});
test('audit failure blocks access', async () => {
    const controller = createAdminTraceController({ database: { async query(sql) { if (sql.startsWith('INSERT')) throw Error('DB failed'); return [[{ id: 'user' }]]; } }, client: { search() { assert.fail(); } } });
    const res = response(); await controller.search({ user: admin, body: filters }, res); assert.equal(res.code, 503);
});
test('non-admin, invalid intervals, object selectors are refused', async () => {
    const controller = createAdminTraceController({ database: { query() { assert.fail(); } } });
    for (const [user, body, code] of [[{ id: 'user', role: 'user' }, filters, 403], [admin, { ...filters, end: '2026-12-30T00:00:00Z' }, 400], [admin, { ...filters, email: {} }, 400], [admin, { ...filters, start: '2026-11-29T00:00:00' }, 400]]) {
        const res = response(); await controller.search({ user, body }, res); assert.equal(res.code, code);
    }
});
test('per-admin rate limit blocks eleventh attempt', async () => {
    const controller = createAdminTraceController({ database: { async query() { return [[]]; } } });
    for (let i = 0; i < 11; ++i) { const res = response(); await controller.search({ user: admin, body: filters }, res); assert.equal(res.code, i === 10 ? 429 : 200); }
});
test('client forbids credentialed URL, remote HTTP and follows no redirects', async () => {
    for (const url of ['http://remote.example', 'https://a:b@example.com', 'https://example.com?x=y']) {
        await assert.rejects(createTraceViewerClient({ env: { TRACE_VIEWER_URL: url } }).search({}));
    }
    let config;
    const client = createTraceViewerClient({ env: { TRACE_VIEWER_USERNAME: 'admin', TRACE_VIEWER_PASSWORD: 'secret' }, httpClient: { async post(url, body, options) { config = options; return { data: { runs: [] } }; } } });
    assert.deepEqual(await client.search({ run_id: 'a' }), { runs: [] });
    assert.equal(config.maxRedirects, 0); assert.equal(config.proxy, false);
});
