> **HISTORICAL SNAPSHOT — không phải prompt Codex hay quy tắc hiện hành.** Yêu cầu người dùng và [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) luôn ưu tiên. Mô hình lịch rảnh chung D-07 và các mô tả hoàn tất/giải ngân cũ đã bị thay thế; PASS/DONE/blocked/counts ở dưới chỉ áp dụng tại thời điểm báo cáo, không chứng minh trạng thái hiện tại.

# Current source endpoint inventory

Generated from NestJS/OpenAPI metadata: 142 operations. Generation does not connect to the database or start the API. Source presence does not imply a deployed production flow. Current pre-match funding implementation and pending database gates: [P0/P1 report](PRE_MATCH_FUNDING_IMPLEMENTATION_REPORT.md). Historical evidence: [Wallet Staging completion report](WALLET_STAGING_COMPLETION_REPORT.md) and [Admin Staging report](ADMIN_WALLET_STAGING_REPORT_2026-10-17.md). Other modules were not reverified by those smoke runs.

| Method and route | NestJS operation ID | Role | Status |
|---|---|---|---|
| `GET /api` | `AppController_getHello` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/health` | `HealthController_check` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/health/db` | `HealthController_checkDatabase` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/catalog/disciplines` | `CatalogController_getDisciplines` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/catalog/education-levels` | `CatalogController_getEducationLevels` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/catalog/skill-levels` | `CatalogController_getSkillLevels` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/csrf` | `AuthController_getAnonymousCsrf` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/register/csrf` | `AuthController_getRegistrationCsrf` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/csrf/session` | `AuthController_getSessionCsrf` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/login` | `AuthController_login` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/refresh` | `AuthController_refresh` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/logout` | `AuthController_logout` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/logout-all` | `AuthController_logoutAll` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/me` | `AuthController_getMe` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/password/forgot` | `AuthLifecycleController_forgot` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/password/reset` | `AuthLifecycleController_reset` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/email/verify` | `AuthLifecycleController_verify` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/password/change` | `AuthLifecycleController_change` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/users/me/profile` | `UsersController_getProfile` | learner, tutor, admin, super_admin | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/register/learner` | `ProvisioningController_registerLearner` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/register/tutor` | `ProvisioningController_registerTutor` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/profile` | `TutorsController_getProfile` | tutor | Source contract only; runtime evidence recorded separately |
| `PATCH /api/tutors/me/profile` | `TutorsController_updateOwnProfile` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/availability` | `TutorsController_getOwnAvailability` | tutor | Source contract only; runtime evidence recorded separately |
| `PUT /api/tutors/me/availability` | `TutorsController_updateOwnAvailability` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/me/subjects` | `TutorsController_createOwnSubject` | tutor | Source contract only; runtime evidence recorded separately |
| `PATCH /api/tutors/me/subjects/{subjectId}` | `TutorsController_patchOwnSubject` | tutor | Source contract only; runtime evidence recorded separately |
| `DELETE /api/tutors/me/subjects/{subjectId}` | `TutorsController_deleteOwnSubject` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors` | `TutorDiscoveryController_list` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/{tutorId}` | `TutorDiscoveryController_detail` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/{tutorId}/availability` | `TutorDiscoveryController_availability` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/requests` | `RequestsController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/requests` | `ClassesController_createRequest` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/requests/{requestId}` | `RequestsController_detail` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{lessonId}/complete` | `LessonsController_complete` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{lessonId}/notes` | `LessonsController_notes` | tutor | Source contract only; runtime evidence recorded separately |
| `PATCH /api/lessons/{lessonId}/notes` | `LessonsController_updateNotes` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons` | `LessonsController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{lessonId}` | `LessonsController_detail` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/evidence/upload-intent` | `CompletionController_intent` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/evidence/{evidenceId}/content` | `CompletionController_upload` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{id}/evidence/{evidenceId}` | `CompletionController_evidence` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/completion-submit` | `CompletionController_submit` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{id}/completion` | `CompletionController_completion` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/completion-review` | `CompletionController_review` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{id}/disputes` | `CompletionController_disputes` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/disputes` | `CompletionController_dispute` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/disputes/evidence` | `CompletionController_response` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/disputes` | `FinanceDisputesController_list` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/disputes/{id}` | `FinanceDisputesController_detail` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/finance/disputes/{id}/resolve` | `FinanceDisputesController_resolve` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/disputes/{id}/evidence/{evidenceId}` | `FinanceDisputesController_evidence` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/payments/intents` | `PaymentsController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/payments/intents` | `PaymentsController_create` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/payments/{id}` | `PaymentsController_detail` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/payments/{id}/refund-request` | `PaymentsController_refund` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/payments/{id}/process` | `PaymentsController_process` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/payments/webhooks/provider` | `PaymentsController_webhook` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/payout-requests` | `PayoutRequestsController_list` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/payout-requests` | `PayoutRequestsController_create` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/payout-requests/{id}/cancel` | `PayoutRequestsController_cancel` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/wallet/me/escrows` | `WalletEscrowsController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/wallet/me/escrows` | `WalletEscrowsController_hold` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/wallet/me/escrows/{id}/settle` | `WalletEscrowsController_settle` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/wallet/me/earnings` | `WalletController_earnings` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/wallet/me/transactions/{id}` | `WalletController_transaction` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/wallet/me` | `WalletController_getWallet` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/wallet/me/transactions` | `WalletController_getTransactions` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/notifications` | `NotificationsController_list` | learner, tutor, admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/notifications/{id}/read` | `NotificationsController_markRead` | learner, tutor, admin | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/offerings` | `ClassManagementController_ownOfferings` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/me/offerings` | `ClassesController_createOffering` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/classes` | `ClassesReadController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/classes` | `ClassesController_createClass` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/classes/{classId}/applications` | `ClassManagementController_applications` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/classes/{classId}/applications` | `ClassesController_apply` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/classes/{classId}/applications/{applicationId}/accept` | `ClassesController_acceptApplication` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/requests/{requestId}/fund` | `ClassesController_fundPendingRequest` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/requests/{requestId}/accept` | `ClassesController_acceptRequest` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/commercial-offers` | `ClassesController_createOffer` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/commercial-offers/{offerId}/accept` | `ClassesController_acceptOffer` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/classes/{classId}` | `ClassesReadController_detail` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `PATCH /api/classes/{classId}` | `ClassManagementController_edit` | learner | Source contract only; runtime evidence recorded separately |
| `DELETE /api/classes/{classId}` | `LearnerClassCancellationController_cancel` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/applications` | `ClassManagementController_ownApplications` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/classes/{classId}/applications/{applicationId}/reject` | `ClassManagementController_rejectApplication` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/classes/{classId}/applications/{applicationId}/withdraw` | `ClassManagementController_withdrawApplication` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/requests/{requestId}/cancel` | `ClassManagementController_cancelRequest` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/requests/{requestId}/reject` | `ClassManagementController_rejectRequest` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/me/offerings/{offeringId}/archive` | `ClassManagementController_archive` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/offerings/{offeringId}` | `OfferingsController_detail` | tutor | Source contract only; runtime evidence recorded separately |
| `PATCH /api/tutors/me/offerings/{offeringId}` | `OfferingsController_patch` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/me/offerings/{offeringId}/publish` | `OfferingsController_publish` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/learners/me/profile` | `LearnersController_getOwnProfile` | learner | Source contract only; runtime evidence recorded separately |
| `PATCH /api/learners/me/profile` | `LearnersController_updateOwnProfile` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/users/me/saved-tutors` | `SavedTutorsController_list` | learner | Source contract only; runtime evidence recorded separately |
| `PUT /api/users/me/saved-tutors/{tutorId}` | `SavedTutorsController_save` | learner | Source contract only; runtime evidence recorded separately |
| `DELETE /api/users/me/saved-tutors/{tutorId}` | `SavedTutorsController_remove` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/identity/verification/start` | `IdentityController_startVerification` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/identity/verification/status` | `IdentityController_getVerificationStatus` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/conversations` | `MessagingController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/conversations` | `MessagingController_start` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/conversations/{id}/invitations` | `MessagingController_invite` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/conversations/{id}/messages` | `MessagingController_messages` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/conversations/{id}/messages` | `MessagingController_send` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/commercial-offers/{id}/reject` | `InvitationLifecycleController_reject` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/commercial-offers/{id}/cancel` | `InvitationLifecycleController_cancel` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/reviews` | `ReviewsController_own` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/{tutorId}/reviews` | `ReviewsController_list` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{lessonId}/review` | `ReviewsController_create` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/classes` | `AdminRecordsController_classes` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/reviews` | `AdminRecordsController_reviews` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/appeals` | `AdminRecordsController_appeals` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/audit` | `AdminRecordsController_audit` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/users/{id}/history` | `AdminUsersController_history` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/users` | `AdminUsersController_getUsers` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/users/{id}` | `AdminUsersController_getUserDetails` | admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/admin/users/{id}/status` | `AdminUsersController_updateUserStatus` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutors` | `AdminTutorsController_list` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutors/{id}` | `AdminTutorsController_detail` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutors/{id}/history` | `AdminTutorsController_history` | admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/admin/tutors/{id}/moderation` | `AdminTutorsController_decide` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/identity` | `AdminIdentityController_list` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/identity/{id}` | `AdminIdentityController_detail` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/identity/{id}/history` | `AdminIdentityController_history` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/identity/{id}/approve` | `AdminIdentityController_approve` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/identity/{id}/reject` | `AdminIdentityController_reject` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/reports` | `AdminReportsController_list` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/reports/{id}` | `AdminReportsController_detail` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/reports/{id}/history` | `AdminReportsController_history` | admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/admin/reports/{id}/status` | `AdminReportsController_decide` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance` | `AdminFinanceController_summary` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/transactions` | `AdminFinanceController_transactions` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/transactions/{id}` | `AdminFinanceController_transaction` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/transactions/{id}/entries` | `AdminFinanceController_entries` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/escrows` | `AdminFinanceController_escrows` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/payouts` | `AdminFinanceController_payouts` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/dashboard` | `AdminDashboardController_getDashboard` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/super-admin/admins` | `SuperAdminController_list` | super_admin | Source contract only; runtime evidence recorded separately |
| `POST /api/super-admin/admins` | `SuperAdminController_create` | super_admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/super-admin/admins/{id}/lock` | `SuperAdminController_lock` | super_admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/super-admin/admins/{id}/unlock` | `SuperAdminController_unlock` | super_admin | Source contract only; runtime evidence recorded separately |

## Live Wallet/funding evidence — 18–19/10/2026

See [STAGING_WALLET_E2E_FINAL_REPORT.md](STAGING_WALLET_E2E_FINAL_REPORT.md), section F, for the exact endpoints called against Staging and their positive/negative coverage. Wallet, whole-request funding, three matching sources, evidence/confirmation, Admin dispute outcomes and earnings-based payout were exercised with real sessions and PostgreSQL. This evidence does not mark unrelated endpoints or every operation in this generated inventory as runtime PASS. Full requested matrix verdict remains **P0 FINANCIAL E2E NOT PASSED** because the report lists outstanding identity, fault-injection and recovery gates.