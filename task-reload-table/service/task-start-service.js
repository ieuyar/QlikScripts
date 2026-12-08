/*
Task Start Service for the Task Reload Table extension

Starts Qlik Sense reload tasks on behalf of hub users, so users do not need the
right (or a Professional license) to start tasks through the QRS API themselves.

For every request it:
  1. accepts it only from an allowed page (Origin check),
  2. finds out who the user is from their Qlik session cookie (Qlik Proxy API),
  3. asks QRS, as that user, whether they can read the task (security rules apply),
  4. starts the task as the service user and writes a line to the log.

Runs with plain Node.js (no packages), e.g. the node.exe that ships with Qlik Sense.
Settings: config.json next to this file (see config.example.json).

(c) 2026 Etem Uyar - Etem Visuals - MIT License
*/
'use strict';

const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CONFIG_FILE = process.env.TASK_START_CONFIG || path.join(__dirname, 'config.json');
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- Settings ----------

function loadConfig(file) {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    const need = ['port', 'allowedOrigins', 'qlikCertificates'];
    need.forEach(function (k) {
        if (c[k] === undefined) {
            throw new Error('config.json: "' + k + '" is missing');
        }
    });
    c.qlikHost = c.qlikHost || 'localhost';
    c.qrsPort = c.qrsPort || 4242;
    c.qpsPort = c.qpsPort || 4243;
    c.serviceUser = c.serviceUser || { directory: 'INTERNAL', id: 'sa_repository' };
    c.minSecondsBetweenStarts = c.minSecondsBetweenStarts === undefined ? 30 : c.minSecondsBetweenStarts;
    c.logFile = c.logFile || path.join(__dirname, 'task-start-service.log');
    c.allowedOrigins = c.allowedOrigins.map(function (o) { return o.replace(/\/+$/, '').toLowerCase(); });
    return c;
}

// ---------- Log ----------

function makeLogger(file) {
    return function log(level, text, fields) {
        const parts = [new Date().toISOString(), level, text];
        if (fields) {
            Object.keys(fields).forEach(function (k) {
                parts.push(k + '=' + fields[k]);
            });
        }
        const line = parts.join('\t');
        try {
            fs.appendFileSync(file, line + '\n');
        } catch (e) {
            // log file not writable: keep running, console still has it
        }
        console.log(line);
    };
}

// ---------- Calls to Qlik (certificate authentication) ----------

function makeQlik(config) {
    const certDir = config.qlikCertificates;
    const tls = {
        cert: fs.readFileSync(path.join(certDir, 'client.pem')),
        key: fs.readFileSync(path.join(certDir, 'client_key.pem')),
        ca: fs.readFileSync(path.join(certDir, 'root.pem')),
        // Qlik's own certificates are issued for the machine name, not "localhost"
        checkServerIdentity: function () { return undefined; }
    };

    function call(method, port, apiPath, user) {
        const xrf = crypto.randomBytes(8).toString('hex');
        const sep = apiPath.indexOf('?') > -1 ? '&' : '?';
        return new Promise(function (resolve, reject) {
            const req = https.request(Object.assign({
                host: config.qlikHost,
                port: port,
                method: method,
                path: apiPath + sep + 'xrfkey=' + xrf,
                headers: {
                    'X-Qlik-Xrfkey': xrf,
                    'X-Qlik-User': 'UserDirectory=' + user.directory + ';UserId=' + user.id,
                    'Content-Type': 'application/json',
                    'Content-Length': 0
                },
                timeout: 15000
            }, tls), function (res) {
                let body = '';
                res.setEncoding('utf8');
                res.on('data', function (d) { body += d; });
                res.on('end', function () {
                    let data = null;
                    try { data = body ? JSON.parse(body) : null; } catch (e) { data = body; }
                    resolve({ status: res.statusCode, data: data });
                });
            });
            req.on('timeout', function () { req.destroy(new Error('timeout')); });
            req.on('error', reject);
            req.end();
        });
    }

    return {
        // Who owns this proxy session? (null = unknown or expired)
        sessionUser: function (prefix, sessionId) {
            const p = prefix ? '/qps/' + encodeURIComponent(prefix) : '/qps';
            return call('GET', config.qpsPort, p + '/session/' + encodeURIComponent(sessionId), config.serviceUser)
                .then(function (r) {
                    if (r.status !== 200 || !r.data || !r.data.UserId) {
                        return null;
                    }
                    return { directory: r.data.UserDirectory, id: r.data.UserId };
                });
        },
        // Can this user read the task? (QRS applies the security rules for that user)
        userCanReadTask: function (user, taskId) {
            return call('GET', config.qrsPort, '/qrs/reloadtask/' + taskId, user)
                .then(function (r) { return r.status === 200; });
        },
        startTask: function (taskId) {
            return call('POST', config.qrsPort, '/qrs/task/' + taskId + '/start', config.serviceUser)
                .then(function (r) {
                    if (r.status < 200 || r.status > 299) {
                        const e = new Error('QRS answered ' + r.status);
                        e.status = r.status;
                        throw e;
                    }
                });
        }
    };
}

// ---------- Request handling ----------

