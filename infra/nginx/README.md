# Document eKYC authenticated upload proxy (source template only)

This is the source-only cutover from the NestJS Document `POST /api/v2/transaction/*` transport to a dedicated HTTPS Nginx proxy. The Regula Document Web Service stays private. This repo change does **not** deploy or expose any EC2 service.

## Required deployment inputs

The template requires: `EKYC_DOCREADER_PRIVATE_UPSTREAM` (private host:port), `EKYC_NEST_PRIVATE_UPSTREAM` (private host:port for the auth subrequest), `EKYC_DOCUMENT_UPLOAD_HOST`, `EKYC_UPLOAD_TLS_CERT`, `EKYC_UPLOAD_TLS_KEY`, `EKYC_UPLOAD_MAX_BODY_SIZE`, `EKYC_UPLOAD_BODY_TIMEOUT`, `EKYC_UPLOAD_READ_TIMEOUT`, `EKYC_UPLOAD_SEND_TIMEOUT`, `EKYC_UPLOAD_RATE` and `EKYC_UPLOAD_RATE_BURST`. Give each a deployment-reviewed value, not a developer's localhost address. Render the template with a restricted variable allowlist, for example:

```sh
envsubst '${EKYC_DOCREADER_PRIVATE_UPSTREAM} ${EKYC_NEST_PRIVATE_UPSTREAM} ${EKYC_DOCUMENT_UPLOAD_HOST} ${EKYC_UPLOAD_TLS_CERT} ${EKYC_UPLOAD_TLS_KEY} ${EKYC_UPLOAD_MAX_BODY_SIZE} ${EKYC_UPLOAD_BODY_TIMEOUT} ${EKYC_UPLOAD_READ_TIMEOUT} ${EKYC_UPLOAD_SEND_TIMEOUT} ${EKYC_UPLOAD_RATE} ${EKYC_UPLOAD_RATE_BURST}' < infra/nginx/regula-document-gateway.conf.template > /etc/nginx/conf.d/regula-document-gateway.conf
```

Nginx `auth_request` module must be installed (`nginx -V`). Create the root-owned file `/etc/nginx/ekyc/internal-auth-secret-header.conf` outside Git with this exact directive containing the *same* base64-encoded 32-byte random secret as the **NestJS-only** `EKYC_PROXY_AUTH_SECRET` environment variable:

```nginx
proxy_set_header X-Ekyc-Internal-Key "<SECRET_FROM_SECURE_STORE>";
```

The private NestJS environment also requires:

- `EKYC_DOCUMENT_UPLOAD_GATEWAY_URL` — **HTTPS origin** of the Nginx proxy; no path/query.
- `EKYC_UPLOAD_GRANT_SIGNING_KEY` — separate random 32-byte key, standard Base64. Never in Mobile or Nginx.
- `EKYC_PROXY_AUTH_SECRET` — random 32-byte key, standard Base64. Never in Mobile.
- `EKYC_UPLOAD_GRANT_TTL_SECONDS` — integer 30–600; issuance is further capped by actual Supabase JWT/session expiry.
- `REGULA_DOCUMENT_URL` — private Regula provider origin used **only by NestJS metadata/verification**.
- Existing `EKYC_PUBLIC_GATEWAY_URL` remains the **Face test transport origin only**; it is not the Document upload origin.

The proxy is public over HTTPS; `/api/internal/ekyc/upload/authorize` must additionally be restricted at the external application edge and be reachable by Nginx over private connectivity. The internal secret is a second check, not a replacement for a firewall/security group or mTLS where available. Do not use a Windows-side AWS SSM localhost port as the upstream for an EC2-hosted Nginx proxy. Never expose Regula port 8080 to the public internet.

## Routing & security contract

