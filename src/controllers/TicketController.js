const { v4: uuidv4 } = require('uuid');
const { trustedPrincipal } = require('./AgentChatController');
const { createHelpdeskAgentClient } = require('../services/HelpdeskAgentClient');

const TICKET_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const STATUSES = new Set(['open', 'in_progress', 'resolved']);

function createTicketController({ client = createHelpdeskAgentClient() } = {}) {
    function query(req, res, { admin = false } = {}) {
        const principal = trustedPrincipal(req, res);
        if (!principal) return null;
        if (admin && principal.principalRole !== 'admin') {
            res.status(403).json({ success: false, code: 'TICKET_FORBIDDEN', message: 'Bạn không có quyền quản lý phiếu hỗ trợ.' });
            return null;
        }
        const rawStatus = String(req.query?.status || '').trim().toLowerCase();
        if (rawStatus && !STATUSES.has(rawStatus)) {
            res.status(400).json({ success: false, code: 'TICKET_INVALID', message: 'Trạng thái phiếu không hợp lệ.' });
            return null;
        }
        const offset = Number(req.query?.offset || 0);
        const limit = Number(req.query?.limit || (admin ? 100 : 50));
        if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
            res.status(400).json({ success: false, code: 'TICKET_INVALID', message: 'Tham số phân trang không hợp lệ.' });
            return null;
        }
        return { ...principal, status: rawStatus || undefined, offset, limit, requestId: uuidv4() };
    }

    function ticketId(req, res) {
        const value = String(req.params?.id || '').trim();
        if (!TICKET_ID.test(value)) {
            res.status(400).json({ success: false, code: 'TICKET_INVALID', message: 'Mã phiếu không hợp lệ.' });
            return null;
        }
        return value;
    }

    function failure(res, error) {
        const status = error?.code === 'TICKET_NOT_FOUND' ? 404
            : error?.code === 'TICKET_FORBIDDEN' ? 403
                : error?.code === 'TICKET_CONFLICT' ? 409
                    : error?.code === 'TICKET_INVALID' ? 400 : 503;
        const message = status === 404 ? 'Không tìm thấy phiếu hỗ trợ.'
            : status === 403 ? 'Bạn không có quyền xem hoặc xử lý phiếu này.'
                : status === 409 ? 'Phiếu đã được người khác cập nhật. Vui lòng tải lại danh sách.'
                    : status === 400 ? 'Yêu cầu cập nhật phiếu không hợp lệ.'
                        : 'Dịch vụ phiếu hỗ trợ tạm thời không khả dụng.';
        return res.status(status).json({ success: false, code: status === 503 ? 'TICKET_UNAVAILABLE' : error.code, message });
    }

    return {
        minePage(req, res) {
            res.setHeader('Cache-Control', 'no-store');
            return res.render('tickets/index', { title: 'Phiếu hỗ trợ của tôi', layout: 'layouts/main' });
        },
        adminPage(req, res) {
            res.setHeader('Cache-Control', 'no-store');
            return res.render('admin/tickets', { title: 'Phiếu hỗ trợ', layout: 'layouts/admin', adminPage: 'tickets' });
        },
        async mine(req, res) {
            const input = query(req, res);
            if (!input) return;
            res.setHeader('Cache-Control', 'no-store');
            try { return res.json({ success: true, data: await client.myTickets(input) }); }
            catch (error) { return failure(res, error); }
        },
        async detail(req, res) {
            const principal = trustedPrincipal(req, res);
            if (!principal) return;
            const id = ticketId(req, res);
            if (!id) return;
            res.setHeader('Cache-Control', 'no-store');
            try { return res.json({ success: true, data: await client.ticket({ ticketId: id, ...principal, requestId: uuidv4() }) }); }
            catch (error) { return failure(res, error); }
        },
        async adminList(req, res) {
            const input = query(req, res, { admin: true });
            if (!input) return;
            res.setHeader('Cache-Control', 'no-store');
            try { return res.json({ success: true, data: await client.adminTickets(input) }); }
            catch (error) { return failure(res, error); }
        },
        async assign(req, res) {
            const principal = trustedPrincipal(req, res);
            if (!principal) return;
            if (principal.principalRole !== 'admin') return res.status(403).json({ success: false, code: 'TICKET_FORBIDDEN' });
            const id = ticketId(req, res);
            if (!id) return;
            try { return res.json({ success: true, data: await client.assignTicket({ ticketId: id, ...principal, requestId: uuidv4() }) }); }
            catch (error) { return failure(res, error); }
        },
        async updateStatus(req, res) {
            const principal = trustedPrincipal(req, res);
            if (!principal) return;
            if (principal.principalRole !== 'admin') return res.status(403).json({ success: false, code: 'TICKET_FORBIDDEN' });
            const id = ticketId(req, res);
            if (!id) return;
            const status = String(req.body?.status || '').trim().toLowerCase();
            if (status !== 'resolved') return res.status(400).json({ success: false, code: 'TICKET_INVALID', message: 'Chỉ có thể hoàn tất phiếu đang xử lý.' });
            try { return res.json({ success: true, data: await client.updateTicketStatus({ ticketId: id, status, ...principal, requestId: uuidv4() }) }); }
            catch (error) { return failure(res, error); }
        }
    };
}

module.exports = { ...createTicketController(), createTicketController };
