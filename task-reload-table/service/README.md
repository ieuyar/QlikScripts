# Task Start Service

A small service for the Qlik Sense server that starts reload tasks for hub users.
Use it with the Task Reload Table extension (**Reload button → Start tasks → Through
the Task Start Service**) when users cannot, or should not, start tasks through the
QRS API themselves. For example, when the server refuses task starts from normal
users, or users only have Analyzer licenses.

## How it works

For each button click the browser sends `POST /task/<task id>/start` to the service,
together with the user's Qlik session cookie. The service then:

1. accepts the request only from the Qlik site's own pages (`allowedOrigins`),
2. asks the Qlik Proxy which user owns that session,
3. asks QRS, as that user, whether they can read the task (your security rules decide),
4. starts the task as the service user and writes a line to its log.

Users therefore need **Read** on the reload tasks, not Update, and no Professional
license for starting tasks. The button still follows the run through the task status,
so users need read access to the tasks for monitoring too.

## Requirements

- Qlik Sense Enterprise on Windows, run on the central node.
- Node.js. The `node.exe` that ships with Qlik Sense works:
  `C:\Program Files\Qlik\Sense\ServiceDispatcher\Node\node.exe`.
- Qlik client certificates (`client.pem`, `client_key.pem`, `root.pem`). Every node has
  them in `C:\ProgramData\Qlik\Sense\Repository\Exported Certificates\.Local Certificates`.
  You can also export a set in QMC → Certificates (PEM format, with secret key).
- A TLS certificate the users' browsers trust for the site's host name(s), as a
  `.pfx` file. The certificate already used by the Qlik Proxy is the right one.
- One free port (default `9445`), open in the firewall for users' browsers.

The browser sends the Qlik session cookie because the service runs on the **same
host name** as the Qlik site, only on another port. So users must reach the service
under the same name they use for Qlik. If a reverse proxy or load balancer sits in
front of Qlik, it must forward this port as well.

## Install

1. Create a folder, for example `C:\TaskStartService`, and copy
   `task-start-service.js`, `config.example.json` and `install-task.ps1` into it.
2. Copy `config.example.json` to `config.json` and fill in:
   - `allowedOrigins`: every address users open Qlik with, e.g.
     `https://qlik.example.com`, without a path.
   - `tls.pfx` and `tls.passphrase`: the site certificate.
   - `qlikCertificates`: the folder with `client.pem`, `client_key.pem` and `root.pem`.
3. Run once in an elevated PowerShell:
   `.\install-task.ps1 -Folder "C:\TaskStartService"`.
   This registers a Windows scheduled task that starts the service with the server
   (as SYSTEM) and restarts it on failure.
4. Check `https://<qlik host>:9445/health` in a browser. It should answer `{"ok":true}`.
5. In the extension, set **Reload button → Start tasks** to *Through the Task Start
   Service*. The default URL `https://{host}:9445` uses the page's own host name.

## Security rule for users

Users need **Read** on the tasks they may start. For example:

| Field | Value |
|---|---|
| Resource filter | `ReloadTask_*` |
| Actions | Read |
| Conditions | `resource.app.HasPrivilege("read")` (plus any extra streams whose tasks users may start) |
| Context | Both in hub and QMC |

## Log

Every request is logged to `logFile` with time, result, user and task:

```
2026-12-08T12:56:06.843Z  START  task started  user=DOM\user  task=11111111-...
2026-12-08T12:56:06.863Z  DENY   user cannot read task  user=DOM\other  task=...
```

The same task is not started twice within `minSecondsBetweenStarts` (default 30).

## Test

`node test.js` runs the request handling against stubbed Qlik calls.
