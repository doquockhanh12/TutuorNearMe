# Current source endpoint inventory

Generated from NestJS/OpenAPI metadata: 298 operations. Generation does not connect to the database or start the API. Source presence does not imply a deployed production flow. Business authority: [canonical API specification](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Current implementation evidence and pending integration gates: [spec conformance audit](SPEC_CONFORMANCE_AUDIT.md).

| Method and route | NestJS operation ID | Role | Status |
|---|---|---|---|
| `GET /api` | `AppController_getHello` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/health` | `HealthController_check` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/health/db` | `HealthController_checkDatabase` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/catalog/schools` | `CatalogController_getSchools` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/catalog/disciplines` | `CatalogController_getDisciplines` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/catalog/education-levels` | `CatalogController_getEducationLevels` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/catalog/skill-levels` | `CatalogController_getSkillLevels` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/catalog/schools` | `AdminSchoolCatalogController_list` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/catalog/schools` | `AdminSchoolCatalogController_create` | admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/admin/catalog/schools/{schoolId}` | `AdminSchoolCatalogController_update` | admin | Source contract only; runtime evidence recorded separately |
| `DELETE /api/admin/catalog/schools/{schoolId}` | `AdminSchoolCatalogController_archive` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/catalog/education-content` | `AdminEducationContentController_list` | admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/admin/catalog/education-content/{disciplineId}` | `AdminEducationContentController_update` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/csrf` | `AuthController_getAnonymousCsrf` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/csrf/session` | `AuthController_getSessionCsrf` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/login` | `AuthController_login` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/refresh` | `AuthController_refresh` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/logout` | `AuthController_logout` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/logout-all` | `AuthController_logoutAll` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/me` | `AuthController_getMe` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/restrictions` | `AuthController_disciplineHistory` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/accounts` | `AuthController_accounts` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/accounts` | `AuthController_createAccount` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/account/switch` | `AuthController_switchAccount` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/signup` | `AuthController_signup` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/signup/verify` | `AuthController_verify` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/signup/phone` | `AuthController_setPhone` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/signup/complete` | `AuthController_complete` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/flows/{id}` | `AuthController_getFlow` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/providers/{provider}/start` | `AuthController_providerStart` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/providers/callback` | `AuthController_providerCallback` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/account/select` | `AuthController_selectAccount` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/methods` | `AuthController_methods` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/methods/{method}/link` | `AuthController_linkMethod` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `DELETE /api/auth/methods/{method}` | `AuthController_unlinkMethod` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/contacts` | `AuthController_contactsAdd` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `DELETE /api/auth/contacts` | `AuthController_contactsRemove` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/primary/start` | `AuthController_primaryStart` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/primary/consent` | `AuthController_primaryConsent` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/primary/verify` | `AuthController_primaryVerify` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/password/forgot` | `AuthLifecycleController_forgot` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/password/reset` | `AuthLifecycleController_reset` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/email/verify` | `AuthLifecycleController_verify` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/password/change` | `AuthLifecycleController_change` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/onboarding/activate` | `AuthOnboardingController_activate` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/realtime` | `AuthRealtimeController_stream` | learner, tutor, admin | Source contract only; runtime evidence recorded separately |
| `GET /api/auth/role-policies` | `RolePoliciesController_current` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/role-policies/acceptances` | `RolePoliciesController_accept` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/users/me/profile` | `UsersController_getProfile` | learner, tutor, admin, super_admin | Source contract only; runtime evidence recorded separately |
| `GET /api/users/me/avatar/content` | `AvatarsController_ownContent` | learner, tutor, admin | Source contract only; runtime evidence recorded separately |
| `GET /api/users/{userId}/avatar/content` | `AvatarsController_content` | learner, tutor, admin | Source contract only; runtime evidence recorded separately |
| `GET /api/users/me/avatar` | `AvatarsController_own` | learner, tutor, admin | Source contract only; runtime evidence recorded separately |
| `DELETE /api/users/me/avatar` | `AvatarsController_remove` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/users/{userId}/avatar` | `AvatarsController_read` | learner, tutor, admin | Source contract only; runtime evidence recorded separately |
| `POST /api/users/me/avatar/upload-intents` | `AvatarsController_intent` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/users/me/avatar/{id}/confirm` | `AvatarsController_confirm` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/auth/hooks/send-sms` | `SupabaseSmsHookController_receive` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/offerings` | `ClassManagementController_ownOfferings` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/me/offerings` | `ClassesController_createOffering` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/classes` | `ClassesReadController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/classes` | `ClassesController_createClass` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/classes/{classId}/applications` | `ClassManagementController_applications` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/classes/{classId}/applications` | `ClassesController_apply` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/classes/{classId}/applications/{applicationId}/accept` | `ClassesController_acceptApplication` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/requests` | `RequestsController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/requests` | `ClassesController_createRequest` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/requests/{requestId}/renewal-proposals` | `ClassesController_createRenewal` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/renewal-proposals` | `ClassesController_listRenewals` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/renewal-proposals/{proposalId}` | `ClassesController_readRenewal` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/renewal-proposals/{proposalId}/accept` | `ClassesController_acceptRenewal` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/requests/{requestId}/fund` | `ClassesController_fundPendingRequest` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/requests/{requestId}/accept` | `ClassesController_acceptRequest` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/requests/{requestId}/scheduling` | `ClassesController_schedulingStatus` | learner, tutor | Source contract only; runtime evidence recorded separately |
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
| `POST /api/classes/{classId}/reports` | `ClassPostReportsController_report` | learner, tutor | Source contract only; runtime evidence recorded separately |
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
| `GET /api/tutors/{tutorId}/offerings/{offeringId}` | `TutorDiscoveryController_offeringDetail` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/documents` | `TutorDocumentsController_list` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/me/documents/upload-intents` | `TutorDocumentsController_createUploadIntent` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/me/documents/{id}/confirm` | `TutorDocumentsController_confirm` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/documents/{id}/access` | `TutorDocumentsController_access` | tutor | Source contract only; runtime evidence recorded separately |
| `DELETE /api/tutors/me/documents/{id}` | `TutorDocumentsController_remove` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/documents/{id}/content` | `TutorDocumentsController_content` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/tutor-credentials/reviews/claim-next` | `CredentialReviewController_claim` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutor-credentials/reviews/current` | `CredentialReviewController_current` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutor-credentials/reviews/{taskId}/evidence` | `CredentialReviewController_evidence` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/tutor-credentials/reviews/{taskId}/decide` | `CredentialReviewController_decide` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/me/documents/{id}/publication` | `CredentialPublicationController_publish` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/{tutorId}/documents` | `PublishedCredentialsController_list` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/{tutorId}/documents/{id}/content` | `PublishedCredentialsController_content` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/videos` | `TutorVideosController_list` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/me/videos/upload-intents` | `TutorVideosController_createUploadIntent` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/me/videos/{id}/confirm` | `TutorVideosController_confirm` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/me/videos/{id}/access` | `TutorVideosController_access` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/me/videos/{id}/publication` | `TutorVideosController_publish` | tutor | Source contract only; runtime evidence recorded separately |
| `DELETE /api/tutors/me/videos/{id}` | `TutorVideosController_remove` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/{tutorId}/videos` | `TutorPublishedVideosController_list` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/tutors/{tutorId}/videos/{id}/access` | `TutorPublishedVideosController_access` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/tutor-videos/reviews/claim-next` | `TutorVideoReviewsController_claim` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutor-videos/reviews/current` | `TutorVideoReviewsController_current` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutor-videos/reviews/{taskId}/access` | `TutorVideoReviewsController_access` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/tutor-videos/reviews/{taskId}/decide` | `TutorVideoReviewsController_decide` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/tutors/{tutorId}/offerings/{offeringId}/reports` | `OfferingReportsController_report` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/requests/{requestId}` | `RequestsController_detail` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{lessonId}/complete` | `LessonsController_complete` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{lessonId}/notes` | `LessonsController_notes` | tutor | Source contract only; runtime evidence recorded separately |
| `PATCH /api/lessons/{lessonId}/notes` | `LessonsController_updateNotes` | tutor | Source contract only; runtime evidence recorded separately |
| `PATCH /api/lessons/{lessonId}/meeting-url` | `LessonsController_updateMeetingUrl` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons` | `LessonsController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{lessonId}` | `LessonsController_detail` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{lessonId}/absence-notices` | `AbsenceNoticesController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{lessonId}/absence-notices` | `AbsenceNoticesController_report` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{lessonId}/absence-notices/{noticeId}/respond` | `AbsenceNoticesController_respond` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{lessonId}/absence-notices/{noticeId}/withdraw` | `AbsenceNoticesController_withdraw` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/requests/{requestId}/termination` | `ClassTerminationController_read` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/requests/{requestId}/termination` | `ClassTerminationController_request` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/requests/{requestId}/termination/respond` | `ClassTerminationController_respond` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/requests/{requestId}/termination/confirm` | `ClassTerminationController_confirm` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/requests/{requestId}/termination/audit` | `ClassTerminationAuditController_audit` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/requests/{requestId}/termination/legal-decision` | `ClassTerminationAuditController_verifyLegal` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/lessons/{lessonId}/absence-decisions` | `ClassAbsenceAdjudicationController_decide` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{lessonId}/materials` | `LessonMaterialsController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{lessonId}/materials` | `LessonMaterialsController_upload` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{lessonId}/materials/{materialId}/download` | `LessonMaterialsController_download` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{lessonId}/materials/{assignmentId}/submissions` | `LessonMaterialsController_listHomework` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{lessonId}/materials/{assignmentId}/submissions` | `LessonMaterialsController_submitHomework` | learner | Source contract only; runtime evidence recorded separately |
| `PATCH /api/lessons/{lessonId}/materials/{assignmentId}/submissions/{submissionId}` | `LessonMaterialsController_replaceHomework` | learner | Source contract only; runtime evidence recorded separately |
| `DELETE /api/lessons/{lessonId}/materials/{assignmentId}/submissions/{submissionId}` | `LessonMaterialsController_deleteHomework` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{lessonId}/materials/{assignmentId}/submissions/{submissionId}/grade` | `LessonMaterialsController_saveHomeworkGrade` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{lessonId}/materials/{assignmentId}/submissions/{submissionId}/download` | `LessonMaterialsController_downloadHomework` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/evidence/upload-intent` | `CompletionController_intent` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/attendance/evidence/upload-intent` | `CompletionController_attendanceIntent` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/attendance/gps-attempts` | `CompletionController_gps` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{id}/attendance/captures/{captureId}` | `CompletionController_capture` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/attendance` | `CompletionController_attendance` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/evidence/{evidenceId}/content` | `CompletionController_upload` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{id}/evidence/{evidenceId}` | `CompletionController_evidence` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/completion-submit` | `CompletionController_submit` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{id}/completion` | `CompletionController_completion` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/completion-review` | `CompletionController_review` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{id}/disputes` | `CompletionController_disputes` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/disputes` | `CompletionController_dispute` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/disputes/evidence` | `CompletionController_response` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/disputes` | `FinanceDisputesController_list` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/disputes/{id}` | `FinanceDisputesController_detail` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/finance/disputes/{id}/resolve` | `FinanceDisputesController_resolve` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/disputes/{id}/evidence/{evidenceId}` | `FinanceDisputesController_evidence` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/tutor-evaluations/classes/{requestId}/evaluate` | `AdminClassEvaluationController_evaluate` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/lessons/{id}/no-show` | `AttendanceAppealsController_noShowRead` | tutor, learner | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/no-show/evidence/upload-intent` | `AttendanceAppealsController_intent` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/no-show/appeals` | `AttendanceAppealsController_noShowAppeal` | tutor, learner | Source contract only; runtime evidence recorded separately |
| `POST /api/lessons/{id}/attendance/{eventId}/appeals` | `AttendanceAppealsController_appeal` | tutor, learner | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/lessons/{id}/no-show/evidence/{evidenceId}` | `AttendanceDecisionsController_noShowEvidence` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/lessons/{id}/no-show/decisions` | `AttendanceDecisionsController_noShow` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/lessons/{id}/attendance` | `AttendanceDecisionsController_read` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/lessons/{id}/attendance/{eventId}/evidence` | `AttendanceDecisionsController_evidence` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/lessons/{id}/attendance/{eventId}/decisions` | `AttendanceDecisionsController_decide` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/tutor/classes/{requestId}/evaluation` | `TutorClassEvaluationController_read` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/payments/intents` | `PaymentsController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/payments/intents` | `PaymentsController_create` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/payments/{id}` | `PaymentsController_detail` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/payments/{id}/refund-request` | `PaymentsController_refund` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/payments/{id}/process` | `PaymentsController_process` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/payments/webhooks/provider` | `PaymentsController_webhook` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `POST /api/payments/webhooks/payos` | `PaymentsController_payosWebhook` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/payout-requests` | `PayoutRequestsController_list` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/payout-requests` | `PayoutRequestsController_create` | tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/payout-requests/{id}/cancel` | `PayoutRequestsController_cancel` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/wallet/me/escrows` | `WalletEscrowsController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/wallet/me/escrows` | `WalletEscrowsController_hold` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/wallet/me/escrows/{id}/settle` | `WalletEscrowsController_settle` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/appeals/issues` | `AppealsController_eligibleIssues` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/appeals` | `AppealsController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/appeals` | `AppealsController_create` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/appeals/{id}` | `AppealsController_detail` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/appeals/{id}/responses` | `AppealsController_respond` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/appeals/{id}/decision/accept` | `AppealsController_acceptDecision` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/wallet/me/earnings` | `WalletController_earnings` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/wallet/me/transactions/{id}` | `WalletController_transaction` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/wallet/me` | `WalletController_getWallet` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/wallet/me/transactions` | `WalletController_getTransactions` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/post-settlement-support` | `PostSettlementSupportController_list` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/post-settlement-support` | `PostSettlementSupportController_create` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/post-settlement-support/{id}` | `PostSettlementSupportController_detail` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/post-settlement-support/{id}/evidence` | `PostSettlementSupportController_append` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/post-settlement-support/{id}/evidence/{evidenceId}` | `PostSettlementSupportController_download` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/post-settlement-support` | `AdminPostSettlementSupportController_list` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/post-settlement-support/{id}` | `AdminPostSettlementSupportController_detail` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/post-settlement-support/{id}/legal-instructions` | `AdminPostSettlementSupportController_proposeLegal` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/post-settlement-support/{id}/legal-instructions/{instructionId}/review` | `AdminPostSettlementSupportController_reviewLegal` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/post-settlement-support/{id}/evidence/{evidenceId}` | `AdminPostSettlementSupportController_download` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/tutor/rewards` | `TutorRewardsController_status` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/tutor/rewards/cycles/{cycleId}` | `TutorRewardsController_cycle` | tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutor-rewards` | `AdminTutorRewardsController_queue` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutor-rewards/tutors/{tutorId}` | `AdminTutorRewardsController_status` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/tutor-rewards/tutors/{tutorId}/courses/{courseId}/decisions` | `AdminTutorRewardsController_decide` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/charity-fund/balance` | `CharityFundController_balance` | See controller/guards | Source contract only; runtime evidence recorded separately |
| `GET /api/notifications` | `NotificationsController_list` | learner, tutor, admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/notifications/{id}/read` | `NotificationsController_markRead` | learner, tutor, admin | Source contract only; runtime evidence recorded separately |
| `GET /api/learners/me/profile` | `LearnersController_getOwnProfile` | learner | Source contract only; runtime evidence recorded separately |
| `PATCH /api/learners/me/profile` | `LearnersController_updateOwnProfile` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/users/me/saved-tutors` | `SavedTutorsController_list` | learner | Source contract only; runtime evidence recorded separately |
| `PUT /api/users/me/saved-tutors/{tutorId}` | `SavedTutorsController_save` | learner | Source contract only; runtime evidence recorded separately |
| `DELETE /api/users/me/saved-tutors/{tutorId}` | `SavedTutorsController_remove` | learner | Source contract only; runtime evidence recorded separately |
| `GET /api/users/me/saved-offerings` | `SavedOfferingsController_list` | learner | Source contract only; runtime evidence recorded separately |
| `PUT /api/users/me/saved-offerings/{offeringId}` | `SavedOfferingsController_save` | learner | Source contract only; runtime evidence recorded separately |
| `DELETE /api/users/me/saved-offerings/{offeringId}` | `SavedOfferingsController_remove` | learner | Source contract only; runtime evidence recorded separately |
| `POST /api/identity/verification/start` | `IdentityController_startVerification` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/identity/verification/status` | `IdentityController_getVerificationStatus` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `GET /api/identity/verification/challenge` | `IdentityController_getChallenge` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/identity/verification/submit` | `IdentityController_submitVerification` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/identity/verification/submit-provider` | `IdentityController_submitProviderEvidence` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/identity/verification/document/start` | `IdentityController_documentStart` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/identity/verification/document/complete` | `IdentityController_documentComplete` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/identity/verification/document/transport-grant` | `IdentityController_documentTransportGrant` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/identity/verification/face/start` | `IdentityController_faceStart` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/identity/verification/face/complete` | `IdentityController_faceComplete` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/identity/verification/nfc/start` | `IdentityController_nfcStart` | learner, tutor | Source contract only; runtime evidence recorded separately |
| `POST /api/identity/verification/nfc/complete` | `IdentityController_nfcComplete` | learner, tutor | Source contract only; runtime evidence recorded separately |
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
| `GET /api/admin/classes/moderation-queue` | `AdminRecordsController_classPostModerationQueue` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/classes/{id}/moderation` | `AdminRecordsController_classPostModeration` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/classes/{id}/moderation` | `AdminRecordsController_decideClassPostModeration` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/offerings/moderation-queue` | `AdminRecordsController_offeringModerationQueue` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/offerings/{id}/moderation` | `AdminRecordsController_offeringModeration` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/offerings/{id}/moderation` | `AdminRecordsController_decideOfferingModeration` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/reviews` | `AdminRecordsController_reviews` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/appeals` | `AdminRecordsController_appeals` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/users/{id}/history` | `AdminUsersController_history` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/users` | `AdminUsersController_getUsers` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/users/{id}` | `AdminUsersController_getUserDetails` | admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/admin/users/{id}/status` | `AdminUsersController_updateUserStatus` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutors` | `AdminTutorsController_list` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutors/{id}` | `AdminTutorsController_detail` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/tutors/{id}/history` | `AdminTutorsController_history` | admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/admin/tutors/{id}/moderation` | `AdminTutorsController_decide` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/identity/reviews/claim-next` | `AdminIdentityController_claimNext` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/identity/reviews/current` | `AdminIdentityController_current` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/identity/reviews/current/evidence/{kind}` | `AdminIdentityController_evidence` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/identity/reviews/current/approve` | `AdminIdentityController_approve` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/identity/reviews/current/reject` | `AdminIdentityController_reject` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/identity` | `AdminIdentityController_legacyRead[0]` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/identity/queue/next` | `AdminIdentityController_legacyRead[1]` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/identity/{id}` | `AdminIdentityController_legacyRead[2]` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/identity/{id}/history` | `AdminIdentityController_legacyRead[3]` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/identity/{id}/approve` | `AdminIdentityController_legacyDecision[0]` | admin | Source contract only; runtime evidence recorded separately |
| `POST /api/admin/identity/{id}/reject` | `AdminIdentityController_legacyDecision[1]` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/reports` | `AdminReportsController_list` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/reports/{id}` | `AdminReportsController_detail` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/reports/{id}/history` | `AdminReportsController_history` | admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/admin/reports/{id}/status` | `AdminReportsController_decide` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance` | `AdminFinanceController_summary` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/class-reconciliation` | `AdminFinanceController_classReconciliation` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/transactions` | `AdminFinanceController_transactions` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/transactions/{id}` | `AdminFinanceController_transaction` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/transactions/{id}/entries` | `AdminFinanceController_entries` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/escrows` | `AdminFinanceController_escrows` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/finance/payouts` | `AdminFinanceController_payouts` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/admin/dashboard` | `AdminDashboardController_getDashboard` | admin | Source contract only; runtime evidence recorded separately |
| `GET /api/super-admin/settings` | `SuperAdminController_settings` | super_admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/super-admin/settings` | `SuperAdminController_updateSettings` | super_admin | Source contract only; runtime evidence recorded separately |
| `GET /api/super-admin/audit` | `SuperAdminController_audit` | super_admin | Source contract only; runtime evidence recorded separately |
| `GET /api/super-admin/admins` | `SuperAdminController_list` | super_admin | Source contract only; runtime evidence recorded separately |
| `POST /api/super-admin/admins` | `SuperAdminController_create` | super_admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/super-admin/admins/{id}/lock` | `SuperAdminController_lock` | super_admin | Source contract only; runtime evidence recorded separately |
| `PATCH /api/super-admin/admins/{id}/unlock` | `SuperAdminController_unlock` | super_admin | Source contract only; runtime evidence recorded separately |
