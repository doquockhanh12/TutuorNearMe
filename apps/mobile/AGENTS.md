# TutorNearMe mobile agent rules

`apps/mobile` is an Expo 57 / React Native 0.86 client, entry `App.js` (not Expo Router). Confirm current installed package versions and actual source before following Expo or Regula examples.

- Native Regula Document Reader, RFID and Face modules require a development build; Expo Go cannot run them. Never invent entitlement, chip trust, biometric checks or supported CCCD templates.
- No client-side scan/OCR/Face SDK success may set a backend identity to `verified`; trusted server/provider validation and approved policy are mandatory. Keep tokens/license secrets and raw CCCD/biometrics out of source, logs and public assets.
- Check `../../docs/PRODUCTION_GATES.md` and `../../docs/api/USER_APPROVED_RULES.md` for verification constraints; treat provider config as unverified until proven.
- Use `npx expo install` for Expo packages, and run applicable `npm test`/Expo build checks. Report native-device test limitations accurately.
- Preserve existing routes, environment files, credentials, and uncommitted changes. No generated native changes, production verification claims or deploys without task-specific approval.
