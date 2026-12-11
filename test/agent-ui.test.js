const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

let conversationSequence = 0;

function agentUi({ tab, scope, owner = 'customer' } = {}) {
    const window = {
        document: { createElement() {
            return {
                children: [], listeners: {}, disabled: false,
                append(child) { this.children.push(child); },
                setAttribute() {},
                addEventListener(name, handler) { this.listeners[name] = handler; }
            };
        } },
        sessionStorage: tab && {
            getItem: key => tab.get(key) || null,
            setItem: (key, value) => tab.set(key, value),
            removeItem: key => tab.delete(key)
        },
        location: { origin: 'https://www.dulichbinhloi.com' },
        crypto: { randomUUID() {
            conversationSequence += 1;
            return `00000000-0000-4000-8000-${String(conversationSequence).padStart(12, '0')}`;
        } }
    };
    window.document.currentScript = { dataset: { agentChatScope: scope, agentChatUser: owner } };
    const source = fs.readFileSync(path.join(__dirname, '../public/js/agent-chat-ui.js'), 'utf8');
    vm.runInNewContext(source, { window, URL });
    return window.HelpdeskAgentUI;
}

test('each page runtime owns a fresh AI conversation and reset rotates it', () => {
    const first = agentUi();
    const second = agentUi();
    const firstId = first.conversationId();
    assert.notEqual(firstId, second.conversationId());
    assert.deepEqual(
        JSON.parse(JSON.stringify(first.conversationHeaders())),
        { 'X-Agent-Conversation-ID': firstId }
    );
    first.beginConversation();
    assert.notEqual(first.conversationId(), firstId);
});

test('chat restores in the same tab and login session, and resets across sessions', () => {
    const tab = new Map();
    const login = { tab, scope: 'login-1' };
    const first = agentUi(login);
    first.save('customer', [
        { role: 'user', content: 'Ask about a workshop' },
        { role: 'assistant', content: 'Workshop options' },
        { role: 'assistant', loading: true }
    ]);
    const second = agentUi(login);
    assert.equal(second.conversationHeaders()['X-Agent-Conversation-ID'], first.conversationId());
    assert.deepEqual(Array.from(second.load('customer'), entry => entry.content),
        ['Ask about a workshop', 'Workshop options']);
    assert.equal(second.load('another-customer').length, 0);

    const resetId = second.beginConversation();
    assert.notEqual(resetId, first.conversationId());
    const third = agentUi(login);
    assert.equal(third.conversationId(), resetId);
    assert.equal(third.load('customer').length, 0);
    third.save('customer', [{ role: 'user', content: 'Private chat' }]);

    const nextLogin = agentUi({ tab, scope: 'login-2' });
    assert.notEqual(nextLogin.conversationId(), resetId);
    assert.equal(nextLogin.load('customer').length, 0);
    agentUi({ tab });
    assert.equal(tab.size, 0);
});

test('agent UI projects approval, completion and recoverable errors', () => {
    const ui = agentUi();
    const approval = ui.project({
        type: 'approval_pending', message: 'Chờ duyệt',
        actionPreview: { summary: 'Đơn giao thiếu hàng' }
    });
    assert.equal(approval.preview, 'Đơn giao thiếu hàng');
    assert.equal(approval.actions.length, 0);
    assert.doesNotMatch(approval.content, /Mã bàn giao|liên hệ nhân viên/i);

    const completed = ui.project({
        type: 'action_completed',
        action: 'create_support_ticket',
        message: 'Đã tạo',
        referenceId: 'ticket-123'
    });
    assert.equal(completed.reference, 'ticket-123');
    assert.equal(completed.content, 'Đã gửi phản ánh #ticket-123, đang chờ nhân viên xử lý.');

    const retry = ui.project({ type: 'temporarily_unavailable', message: 'Thử lại sau', retryable: true });
    assert.deepEqual(Array.from(retry.actions, action => action.type), ['retry', 'request_handoff']);
    const terminal = ui.project({ type: 'temporarily_unavailable', message: 'Tạm dừng', retryable: false });
    assert.deepEqual(Array.from(terminal.actions, action => action.type), ['request_handoff']);
});

