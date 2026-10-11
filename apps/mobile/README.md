# TutorNearMe Verify — mobile KYC foundation

This package is intended to be copied to `IE106_tutor_near_me/apps/mobile`. It does NOT overwrite `apps/web` or `apps/api`.

## Run UI and camera

From `apps/mobile`:

```sh
npm install
npx expo install --fix
npm run test
npx expo start
```

Expo Go can run camera preview. RFID/NFC and Regula require development build and proper native setup; do not claim NFC is working in Expo Go.

The mobile app explicitly fails closed on every provider check until Regula SDK and NestJS trusted-evidence verification are integrated. Capturing a photo is NOT considered successful OCR/identity verification.

To use Regula's current unified JS integration, refer to its official installation guides before adding plugins. Some deprecated React Native packages should not be installed by default. For mobile iOS NFC test, use Apple developer signing, provisioning and native build as required.

## Required external inputs
1. License capabilities for Document Reader with Vietnamese CCCD NFC, and Face SDK + liveness; bundled license may require coordinated Regula permissions.
2. Regula SDK API version, model/database and compatible dev build; actual contract of quality checks.
3. NestJS API deployment reachable on iPhone, mobile authentication, and authenticated verification-session endpoints.
4. Consent/privacy policy, compliance review, trusted certificates and security validation.

Read `docs/PRODUCTION_GATES.md` before treating this as a real KYC product.
