const { createTraceViewerClient } = require('../services/TraceViewerClient');
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TZ = /(?:Z|[+-]\d{2}:\d{2})$/;
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const DAY = 86400000;

function vietnamDateTime(value) {
    if (!LOCAL_DATE_TIME.test(value)) return NaN;
    const time = Date.parse(`${value}:00+07:00`);
    if (!Number.isFinite(time)) return NaN;
    // Reject calendar dates that JavaScript normalizes, such as February 30.
    const roundTrip = new Date(time + 7 * 60 * 60 * 1000).toISOString().slice(0, 16);
    return roundTrip === value ? time : NaN;
}

function searchRange(filters, currentTime) {
    const period = filters.period || (filters.start && filters.end ? 'legacy' : 'last24h');
    if (period === 'last24h') return [currentTime - DAY, currentTime];
    if (period === 'last7d') return [currentTime - 7 * DAY, currentTime];
    if (period === 'today') {
        const local = new Date(currentTime + 7 * 60 * 60 * 1000);
        const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - 7 * 60 * 60 * 1000;
        return [start, currentTime];
    }
    if (period === 'custom' && LOCAL_DATE_TIME.test(filters.custom_start) && LOCAL_DATE_TIME.test(filters.custom_end)) {
        return [vietnamDateTime(filters.custom_start), vietnamDateTime(filters.custom_end)];
    }
    if (period === 'legacy' && TZ.test(filters.start) && TZ.test(filters.end)) {
        return [Date.parse(filters.start), Date.parse(filters.end)];
    }
    return [NaN, NaN];
}

function createAdminTraceController({ database, client = createTraceViewerClient(), env = process.env, now = Date.now } = {}) {
    const attempts = new Map();
    const db = () => database || require('../core/database');
    const render = (res, values = {}) => res.render('admin/traces', { layout: 'layouts/admin', title: 'Agent traces', adminPage: 'traces', runs: [], filters: {}, message: '', ...values });
    return {
        index(req, res) { res.set('Cache-Control', 'no-store'); return render(res); },
        async search(req, res) {
            res.set('Cache-Control', 'no-store');
            const actor = req.user || req.session?.user;
            // Defense in depth; route also uses DB-backed ensureAdmin.
            if (!actor?.id || !(actor.role === 'admin' || Number(actor.role_id) === 1)) return res.status(403).send('Forbidden');
            const time = now();
            for (const [key, slot] of attempts) if (time >= slot.until) attempts.delete(key);
            const slot = attempts.get(String(actor.id)) || { count: 0, until: time + 60000 };
            if (++slot.count > 10) { res.set('Retry-After', '60'); return res.status(429).send('Too many searches'); }
            attempts.set(String(actor.id), slot);
            const body = req.body || {};
            const filters = {};
            for (const key of ['email', 'run_id', 'correlation_id', 'period', 'custom_start', 'custom_end', 'start', 'end']) {
                if (body[key] !== undefined && typeof body[key] !== 'string') return res.status(400).send('Invalid search');
                filters[key] = (body[key] || '').trim();
            }
            const { email, run_id, correlation_id } = filters;
            const [since, until] = searchRange(filters, time);
            if ((!email && !run_id && !correlation_id) || email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) || (run_id && !ID.test(run_id)) || (correlation_id && !ID.test(correlation_id)) || !Number.isFinite(since) || !Number.isFinite(until) || until <= since || until - since > 7 * DAY) return res.status(400).send('Provide a valid selector and time range up to seven days');
            try {
                let target = null;
                if (email) {
                    const [rows] = await db().query('SELECT id FROM users WHERE lower(email) = lower($1) LIMIT 2', [email]);
                    if (rows.length === 1) target = String(rows[0].id);
                }
                await db().query('INSERT INTO trace_search_audit (actor_id, target_id, query_kind, starts_at, ends_at, run_id, correlation_id) VALUES ($1,$2,$3,$4,$5,$6,$7)', [String(actor.id), target, email ? 'user' : 'run', new Date(since).toISOString(), new Date(until).toISOString(), run_id || null, correlation_id || null]);
                if (email && !target) return render(res, { filters, message: 'No matching traces in this range.' });
                const data = await client.search({ workspace_id: env.TRACE_WORKSPACE_ID || 'binh-loi', ...(target ? { principal_id: target } : {}), ...(run_id ? { run_id } : {}), ...(correlation_id ? { correlation_id } : {}), start: new Date(since).toISOString(), end: new Date(until).toISOString() });
                return render(res, { filters, runs: data.runs, message: data.runs.length ? '' : 'No matching traces in this range.' });
            } catch (error) {
                return res.status(error.response?.status === 413 ? 413 : 503).send(error.response?.status === 413 ? 'Narrow the search range or add a run ID.' : 'Trace search is temporarily unavailable.');
            }
        }
    };
}
module.exports = { ...createAdminTraceController(), createAdminTraceController };
