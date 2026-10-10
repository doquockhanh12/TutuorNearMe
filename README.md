# TutorNearMe – Fix 14 unbound-method lint warnings

This focused batch changes ONLY three Vitest test files; it does not change production Auth code, database, or migrations.

## Install

Extract ZIP into the TutorNearMe repository root (for example `D:\IE106_tutor_near_me`), preserving the path `apps/api/src/auth/`, replacing these three `.spec.ts` files. Back up or commit your working tree first.

## Details

- `auth-cookie.service.spec.ts`: keep direct references to Vitest mock functions (`issueMock`, `cookieMock`, `clearCookieMock`, `setHeaderMock`) before casting mocked objects to NestJS service/Express Response types. Assert against the direct mock references rather than unbound methods.
- `auth.controller.spec.ts`: use `setHeaderMock` directly in the assertion.
- `roles.guard.spec.ts`: obtain method function from `Object.getOwnPropertyDescriptor()` when attaching test metadata rather than referencing an unbound method.

## Verification

```powershell
cd D:\IE106_tutor_near_me\apps\api
npm run lint
npm test -- src/auth/auth-cookie.service.spec.ts src/auth/auth.controller.spec.ts src/auth/roles.guard.spec.ts
npm run build
```

Expected outcome is 0 diagnostics for these previous 14 warnings; actual lint/build/test results must be verified on your machine. No `eslint-disable` suppressions were added.
