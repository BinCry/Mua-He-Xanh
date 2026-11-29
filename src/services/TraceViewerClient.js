const axios = require('axios');

function createTraceViewerClient({ env = process.env, httpClient = axios } = {}) {
    return { async search(query) {
        const url = new URL(env.TRACE_VIEWER_URL || 'http://127.0.0.1:8200');
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) throw new Error('TRACE_CONFIGURATION');
        if (!env.TRACE_VIEWER_USERNAME || !env.TRACE_VIEWER_PASSWORD) throw new Error('TRACE_CONFIGURATION');
        url.pathname = '/api/v1/traces/search';
        const response = await httpClient.post(url.toString(), query, {
            auth: { username: env.TRACE_VIEWER_USERNAME, password: env.TRACE_VIEWER_PASSWORD },
            timeout: 20000, proxy: false, maxRedirects: 0, maxContentLength: 16 * 1024 * 1024
        });
        if (!Array.isArray(response.data?.runs)) throw new Error('TRACE_RESPONSE');
        return response.data;
    } };
}
module.exports = { createTraceViewerClient };
