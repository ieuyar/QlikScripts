// Offline test of the request handling with stubbed Qlik calls: node test.js
'use strict';
const assert = require('assert');
const { sessionCookies, makeHandler } = require('./task-start-service.js');

const T = '11111111-2222-3333-4444-555555555555';
const config = { allowedOrigins: ['https://qlik.example.com'], minSecondsBetweenStarts: 30 };
const logs = [];
const started = [];
const qlik = {
    sessionUser: async (prefix, id) => (id === 'good' ? { directory: 'DOM', id: 'user1' } : null),
    userCanReadTask: async (user, taskId) => taskId === T,
    startTask: async (taskId) => { started.push(taskId); }
};
const handle = makeHandler(config, qlik, (l, t) => logs.push(l + ' ' + t));

function call(method, url, headers) {
    return new Promise((resolve) => {
        const res = {
            writeHead(s, h) { this.s = s; this.h = h; },
            end(b) { resolve({ status: this.s, headers: this.h, body: b ? JSON.parse(b) : null }); }
        };
        handle({ method, url, headers: headers || {} }, res);
    });
}

(async () => {
    assert.deepStrictEqual(sessionCookies('a=1; X-Qlik-Session=abc; X-Qlik-Session-hub=x%20y'),
        [{ prefix: '', id: 'abc' }, { prefix: 'hub', id: 'x y' }]);
    const ok = { origin: 'https://qlik.example.com', cookie: 'X-Qlik-Session=good' };
    let r = await call('POST', '/task/' + T + '/start', { cookie: 'X-Qlik-Session=good' });
    assert.strictEqual(r.status, 403, 'no origin');
    r = await call('POST', '/task/' + T + '/start', { origin: 'https://evil.example', cookie: 'X-Qlik-Session=good' });
    assert.strictEqual(r.status, 403, 'bad origin');
    r = await call('POST', '/task/' + T + '/start', { origin: 'https://qlik.example.com', cookie: 'X-Qlik-Session=bad' });
    assert.strictEqual(r.status, 401, 'bad session');
    r = await call('POST', '/task/aaaaaaaa-2222-3333-4444-555555555555/start', ok);
    assert.strictEqual(r.status, 403, 'not readable');
    r = await call('POST', '/task/nope/start', ok);
    assert.strictEqual(r.status, 400, 'bad id');
    r = await call('POST', '/task/' + T.toUpperCase() + '/start', ok);
    assert.strictEqual(r.status, 202); assert.strictEqual(r.body.started, true);
    assert.strictEqual(r.headers['Access-Control-Allow-Origin'], 'https://qlik.example.com');
    r = await call('POST', '/task/' + T + '/start', ok);
    assert.strictEqual(r.body.started, false, 'throttled');
    assert.deepStrictEqual(started, [T]);
    r = await call('OPTIONS', '/task/' + T + '/start', ok);
    assert.strictEqual(r.status, 204);
    console.log('all tests passed');
    console.log(logs.join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