// Qlik session cookies: "X-Qlik-Session" (default virtual proxy) or
// "X-Qlik-Session-<suffix>" (other virtual proxies; the suffix is the cookie
// header name set in QMC, usually the prefix)
function sessionCookies(header) {
    const found = [];
    String(header || '').split(';').forEach(function (part) {
        const i = part.indexOf('=');
        if (i < 0) {
            return;
        }
        const name = part.slice(0, i).trim();
        const value = part.slice(i + 1).trim();
        const m = /^X-Qlik-Session(?:-(.+))?$/i.exec(name);
        if (m && value) {
            found.push({ prefix: m[1] || '', id: decodeURIComponent(value) });
        }
    });
    return found;
}

function makeHandler(config, qlik, log) {
    const lastStart = {}; // taskId -> time of the last start through this service

    function send(res, origin, status, body) {
        const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
        if (origin) {
            headers['Access-Control-Allow-Origin'] = origin;
            headers['Access-Control-Allow-Credentials'] = 'true';
            headers['Access-Control-Allow-Methods'] = 'POST, GET, OPTIONS';
            headers['Vary'] = 'Origin';
        }
        res.writeHead(status, headers);
        res.end(JSON.stringify(body));
    }

    async function findUser(cookieHeader) {
        const cookies = sessionCookies(cookieHeader);
        for (const c of cookies) {
            const user = await qlik.sessionUser(c.prefix, c.id).catch(function () { return null; });
            if (user) {
                return user;
            }
        }
        return null;
    }

    return async function handle(req, res) {
        const originRaw = req.headers.origin || '';
        const origin = originRaw.replace(/\/+$/, '').toLowerCase();
        const allowed = config.allowedOrigins.indexOf(origin) > -1;
        const replyOrigin = allowed ? originRaw : null;
        const url = new URL(req.url, 'https://localhost');

        if (req.method === 'OPTIONS') {
            return send(res, replyOrigin, allowed ? 204 : 403, {});
        }
        if (req.method === 'GET' && url.pathname === '/health') {
            return send(res, replyOrigin, 200, { ok: true });
        }

        const m = /^\/task\/([^/]+)\/start$/.exec(url.pathname);
        if (req.method !== 'POST' || !m) {
            return send(res, replyOrigin, 404, { error: 'not found' });
        }
        const taskId = m[1].toLowerCase();

        // Only pages of our own Qlik site may start tasks (blocks other web pages
        // from starting tasks with a user's cookie)
        if (!allowed) {
            log('DENY', 'origin not allowed', { origin: originRaw || '-', task: taskId });
            return send(res, null, 403, { error: 'origin not allowed' });
        }
        if (!GUID.test(taskId)) {
            return send(res, replyOrigin, 400, { error: 'invalid task id' });
        }

        try {
            const user = await findUser(req.headers.cookie);
            if (!user) {
                log('DENY', 'no valid Qlik session', { task: taskId });
                return send(res, replyOrigin, 401, { error: 'no session' });
            }
            const who = user.directory + '\\' + user.id;

            if (!(await qlik.userCanReadTask(user, taskId))) {
                log('DENY', 'user cannot read task', { user: who, task: taskId });
                return send(res, replyOrigin, 403, { error: 'not allowed' });
            }

            const wait = config.minSecondsBetweenStarts * 1000 - (Date.now() - (lastStart[taskId] || 0));
            if (wait > 0) {
                log('SKIP', 'started moments ago', { user: who, task: taskId });
                return send(res, replyOrigin, 202, { started: false, reason: 'recently started' });
            }

            await qlik.startTask(taskId);
            lastStart[taskId] = Date.now();
            log('START', 'task started', { user: who, task: taskId });
            return send(res, replyOrigin, 202, { started: true });
        } catch (e) {
            log('ERROR', e.message, { task: taskId });
            return send(res, replyOrigin, 502, { error: 'start failed' });
        }
    };
}

// ---------- Start ----------

function main() {
    const config = loadConfig(CONFIG_FILE);
    const log = makeLogger(config.logFile);
    const qlik = makeQlik(config);
    const handler = makeHandler(config, qlik, log);

    let tls;
    if (config.tls && config.tls.pfx) {
        tls = { pfx: fs.readFileSync(config.tls.pfx), passphrase: config.tls.passphrase || '' };
    } else if (config.tls && config.tls.cert) {
        tls = { cert: fs.readFileSync(config.tls.cert), key: fs.readFileSync(config.tls.key) };
    } else {
        throw new Error('config.json: "tls" needs "pfx" (+ "passphrase") or "cert" + "key"');
    }

    https.createServer(tls, function (req, res) {
        handler(req, res).catch(function (e) {
            log('ERROR', e.message);
            try { res.writeHead(500); res.end(); } catch (x) { /* already sent */ }
        });
    }).listen(config.port, function () {
        log('INFO', 'Task Start Service listening', { port: config.port, origins: config.allowedOrigins.join(',') });
    });
}

if (require.main === module) {
    main();
}

module.exports = { sessionCookies: sessionCookies, makeHandler: makeHandler, loadConfig: loadConfig };
