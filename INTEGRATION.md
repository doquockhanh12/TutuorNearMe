# TutorNearMe — Android Regula Phase 1 / Diagnostic integration

This is a **real native SDK diagnostic**, not a production KYC implementation. It deliberately returns no `trustedEvidenceId`, does not change `identity_verification_status`, and does not expose CCCD data.

## Installation in existing workspace

1. Copy the three files from this package into the corresponding paths under `IE106_tutor_near_me/apps/mobile`. Do not replace your existing `App.js`, `app.json`, `.gitignore`, or license.
2. Ensure the existing private `apps/mobile/assets/licenses/regula.license` exists and is ignored by Git. Never send it publicly. The `.license` Metro asset extension is configured by `metro.config.js`.
3. To **temporarily** show the diagnostic screen, in your existing `apps/mobile/App.js` add:
   `import RegulaDiagnostics from './src/screens/RegulaDiagnostics';`
   Then, temporarily replace its existing default exported component with `export default RegulaDiagnostics;`, preserving your existing code in version control or a temporary local backup. Prefer integrating the diagnostic as a separate development-only route if your application has navigation. The patch does not touch web/API.
4. Build a native Android development client (Expo Go cannot load Regula NFC):
   `cd apps/mobile`
   `npx eas-cli build --profile development --platform android`
5. Install the generated development build on an NFC-capable Android device, then start Metro:
   `npx expo start --dev-client`
6. Tap init → scan → NFC. Take note of statuses only, not scanned PII. **Do not upload real CCCD data to a third-party service without appropriate permissions and privacy review.** Prefer test credentials for initial development.

## Important verification gates

- Document Reader integration via Regula documented `InitConfig`, `prepareDatabase('Full')`, `startScanner`, and `rfid` methods.
- `prepareDatabase` downloads resources and may require internet/database privileges. API or native SDK versions can still fail on actual build.
- Current SDK callback action enums and file asset loading MUST be validated on the device; this code is not claimed to have passed a native build.
- Regula result quality, authenticity, biometric selfie matching, and chip cryptographic verification are **not yet validated**. No `PASS` state in product flow should be granted from this diagnostic.
- The original diagnostic patch did not install Face SDK. Current preparation adds Core Basic and guarded liveness capture; completion still needs a licensed/authenticated service, matching against a trusted NFC portrait, NestJS authenticated evidence ingestion and physical-device acceptance. Core Basic needs no client license file; never bundle server credentials/license in Mobile.
- Before production, test blur, glare, cropped document, unsupported CCCD, NFC retry/reconnection, anti-spoof, mismatch, interrupted workflow, and race/idempotency. Confirm provider license and lawful personal-data processing.
- iOS future: keep the same React Native/JS adapter interfaces; iOS needs app signing and NFC capabilities, but no duplicated NestJS identity workflow.

Regula documentation: https://docs.regulaforensics.com/develop/doc-reader-sdk/mobile/getting-started/installation/javascript/
https://docs.regulaforensics.com/develop/doc-reader-sdk/mobile/getting-started/initialization/
https://docs.regulaforensics.com/develop/doc-reader-sdk/mobile/getting-started/rfid/
