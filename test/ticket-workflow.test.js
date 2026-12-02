const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { createHelpdeskAgentClient, AgentServiceError } = require('../src/services/HelpdeskAgentClient');
const { createTicketController } = require('../src/controllers/TicketController');

const TOKEN = 'ticket-test-service-token-at-least-32-characters';
function response() {
    return { statusCode: 200, body: null, headers: {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return body; }, setHeader(name, value) { this.headers[name] = value; }, render(view, data) { this.rendered = { view, data }; return this.rendered; } };
}

test('ticket client calls lifecycle APIs with server-owned credentials and identity', async () => {
    const calls = [];
    const client = createHelpdeskAgentClient({
        env: { AI_SERVICE_CHAT_URL: 'http://127.0.0.1:8100/api/v1/chat', AI_SERVICE_AUTH_TOKEN: TOKEN },
        httpClient: { async request(config) { calls.push(config); return { data: { success: true, data: config.method === 'GET' ? { items: [] } : { ticketId: 'TKT-1' } } }; } }
    });
    const identity = { principalId: 'admin-1', principalRole: 'admin', requestId: 'request-1' };
    await client.adminTickets({ ...identity, status: 'open', offset: 0, limit: 25 });
    await client.assignTicket({ ...identity, ticketId: 'TKT-1' });
    await client.updateTicketStatus({ ...identity, ticketId: 'TKT-1', status: 'resolved' });
    assert.equal(new URL(calls[0].url).pathname, '/api/v1/admin/tickets');
    assert.equal(new URL(calls[0].url).searchParams.get('status'), 'open');
    assert.equal(calls[0].headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(calls[0].headers['X-Principal-ID'], 'admin-1');
    assert.equal(calls[1].method, 'POST');
    assert.equal(new URL(calls[1].url).pathname, '/api/v1/admin/tickets/TKT-1/assign');
    assert.equal(calls[2].method, 'PATCH');
    assert.deepEqual(calls[2].data, { status: 'resolved' });
    assert.equal(calls.every(call => call.proxy === false && call.maxRedirects === 0), true);
});
test('customer ticket controller forwards trusted session identity', async () => {
    let forwarded;
    const controller = createTicketController({ client: { async myTickets(input) { forwarded = input; return { items: [{ ticketId: 'TKT-2', status: 'open' }] }; } } });
    const res = response();
    await controller.mine({ query: { status: 'open', limit: '20' }, user: { id: 'customer-7', role: 'user' }, body: { principalId: 'attacker' } }, res);
    assert.equal(forwarded.principalId, 'customer-7');
    assert.equal(forwarded.principalRole, 'customer');
    assert.equal(forwarded.status, 'open');
    assert.equal(forwarded.limit, 20);
    assert.deepEqual(res.body.data.items, [{ ticketId: 'TKT-2', status: 'open' }]);
    assert.equal(res.headers['Cache-Control'], 'no-store');
});

test('admin controller enforces role and maps concurrent transitions safely', async () => {
    const controller = createTicketController({ client: { async assignTicket() { throw new AgentServiceError('TICKET_CONFLICT'); } } });
    const forbidden = response();
    await controller.assign({ params: { id: 'TKT-1' }, user: { id: 'customer-1', role: 'user' } }, forbidden);
    assert.equal(forbidden.statusCode, 403);
    const conflict = response();
    await controller.assign({ params: { id: 'TKT-1' }, user: { id: 'admin-1', role: 'admin' } }, conflict);
    assert.equal(conflict.statusCode, 409);
    assert.equal(conflict.body.code, 'TICKET_CONFLICT');
    assert.doesNotMatch(JSON.stringify(conflict.body), /Bearer|token/i);
});

test('ticket UI exposes draft confirmation, receipt and lifecycle screens', () => {
    const controls = fs.readFileSync(path.join(__dirname, '../public/js/agent-chat-ui.js'), 'utf8');
    const chat = fs.readFileSync(path.join(__dirname, '../src/views/chat/index.ejs'), 'utf8');
    const floating = fs.readFileSync(path.join(__dirname, '../src/views/layouts/main.ejs'), 'utf8');
    const mine = fs.readFileSync(path.join(__dirname, '../src/views/tickets/index.ejs'), 'utf8');
    const admin = fs.readFileSync(path.join(__dirname, '../src/views/admin/tickets.ejs'), 'utf8');
    assert.match(controls, /Xác nhận gửi/);
    assert.match(controls, /create_support_ticket/);
    assert.match(controls, /view_my_tickets/);
    assert.match(controls, /output\?\.referenceId/);
    for (const source of [chat, floating]) {
        assert.match(source, /Bản nháp phiếu hỗ trợ/);
        assert.match(source, /view_my_tickets/);
        assert.match(source, /href = '\/tickets'/);
        assert.match(source, /showResponse = !hidden/);
        assert.match(source, /if \(showResponse\).*loading: true/);
    }
    assert.match(mine, /\/api\/tickets\/mine/);
    assert.match(mine, /document\.addEventListener\('DOMContentLoaded'/);
    assert.doesNotMatch(mine, /Tạo yêu cầu trong chat/);
    assert.match(admin, /\/api\/admin\/tickets/);
    assert.match(admin, /document\.addEventListener\('DOMContentLoaded'/);
    assert.match(admin, /\/assign/);
    assert.match(admin, /status:next/);
});
