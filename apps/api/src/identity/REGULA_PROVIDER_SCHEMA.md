# Regula provider contract

On 2026-10-24, both configured EC2s were read-only confirmed running/SSM Online. Temporary SSM forwarding allowed Document `/api/ping` and `/api/healthz` HTTP200, version **9.9.323286.2357**, and Face `/api/healthz` HTTP200, version **8.4.779.1968**. Both `/api/readyz` returned HTTP400; readiness was not established. `/api/info` and `/api/openapi.json` returned404, so the deployed result/private SDK schemas remain unverified. Temporary sessions were closed; no EC2 configuration or service state was changed. This is **not NFC/Liveness/Face Match acceptance**. No real CCCD or biometric evidence was used.

The parser follows these upstream source revisions, inspected 2026-10-23:

- [Document Reader OpenAPI b06b610](https://github.com/regulaforensics/DocumentReader-web-openapi/tree/b06b61096d3713db4255b7d7162002e3bf8428a0). The develop `index.yml` version label and rendered documentation version differ; the revision, not a guessed installed version, identifies this contract.
- [FaceSDK OpenAPI ca1f7cd](https://github.com/regulaforensics/FaceSDK-web-openapi/tree/ca1f7cdcbc90a466eefe618d97216ee761e5b9c9).

## Document Reader

`GET /api/v2/transaction/{id}`, `POST .../process?useCache=true`, and `GET .../results?withImages=true` must each bind to the issued nonce and transaction. The documented cache option reuses results for an already processed transaction. Results use `TransactionInfo.TransactionID` and `TransactionInfo.Tag`. Only `ProcessingFinished=1`, `CoreLibResultCode=0` proceeds; unfinished processing returns HTTP 409.

`ContainerList.List[].result_type` selects the required containers. Status/Text/Images remain singular; Document Type may be emitted once per page:

| Type | Payload | Required evidence |
| --- | --- | --- |
| 33 | `Status.detailsOptical` | Require optical classification/text checks; an unperformed security check remains unverified and cannot authorize a final approval |
| 9 | `OneCandidate` | One classification each for `page_idx=0` and `page_idx=1`, both non-deprecated VNM cards of the same supported type. A single legacy aggregate without `page_idx` remains supported; duplicate/missing/ambiguous page candidates are rejected |
| 36 | `Text.fieldList` | Prefer field 7 (PERSONAL_NUMBER) for CCCD's national identity number; field 2 can be a different MRZ document serial. Legacy field 2 is accepted only when the existing visual/consistency/12-digit checks pass. Fields 5 (birth date) and 25 (name) remain required. Require VISUAL and compare available BARCODE/MRZ values; Web Service RFID data is not trusted |
| 37 | `Images.fieldList` | Field 207, VISUAL/container1, exact pageIndex 0 and 1; both front and back required |

Optical processing never authenticates a chip or supplies the trusted chip portrait. No Web Service `detailsRFID`, PA/AA/CA flags, RFID certificate origins, or container104 are used for authorization. The native gateway rejects encrypted RFID `/process` calls; optical `/process?useCache=true` remains server-only.

A name can have `validityStatus=2` (NOT_PERFORMED) because no intrinsic name-validation algorithm ran. This is not a PASS flag: extraction requires field/optical overall OK, comparisonStatus OK, at least two distinct optical sources, agreement after name normalization, and no failed source checks. Number/date validity remains required. Chip PA/AA/CA and the subsequent optical-to-chip comparison remain separate mandatory gates. `parseOpticalDocumentResult` is a pure internal parser, not an HTTP endpoint, so an existing result can be checked without POST reprocessing or updating a session.

## Hybrid NFC evidence (current contract)

`POST /api/identity/verification/nfc/start` issues an owned, server-generated 8-byte challenge, fixed for that capture and bounded by five minutes/the session expiry. This does not claim that the pinned SDK can inject that challenge into a chip.

`POST .../nfc/complete` accepts only verificationId, UUID-v4 operationId, challenge, raw EF.SOD, raw DG1/DG2 and optional DG14/DG15, and an optional actual AA signature. No ownerId, client verdict, score, plaintext identity claims, or separately supplied chip portrait is accepted. SDK native hex/Base64 bytes are transported canonically; NestJS independently validates them. Restricted DG3/DG4 are not requested or accepted.

- PA: validate CMS SignedData of ICAO LDS Security Object through OpenSSL 3. Require one non-CA Document Signer with digitalSignature key usage; verify signature/certificate chain against operator-provisioned Vietnamese CSCA anchors, with OS trust stores disabled. Verify the signed hashes of every supplied DG, including identity and portrait. No certificate downloaded/provided by the phone becomes a trust anchor.
- Identity profile: ICAO TD1 MRZ in DG1. For VNM, accept the legacy extended document number or the separate nine-character document serial plus a 12-digit personal number, two fillers and its check digit in the first-line optional field. Validate each applicable document/personal-number, birth, expiry and composite check digit; compare the 12-digit national ID, normalized name and encoded YYMMDD DOB against server optical/QR results. Names use ICAO-style accent/case/filler normalization. This does not invent the century absent from an MRZ. National/private DG13 layouts are not guessed.
- Portrait: extract the image from the PA-checked DG2 ISO 19794-5 FAC 010 structure. Accept one JPEG/JP2 face image within bounds. A server FaceAPI crop may normalize JP2 for review; the original remains inside encrypted NFC evidence. Never substitute the phone's preview image.
- AA: independently validate ECDSA DER signatures for a signed DG14 algorithm and signed DG15 key over the exact fresh server challenge. RSA ISO9796 and unsupported profiles fail closed rather than applying a guessed signature scheme.
- CA: no independent CA transcript verifier exists in the pinned bridge. Keep `unverified`; SDK CA=PASS is never sufficient.
- Pinned Regula RN API exposes internal AA/CA results but no verified arbitrary AA-challenge injection API. Mobile does not fabricate an AA signature or claim that echoing a nonce proves chip possession. Signed absence of an AA/CA capability and unknown/unavailable proof are distinct states; absence is not success.

All required independent chip checks must pass before approval: PA plus a valid AA **or** CA proof, never both by default. PA-only evidence may continue through consent/Liveness for a complete server assessment, but finalizes to `retry_required` with `KYC_NFC_ANTI_CLONING_UNVERIFIED`, not VERIFIED/manual override. The database also enforces this gate on transitions to verified/pending_review. Operators must not loosen it to work around an SDK capability gap.

Raw SOD/DG/AA evidence is AES-256-GCM sealed with owner/session AAD in a private RLS table. The operation receipt/challenge consumption is atomic; retries cannot replace the bundle. TTL is checked with the DB clock before commit. A bounded retention worker purges ciphertext while preserving audit/proof metadata. No raw identity or biometric data is logged or returned in status.

## FaceAPI

`GET /api/v2/liveness?transactionId={id}` must return code=0, status=0 (confirmed), type=0 (ACTIVE), exact transactionId and nonce tag. Its `portrait` is a provider storage reference, not base64; filesystem deployments return `fs://` references. No client selfie or local SDK boolean is accepted.

Face verification does not download this reference. The bound transaction is passed to FaceAPI as `livenessTransactionId`, so Face resolves its private storage itself. The selfie retained as evidence is the validated image crop returned for the single LIVE face in that match response. No filesystem path is read by NestJS and no private directory is made public. The separate `transport.image` HTTP helper retains its origin allowlist and SSRF/binding checks, but is not used by this Face flow.

`POST /api/match` receives the authenticated chip image as `data` (type=2 DOCUMENT_RFID) and the server-validated `livenessTransactionId` (type=3 LIVE), with detectAll=true and image crops requested. Both detections must have exactly one face and the result must identify that pair. `results[].similarity` is explicitly **percent 0..100** in [Regula's match contract](https://github.com/regulaforensics/FaceSDK-web-openapi/blob/develop/match.yml); `score` is a different dimensionless distance and is never substituted. No similarity policy is applied in the adapter. EkycDecisionService owns the 75/90 thresholds.

Transport errors are HTTP 503 with distinct stable codes for configuration, timeout, network, upstream HTTP, schema, storage URL and response size. Raw provider payloads, URLs, biometric images and keys are never logged or returned to clients.

Before deployment, inspect installed versions/OpenAPI and a redacted authorized server response, verify CSCA trust provisioning and storage access, then run actual NFC/Active Liveness/face comparison acceptance on a device. Offline synthetic fixtures verify parser behavior only.
