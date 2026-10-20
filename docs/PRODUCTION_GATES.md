# KYC identity — independent safety boundary

**Out of scope for the current API task.** This is a security boundary, not an instruction to implement KYC/CCCD.

- Client OCR, NFC read or facial SDK output alone **must never** grant verified identity. Approval requires an authenticated, auditable trusted backend/provider flow, licensed capabilities and validated evidence.
- Protect secrets, raw documents and biometrics, use private storage/least privilege, RLS and authenticated ownership, short TTL and consent/retention; do not log sensitive payload.
- Do not relax existing auth, role/identity guards, RLS or constraints to make unrelated API tests pass. Native/device/provider certification cannot be claimed from unit tests or mock state.
- Production provider onboarding/deployment requires explicit authorization and real validation; no fake KYC success paths.

[API Spec](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) remains the business source; KYC decisions are independent and unapproved unless the user specifically starts that scope.