test('recoverable errors preserve server actions without duplicate buttons', () => {
    const ui = agentUi();
    const entry = ui.project({
        type: 'temporarily_unavailable',
        retryable: true,
        suggestedActions: [
            { type: 'retry', label: 'Retry request' },
            { type: 'request_handoff', label: 'Contact staff' }
        ]
    });
    assert.deepEqual(Array.from(entry.actions, action => action.label), ['Retry request', 'Contact staff']);
});

test('ticket questions preserve choices and confirmation controls send only once', () => {
    const ui = agentUi();
    const question = ui.project({ type: 'clarification_required', question: 'Chọn buổi', options: ['Buổi A', 'Buổi B'], allowFreeText: false });
    ui.save('customer', [question]);
    assert.equal(ui.choiceOnly(ui.load('customer')), true);
    const entry = ui.project({ type: 'confirmation_required', message: 'Kiểm tra', confirmationId: 'draft-1', actionPreview: { summary: 'Khách phản ánh...' } });
    const bubble = { children: [], append(child) { this.children.push(child); } };
    const sent = [];
    ui.appendTicketControls(bubble, entry, [entry], false, message => sent.push(message));
    const buttons = bubble.children[0].children;
    assert.deepEqual(Array.from(buttons, button => button.textContent), ['1. Xác nhận gửi', '2. Sửa nội dung', '3. Hủy']);
    buttons[0].listeners.click();
    buttons[0].listeners.click();
    buttons[2].listeners.click();
    assert.deepEqual(sent, ['Xác nhận gửi']);
    assert.equal(entry.confirmationId, 'draft-1');
    assert.equal(ui.choiceOnly([entry]), false);
});

test('handoff clarification shows the reviewed summary before its question', () => {
    const ui = agentUi();
    const entry = ui.project({
        type: 'clarification_required',
        question: 'Bạn có muốn gửi cho nhân viên không?',
        summary: 'Bản tóm tắt sẽ gửi cho nhân viên:\n- Vấn đề: Trễ giờ',
        previewId: 'preview-1',
        options: ['Gửi cho nhân viên', 'Để sau'],
        allowFreeText: false
    });
    assert.equal(entry.content, 'Bản tóm tắt sẽ gửi cho nhân viên:\n- Vấn đề: Trễ giờ\n\nBạn có muốn gửi cho nhân viên không?');
    assert.deepEqual(Array.from(entry.options), ['Gửi cho nhân viên', 'Để sau']);
});

test('handoff choice preserves and submits its preview identifier', () => {
    const ui = agentUi();
    const entry = ui.project({
        type: 'clarification_required',
        question: 'Send this summary?',
        summary: 'Reviewed handoff summary',
        previewId: 'preview-1',
        options: ['Send to staff', 'Later'],
        allowFreeText: false
    });
    assert.equal(entry.previewId, 'preview-1');

    ui.save('customer', [entry]);
    const restored = ui.load('customer')[0];
    assert.equal(restored.previewId, 'preview-1');

    const bubble = { children: [], append(child) { this.children.push(child); } };
    const sent = [];
    ui.appendTicketControls(bubble, restored, [restored], false, (message, options) => sent.push({ message, options }));
    bubble.children[0].children[0].listeners.click();
    assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{
        message: 'Send to staff',
        options: { handoffPreviewId: 'preview-1' }
    }]);
});

test('both chat surfaces forward a handoff preview identifier with the selected option', () => {
    for (const relativePath of [
        '../src/views/chat/index.ejs',
        '../src/views/layouts/main.ejs'
    ]) {
        const source = fs.readFileSync(path.join(__dirname, relativePath), 'utf8');
        assert.match(source, /handoffPreviewId\s*=\s*''/);
        assert.match(source, /\.\.\.\(handoffPreviewId \? \{ handoffPreviewId \} : \{\}\)/);
    }
});

test('previous ticket controls stay disabled when another turn has started', () => {
    const ui = agentUi();
    const entry = ui.project({ type: 'clarification_required', question: 'Chọn', options: ['A'] });
    const bubble = { children: [], append(child) { this.children.push(child); } };
    ui.appendTicketControls(bubble, entry, [entry, { role: 'user', content: 'A' }], false, () => assert.fail('stale choice'));
    assert.equal(bubble.children[0].children[0].disabled, true);
    bubble.children[0].children[0].listeners.click();
});