- Only `POST /api/v2/transaction/start` and `POST /api/v2/transaction/{uuid}` are exposed on the Document proxy. `/process`, `/results`, metadata, and Face endpoints are **not** made public.
- Before each upstream call, Nginx sends a **bodyless** GET `/api/internal/ekyc/upload/authorize` with the SDK's scoped `Authorization: Bearer <grant>`, verification header, the original path without query/signature, and method `POST`.
- The NestJS authorization service checks the internal proxy secret, verifies the separate grant signature/audience/expiry, validates the live Supabase authentication session, current application account, live eKYC challenge, and binds the existing Regula transaction to the correct case before allowing an upload.
- Nginx strips the user JWT/grant and internal authorization headers from upstream. Regula's `sig` query remains in the provider request unchanged. Nginx access log records `$ekyc_log_route` (a route pattern), never transaction IDs, `$request_uri` or `$args`.
- Provider errors are sanitized without collapsing all upstream errors to HTTP 502: 400/401/403/404/409/413/429/502/503/504 retain distinct status; HTTP 500 is reported as safe 502. auth_request only interprets 2xx/401/403; unexpected internal failures deny closed as 403. Only explicit SDK headers are passed to Regula. Production error mapping can be refined after a version-pinned Regula wire acceptance test.
- Token TTL is bounded. Mobile renews between SDK operations via BackendProcessingConfig reassignment without calling startNewSession. This is source-tested only; live bridge compatibility remains a Staging acceptance gate. On update failure the upload is stopped, not bypassed.
- Grant signing and internal proxy keys must be different; issuance fails closed if either is missing or they match. Once the backend marks Document capture completed, subsequent starts/uploads are denied.

## Authorized Windows Staging verification — 2026-10-26

The local setup uses `C:/tools/nginx/nginx.exe`, an HTTP listener bound only to `127.0.0.1:18080`, and Tailscale Serve terminating HTTPS on port 8443. This is a device-testing deployment, not a Production deployment or an EC2 configuration change. The provider/authorization upstreams are the existing loopback Document tunnel and NestJS, respectively. The four upload/grant variables in the Git-ignored API `.env` were verified without printing or rotating their values; the Nginx secret include matches the backend internal key.

The existing Tailscale 443 API and 8443 Document handlers remain in place. An additional `/api/internal` handler on 443 sends these external requests to the Nginx deny route, returning 404; Nginx authorization still reaches NestJS directly over loopback. The prior Serve configuration was saved under `apps/api/.local-secrets/` before adding this handler. Do not use `tailscale serve reset` or disable the entire 443 listener to undo a single handler.

Validation: the installed Nginx passed `-t`; requests without grants receive 401; public internal authorization is 404; ordinary `/api/auth/csrf` remains 200. A real authenticated Android start reached Regula and returned 200. Back-side capture then reported `REGULA_LICENSE_ONLINE_ERROR` / SDK 21 before an upload appeared in the proxy access log. Both public licensing healthchecks returned 200 from the phone; this establishes connectivity, not license entitlement or quota. No complete optical/NFC/Face acceptance is claimed.

The portable integration test exercises the real Nginx binary with synthetic HTTP upstreams and temporary self-signed localhost TLS only:

```powershell
$env:NGINX_TEST_BINARY = 'C:/tools/nginx/nginx.exe'
$env:OPENSSL_TEST_BINARY = 'C:/Program Files/Git/usr/bin/openssl.exe'
node --test infra/nginx/regula-document-gateway.contract.test.mjs infra/nginx/regula-document-gateway.integration.test.mjs
```

It creates a separate temporary config/process and never reloads the active proxy, calls Regula, or sends real documents. TLS verification is relaxed only for that generated localhost fixture; live device/Regula traffic retains its normal TLS checks.

## Source-only validation and cutover gates

1. Read source diff and ensure the old NestJS Document gateway/controller and parser are removed from the module. Keep the intentionally staging-gated Face route and the independent NFC JSON parser.
2. Configure the Nginx template and private route; run `nginx -t` in an approved isolated environment before enabling traffic. Configure upstream Regula Gunicorn access logs to hide `sig` query values (Nginx logs alone cannot sanitize Regula logs).
3. Validate forbidden cross-user transaction, invalid/expired/revoked grant, status 400 from Regula vs network reset, content type/boundary, raw body streaming, retries, and actual SDK wire contract on Staging.
4. Point Mobile's Document SDK to the configured HTTPS proxy via NestJS response. **Do not** point Mobile directly at Regula or mix the old and new paths on one host. Disable the old public API gateway path.
5. No claim of Regula E2E acceptance or Production readiness is made by a successful source build/unit test.

## Face extension — source staging only
Add EKYC_FACE_PRIVATE_UPSTREAM to render allowlist, pointing at the existing private Face tunnel.
Face scoped grants and auth_request isolate Face from Document. Test nginx -t and integration
before reloading live Nginx. Retire the legacy NestJS Face uploads only after physical cutover.

The Face SDK supplies `X-Client-Key` as a protocol header for liveness uploads. Forward it only
to the private Face upstream; do not log it or include it in the NestJS authorization subrequest.
It does not replace the scoped Face grant. Keep application Authorization, cookies and the
internal proxy secret stripped from upstream requests. An authorization HTTP 204 means access
was allowed, not that the subsequent Face upload succeeded.