test('citation links allow safe source URLs and refuse unsafe schemes', () => {
    const ui = agentUi();
    assert.equal(ui.citationUrl('/explore/binh-loi'), '/explore/binh-loi');
    assert.equal(ui.citationUrl('https://example.org/reference'), 'https://example.org/reference');
    assert.equal(ui.citationUrl('javascript:alert(1)'), null);
    assert.equal(ui.citationUrl('http://example.org/reference'), null);
    assert.equal(ui.citationUrl('//example.org/reference'), null);
    assert.equal(ui.citationUrl('https://user:pass@example.org/reference'), null);
});

test('both chat views distinguish plain sources from internal and external citation links', () => {
    const ui = agentUi();
    const origin = 'https://www.dulichbinhloi.com';
    for (const template of ['../src/views/chat/index.ejs', '../src/views/layouts/main.ejs']) {
        const view = fs.readFileSync(path.join(__dirname, template), 'utf8');
        const renderSource = view.match(/const href = safe(?:Floating)?AgentCitationUrl\(citation\?\.url\);[\s\S]*?sources\.append\(source\);/);
        assert.ok(renderSource, template);
        function render(url) {
            const nodes = [];
            vm.runInNewContext(renderSource[0], {
                citation: { url },
                title: 'Workshop booking',
                titleText: 'Workshop booking',
                safeAgentCitationUrl: ui.citationUrl,
                safeFloatingAgentCitationUrl: ui.citationUrl,
                window: { location: { origin } },
                document: { createElement: tag => ({ tag }) },
                sources: { append: node => nodes.push(node) },
                URL
            });
            return nodes[0];
        }

        for (const url of [null, 'javascript:void(0)']) {
            const plain = render(url);
            assert.equal(plain.tag, 'span');
            assert.equal(plain.textContent, 'Workshop booking');
            assert.doesNotMatch(plain.className, /underline/);
            assert.equal(plain.href, undefined);
        }

        for (const url of ['/explore/chua-thanh-tam', origin + '/workshops/a']) {
            const internal = render(url);
            assert.equal(internal.tag, 'a');
            assert.equal(new URL(internal.href, origin).href, new URL(url, origin).href);
            assert.equal(internal.target, undefined);
        }

        const external = render('https://example.org/reference');
        assert.equal(external.tag, 'a');
        assert.equal(external.target, '_blank');
        assert.equal(external.rel, 'noopener noreferrer');
    }
});

test('history is scoped to a user, omits loading messages and bounds handoff text', () => {
    const ui = agentUi();
    ui.save('customer-1', [
        { role: 'user', content: 'Tôi cần giúp về đơn hàng' },
        { role: 'assistant', loading: true },
        { role: 'assistant', content: 'Tôi sẽ chuyển nhân viên.' }
    ]);
    assert.equal(ui.load('customer-1').length, 2);
    assert.equal(ui.load('customer-2').length, 0);
    const summary = ui.handoffSummary(ui.load('customer-1'));
    assert.match(summary, /Khách: Tôi cần giúp về đơn hàng/);
    assert.ok(summary.length <= 700);
});

test('page memory and staff handoff redact common credential patterns', () => {
    const ui = agentUi();
    const secret = 'sk-1234567890abcdefghijklmnop';
    const messages = [{ role: 'user', content: `Token: ${secret} và Bearer sample-private-token` }];
    ui.save('customer-1', messages);
    assert.doesNotMatch(JSON.stringify(ui.load('customer-1')), /sk-123456|sample-private-token/);
    assert.doesNotMatch(ui.handoffSummary(messages), /sk-123456|sample-private-token/);
});

test('handoff preserves an intact review receipt and clear removes local transcript', () => {
    const ui = agentUi();
    const receipt = `ar1.${'A'.repeat(1200)}`;
    const messages = [
        { role: 'user', content: 'Tôi cần tạo phiếu hỗ trợ' },
        ui.project({ type: 'approval_pending', message: 'Chờ duyệt', approvalId: 'pause-1',
            actionPreview: { summary: 'Tạo phiếu' }, reviewReceipt: receipt })
    ];
    ui.save('customer-1', messages);
    const summary = ui.handoffSummary(ui.load('customer-1'));
    assert.ok(summary.endsWith(receipt));
    assert.ok(summary.length <= 2000);
    ui.clear('customer-1');
    assert.equal(ui.load('customer-1').length, 0);
});
