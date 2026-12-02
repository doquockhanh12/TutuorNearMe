# Graph Report - IE106_tutor_near_me  (2026-11-27)

## Corpus Check
- 311 files · ~179,813 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 3834 nodes · 11862 edges · 147 communities (81 shown, 66 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 485 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Danh tính và phiên
- Lịch sử PostgreSQL
- Danh tính và phiên
- Lịch sử PostgreSQL
- Gia sư và tài liệu
- Lịch sử PostgreSQL
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- Lịch sử PostgreSQL
- Lịch sử PostgreSQL
- Lịch sử PostgreSQL
- Danh tính và phiên
- Hạ tầng dùng chung
- Lịch sử PostgreSQL
- Buổi học và điểm danh
- Lịch sử PostgreSQL
- Quản trị và xét duyệt
- Lịch sử PostgreSQL
- Hạ tầng dùng chung
- Danh tính và phiên
- eKYC và bằng chứng
- Quản trị và xét duyệt
- Quản trị và xét duyệt
- Buổi học và điểm danh
- Lịch sử PostgreSQL
- Thanh toán và ký quỹ
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- Danh tính và phiên
- Hạ tầng dùng chung
- Thanh toán và ký quỹ
- Danh tính và phiên
- Gia sư và tài liệu
- Hồ sơ và Avatar
- Hạ tầng dùng chung
- Lịch sử PostgreSQL
- Đăng lớp và ghép
- Buổi học và điểm danh
- Lịch sử PostgreSQL
- Lịch sử PostgreSQL
- Lịch sử PostgreSQL
- eKYC và bằng chứng
- Hạ tầng dùng chung
- eKYC và bằng chứng
- Hạ tầng dùng chung
- Thanh toán và ký quỹ
- eKYC và bằng chứng
- Hạ tầng dùng chung
- Yêu cầu học
- Xếp lịch và định tuyến
- Hạ tầng dùng chung
- Lịch sử PostgreSQL
- eKYC và bằng chứng
- Lịch sử PostgreSQL
- Danh tính và phiên
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- Lịch sử PostgreSQL
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- eKYC và bằng chứng
- Hạ tầng dùng chung
- Ví và thu nhập
- Lịch sử PostgreSQL
- Lịch sử PostgreSQL
- Đăng lớp và ghép
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- Thông báo
- Đăng lớp và ghép
- Hạ tầng dùng chung
- Gia sư và tài liệu
- Hạ tầng dùng chung
- Danh tính và phiên
- Danh mục
- Lịch sử PostgreSQL
- Đăng lớp và ghép
- eKYC và bằng chứng
- Hạ tầng dùng chung
- Lịch sử PostgreSQL
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- Gia sư và tài liệu
- Hạ tầng dùng chung
- Lịch sử PostgreSQL
- Hạ tầng dùng chung
- eKYC và bằng chứng
- eKYC và bằng chứng
- Hạ tầng dùng chung
- Lịch sử PostgreSQL
- Quản trị và xét duyệt
- Hạ tầng dùng chung
- Gia sư và tài liệu
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- Hồ sơ và Avatar
- Lịch sử PostgreSQL
- Hạ tầng dùng chung
- eKYC và bằng chứng
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- Lịch sử PostgreSQL
- Hạ tầng dùng chung
- Quản trị và xét duyệt
- Xếp lịch và định tuyến
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- Buổi học và điểm danh
- Hạ tầng dùng chung
- Đăng lớp và ghép
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- Gia sư và tài liệu
- Gia sư và tài liệu
- Lịch sử PostgreSQL
- Hạ tầng dùng chung
- Hạ tầng dùng chung
- Đăng lớp và ghép
- Hạ tầng dùng chung
- Buổi học và điểm danh
- Lịch sử PostgreSQL
- Lịch sử PostgreSQL
- Danh tính và phiên
- Hạ tầng dùng chung
- Lịch sử PostgreSQL
- Lịch sử PostgreSQL
- Hạ tầng dùng chung

## God Nodes (most connected - your core abstractions)
1. `AuthPrincipal` - 340 edges
2. `CurrentUser` - 217 edges
3. `public.users` - 176 edges
4. `NoQueryDto` - 143 edges
5. `Roles()` - 124 edges
6. `PageQueryDto` - 104 edges
7. `PrismaService` - 96 edges
8. `public.lessons` - 90 edges
9. `public.tutor_profiles` - 81 edges
10. `public.tutoring_requests` - 75 edges

## Surprising Connections (you probably didn't know these)
- `users_identity_v3_trg` --triggers--> `public.users`  [EXTRACTED]
  supabase/migrations/20261007180000_database_v3_identity_privacy.sql → supabase/migrations/20261006043000_tutornearme_schema.sql
- `users_one_super_admin_uq` --indexes--> `public.users`  [EXTRACTED]
  supabase/migrations/20261016184951_super_admin_management_v1.sql → supabase/migrations/20261006043000_tutornearme_schema.sql
- `tnm_private.admin_actor_ready()` --reads_from--> `public.users`  [EXTRACTED]
  supabase/migrations/20261017130000_admin_operations_review.sql → supabase/migrations/20261006043000_tutornearme_schema.sql
- `tnm_private.ekyc_actor()` --reads_from--> `public.users`  [EXTRACTED]
  supabase/migrations/20261023170000_regula_ekyc_provider_finalization.sql → supabase/migrations/20261006043000_tutornearme_schema.sql
- `tnm_private.auth_v5_primary_mirror()` --writes_to--> `public.users`  [EXTRACTED]
  supabase/migrations/20261112055342_auth_v5_runtime_identity_flows.sql → supabase/migrations/20261006043000_tutornearme_schema.sql

## Import Cycles
- None detected.

## Communities (147 total, 66 thin omitted)

### Community 0 - "Danh tính và phiên"
Cohesion: 0.05
Nodes (53): AuthController, AuthCookieService, AuthLifecycleController, AuthSessionTokens, AuthTransportService, denied(), CsrfGuard, CsrfBinding (+45 more)

### Community 1 - "Lịch sử PostgreSQL"
Cohesion: 0.02
Nodes (138): account_restrictions_active_idx, account_warnings_active_idx, appeal_evidence_appeal_idx, appeal_responses_actor_trg, appeal_responses_appeal_idx, appeals_actor_trg, appeals_one_active_per_issue_user_uq, appeals_queue_idx (+130 more)

### Community 2 - "Danh tính và phiên"
Cohesion: 0.08
Nodes (17): PasswordCandidate, AuthFlowService, conflict(), denied(), digest(), FlowClientContext, FlowOutcome, IdentityProviderGateway (+9 more)

### Community 3 - "Lịch sử PostgreSQL"
Cohesion: 0.04
Nodes (75): class_posts_area_idx, class_posts_discovery_idx, class_posts_learner_idx, education_levels_active_sort_idx, education_levels_parent_idx, public.class_posts, public.education_levels, class_posts_admin_actor_trg (+67 more)

### Community 4 - "Gia sư và tài liệu"
Cohesion: 0.06
Nodes (13): TutorVideoOperationDto, TutorVideoPublicationDto, TutorVideoReviewDto, TutorVideoReviewLeaseDto, TutorVideoUploadIntentDto, playback(), streamVideo(), TutorPublishedVideosController (+5 more)

### Community 5 - "Lịch sử PostgreSQL"
Cohesion: 0.06
Nodes (72): class_applications_one_active_per_tutor_uq, class_applications_post_status_idx, class_applications_tutor_status_idx, class_post_schedule_slots_post_idx, offer_session_slots_offer_idx, public.class_applications, public.class_post_schedule_slots, public.offer_session_slots (+64 more)

### Community 6 - "Hạ tầng dùng chung"
Cohesion: 0.05
Nodes (24): AdminModule, AppController, AppService, AppealsModule, AuthScopeMiddleware, IdentityVerificationGuard, ClassCreationGuard, ClassesModule (+16 more)

### Community 7 - "Hạ tầng dùng chung"
Cohesion: 0.07
Nodes (46): appealSelect, assertScopedSession(), assertTransactionSession(), authRequestScope, invalid(), lockScopedSession(), assertIdentityVerified(), lockVerifiedUser() (+38 more)

### Community 8 - "Lịch sử PostgreSQL"
Cohesion: 0.06
Nodes (61): identity_one_open_session, identity_owner_history, public.identity_verification_evidence_receipts, public.identity_verification_sessions, public.identity_verification_start_operations, ekyc_bindings_immutable, ekyc_case_attempts, ekyc_decisions_immutable (+53 more)

### Community 9 - "Lịch sử PostgreSQL"
Cohesion: 0.07
Nodes (55): public.lesson_learning_records, public.lessons, public.tutor_profiles, tnm_private.d07_guard_request_level(), tnm_private.d07_offer_slot_source(), tnm_private.lesson_evidence, tnm_private.lesson_workflow_access(), tnm_private.lesson_workflow() (+47 more)

### Community 10 - "Lịch sử PostgreSQL"
Cohesion: 0.06
Nodes (60): bank_accounts_one_default_uq, bank_accounts_user_idx, payment_intents_provider_reference_uq, payment_intents_user_status_idx, payout_requests_admin_queue_idx, payout_requests_tutor_status_idx, public.bank_accounts, public.payment_intents (+52 more)

### Community 11 - "Danh tính và phiên"
Cohesion: 0.06
Nodes (27): OTP_STAGING_PROJECT, OtpDeliveryConfig, OtpDeliveryMode, OtpProviderName, otpUnavailable(), readOtpDeliveryConfig(), OtpDeliveryModule, OTP_DELIVERY_PROVIDERS (+19 more)

### Community 12 - "Hạ tầng dùng chung"
Cohesion: 0.08
Nodes (10): LogoutAllDto, AppRole, ROLES_KEY, AuthTransport, roles, Listing, selection, ApplicationListQueryDto (+2 more)

### Community 13 - "Lịch sử PostgreSQL"
Cohesion: 0.07
Nodes (39): class_listing_prices_immutable_trg, class_listing_prices_truncate_trg, public.class_listing_prices, public.guard_class_listing_price_immutable(), class_applications_fixed_creator_fee_trg, class_posts_creator_price_insert_trg, class_posts_creator_price_update_trg, commercial_offers_fixed_creator_fee_trg (+31 more)

### Community 14 - "Buổi học và điểm danh"
Cohesion: 0.07
Nodes (33): AttendanceCaptureService, attendanceImageMaximumBytes, attendanceImages(), attendancePhoto(), attendanceWatermarkLines(), attendanceWatermarkVersion, invalid(), processAttendancePhoto() (+25 more)

### Community 15 - "Lịch sử PostgreSQL"
Cohesion: 0.06
Nodes (41): ledger_entries_guard_trg, ledger_transactions_guard_trg, public.guard_ledger_entry_mutation(), public.guard_ledger_transaction_posting(), public.ledger_entries, public.ledger_transactions, ledger_entries_guard_trg, public.guard_ledger_entry_mutation() (+33 more)

### Community 16 - "Quản trị và xét duyệt"
Cohesion: 0.10
Nodes (10): AdminRecordsService, AdminFinanceService, AuthPrincipal, dateRange(), pageResult(), pagination(), LessonsService, present() (+2 more)

### Community 17 - "Lịch sử PostgreSQL"
Cohesion: 0.08
Nodes (38): public.lesson_cancellations, public.enforce_admin_actor_columns(), public.validate_user_identity_document_v3(), tnm_private.wallet_sandbox_authorize(), tnm_private.wallet_sandbox_command(), tnm_private.wallet_sandbox_config, tnm_private.wallet_sandbox_event(), tnm_private.wallet_sandbox_events (+30 more)

### Community 18 - "Hạ tầng dùng chung"
Cohesion: 0.06
Nodes (8): AppealsController, AppealsService, appealView(), evidenceView(), validatedEvidence(), AppealEvidenceDto, AppealResponseDto, CreateAppealDto

### Community 19 - "Danh tính và phiên"
Cohesion: 0.10
Nodes (20): AccountPasswordCheck, AccountPasswordUnavailableError, bounded(), createRecord(), derive(), hashAccountPassword(), parameters, parseRecord() (+12 more)

### Community 20 - "eKYC và bằng chứng"
Cohesion: 0.06
Nodes (19): accountAdmissionKey(), AuthAdmissionGuard, AuthModule, CsrfPair, ProvisioningModule, PostgresThrottlerStorage, EkycDecision, EkycPolicy (+11 more)

### Community 21 - "Quản trị và xét duyệt"
Cohesion: 0.10
Nodes (17): AdminDataService, AdminDecisionDto, AdminEscrowsQueryDto, AdminIdentityQueryDto, AdminPayoutsQueryDto, AdminReportsQueryDto, AdminSearchDto, AdminTransactionsQueryDto (+9 more)

### Community 22 - "Quản trị và xét duyệt"
Cohesion: 0.10
Nodes (10): AdminIdentityController, requestId(), IdentityEvidenceKind, identityEvidenceKinds, IdentityEvidenceParamsDto, IdentityEvidenceQueryDto, IdentityReviewApproveDto, IdentityReviewClaimDto (+2 more)

### Community 23 - "Buổi học và điểm danh"
Cohesion: 0.11
Nodes (8): AdminClassEvaluationController, AttendanceAppealsController, AttendanceDecisionsController, TutorClassEvaluationController, AttendanceAppealDto, AttendanceDecisionDto, NoShowDecisionDto, TutorEvaluationService

### Community 24 - "Lịch sử PostgreSQL"
Cohesion: 0.07
Nodes (42): class_posts_address_owner_v3_trg, class_posts_dependent_owner_v3_trg, commercial_offers_address_owner_v3_trg, guardian_relationships_active_uq, guardian_relationships_dependent_idx, guardian_relationships_revoke_guard_v3_trg, guardian_relationships_validate_v3_trg, learner_dependents_updated_at_trg (+34 more)

### Community 25 - "Thanh toán và ký quỹ"
Cohesion: 0.10
Nodes (3): CompletionService, SignedProviderGuard, PaymentsService

### Community 26 - "Hạ tầng dùng chung"
Cohesion: 0.09
Nodes (6): ConversationQueryDto, CreateInvitationDto, CreateMessageDto, StartConversationDto, MessagingController, MessagingService

### Community 27 - "Hạ tầng dùng chung"
Cohesion: 0.06
Nodes (11): boundsMs, LatencyHistogram, RuntimeMetricsService, HealthController, HealthModule, measureDatabaseQueries(), PrismaService, validateProductionDatabaseUrl() (+3 more)

### Community 28 - "Danh tính và phiên"
Cohesion: 0.09
Nodes (21): ConfirmedAuthUser, GrantType, UpstreamRevocationOutcome, Provider, ProviderAuthorization, VerifiedFacebookIdentity, VerifiedGoogleIdentity, Binding (+13 more)

### Community 29 - "Hạ tầng dùng chung"
Cohesion: 0.08
Nodes (6): AdminDirectoryQueryDto, ChangeAdminStatusDto, CreateAdminDto, SuperAdminController, reconciliationRequired(), SuperAdminService

### Community 30 - "Thanh toán và ký quỹ"
Cohesion: 0.14
Nodes (8): CreatePaymentDto, FinanceQueryDto, HoldLessonDto, ProviderEventDto, RefundDto, PaymentsController, PayoutRequestsController, WalletEscrowsController

### Community 31 - "Danh tính và phiên"
Cohesion: 0.11
Nodes (11): ProvisioningController, IS_PROVISIONING_KEY, Provisioning(), ApplicationUser, ConfirmedContacts, ProvisioningService, ProvisioningPrincipal, ProvisioningRequest (+3 more)

### Community 32 - "Gia sư và tài liệu"
Cohesion: 0.08
Nodes (20): deliveries, privateReads, ResourceBulkhead, credentialContent(), credentialMaximumBytes, imageLibrary, pdfLibrary, require (+12 more)

### Community 34 - "Hạ tầng dùng chung"
Cohesion: 0.10
Nodes (4): AdminUsersController, AdminUsersService, AdminUsersQueryDto, UpdateUserStatusDto

### Community 35 - "Lịch sử PostgreSQL"
Cohesion: 0.07
Nodes (25): public.platform_settings, class_posts_address_owner_trg, commercial_offers_guard_trg, ledger_transactions_guard_trg, lesson_cancellations_integrity_trg, lesson_learning_records_set_updated_at_trg, lesson_reviews_participants_trg, lessons_request_attributes_trg (+17 more)

### Community 37 - "Buổi học và điểm danh"
Cohesion: 0.26
Nodes (3): CurrentUser, CompletionController, FinanceDisputesController

### Community 38 - "Lịch sử PostgreSQL"
Cohesion: 0.16
Nodes (25): public.tutor_verification_documents, tutor_verification_pending_idx, tnm_private.tutor_credential_cleanup_claim(), tnm_private.tutor_credential_cleanup_complete(), tnm_private.tutor_credential_command(), tnm_private.tutor_credential_list(), tnm_private.tutor_credential_operations, tnm_private.tutor_credential_public() (+17 more)

### Community 39 - "Lịch sử PostgreSQL"
Cohesion: 0.10
Nodes (20): tnm_private.tutor_credential_cleanup_claim(), tnm_private.tutor_credential_command(), tnm_private.tutor_credential_public(), tnm_private.tutor_media_audit, tnm_private.tutor_media_audit_event(), tnm_private.tutor_media_immutable_audit(), tnm_private.tutor_media_moderation_command(), tnm_private.tutor_media_operations (+12 more)

### Community 40 - "Lịch sử PostgreSQL"
Cohesion: 0.10
Nodes (24): tnm_private.registration_contact_matches(), auth_primary_one_open_idx, auth_sms_recipient_rate_idx, auth_v5_identity_insert, auth_v5_primary_mirror, auth_v5_primary_update, auth_v5_switch_receipt_immutable, tnm_private.account_switch_receipts (+16 more)

### Community 41 - "eKYC và bằng chứng"
Cohesion: 0.20
Nodes (22): assertDocumentSigner(), bytes(), ChipCheck, ChipChecks, ecHashes, hashes, NfcCryptoService, sequence() (+14 more)

### Community 42 - "Hạ tầng dùng chung"
Cohesion: 0.15
Nodes (12): AttendanceCaptureIntentDto, AttendanceEvidenceQueryDto, AttendanceGpsDto, CompletionReviewDto, CompletionSubmitDto, CreateLessonDisputeDto, DisputeEvidenceDto, DisputeResolveDto (+4 more)

### Community 43 - "eKYC và bằng chứng"
Cohesion: 0.20
Nodes (15): chipPortraitImage(), fail(), parseOpticalDocumentResult(), RegulaFaceService, array(), digest(), evidenceError(), imageEvidence() (+7 more)

### Community 44 - "Hạ tầng dùng chung"
Cohesion: 0.10
Nodes (3): SavedOfferingsQueryDto, SavedOfferingsController, SavedOfferingsService

### Community 45 - "Thanh toán và ký quỹ"
Cohesion: 0.11
Nodes (16): AppModule, applicationCorsOptions(), applicationOrigin(), trustedProxyConfig(), SAFE_METHODS, httpLogging(), logger, ekycNfcBodyParser() (+8 more)

### Community 46 - "eKYC và bằng chứng"
Cohesion: 0.14
Nodes (6): bindRequestPrincipal(), EkycDocumentTransportService, EkycUploadGrantService, invalidCredentials(), uuidClaim(), IdentityService

### Community 47 - "Hạ tầng dùng chung"
Cohesion: 0.19
Nodes (7): AcceptClassDto, ApplyToClassDto, CreateClassDto, CreateClassOfferDto, CreateClassRequestDto, CreateOfferingDto, FundPendingRequestDto

### Community 48 - "Yêu cầu học"
Cohesion: 0.11
Nodes (7): RequestsController, RequestsQueryDto, participantScope(), present(), requestSelect, RequestsService, SelectedRequest

### Community 49 - "Xếp lịch và định tuyến"
Cohesion: 0.15
Nodes (20): assertMicrobatchReady(), expandFourWeekSchedule(), invalid(), localInstant(), localParts(), microbatchForArrival(), MicrobatchWindow, overlaps() (+12 more)

### Community 50 - "Hạ tầng dùng chung"
Cohesion: 0.11
Nodes (6): CredentialPublicationDto, CredentialReviewAccessDto, CredentialReviewDecisionDto, TutorDocumentOperationDto, TutorDocumentUploadIntentDto, AvatarOperationDto

### Community 51 - "Lịch sử PostgreSQL"
Cohesion: 0.14
Nodes (20): public.app_session_bindings, account_session_contexts_account_idx, account_session_contexts_expiry_idx, auth_v5_account_owner, auth_v5_binding_kind, auth_v5_context_immutable, tnm_private.account_auth_operations, tnm_private.account_refresh_receipts (+12 more)

### Community 52 - "eKYC và bằng chứng"
Cohesion: 0.16
Nodes (7): AssignedEvidence, EkycEvidenceKind, EkycEvidenceService, ekycImage(), kinds, PurgeEvidence, StoredEkycEvidence

### Community 53 - "Lịch sử PostgreSQL"
Cohesion: 0.16
Nodes (19): tnm_private.tutor_media_published(), tnm_private.tutor_video_cleanup_claim(), tnm_private.tutor_video_list(), tnm_private.tutor_videos, tnm_private.tutor_video_command(), tnm_private.tutor_video_processing_claim(), tnm_private.tutor_video_processing_cleanup_claim(), tnm_private.tutor_video_processing_cleanup_complete() (+11 more)

### Community 54 - "Danh tính và phiên"
Cohesion: 0.13
Nodes (16): AccountSessionResult, roles, SessionRow, AccountLoginMethod, AppSessionTokenCodec, AuthV5KeyPurpose, claimNames, deriveAuthV5Key() (+8 more)

### Community 55 - "Hạ tầng dùng chung"
Cohesion: 0.16
Nodes (14): GeoPoint, TravelEstimate, Address, coordinates, distanceSearch(), geoBounds(), MarketplaceDistanceService, point() (+6 more)

### Community 56 - "Hạ tầng dùng chung"
Cohesion: 0.17
Nodes (4): privateFileResponse(), CredentialPublicationController, CredentialReviewController, PublishedCredentialsController

### Community 57 - "Lịch sử PostgreSQL"
Cohesion: 0.09
Nodes (14): audit_logs_actor_time_idx, audit_logs_correlation_idx, audit_logs_entity_idx, public.audit_logs, tnm_private.admin_actor_ready(), tnm_private.admin_audit_history(), tnm_private.admin_identity_metadata(), tnm_private.admin_review_tutor() (+6 more)

### Community 59 - "Hạ tầng dùng chung"
Cohesion: 0.11
Nodes (4): GEO_MAX_AGE_MS, UpdateLearnerProfileDto, LearnersController, LearnersService

### Community 62 - "Ví và thu nhập"
Cohesion: 0.15
Nodes (3): WalletController, WalletTransactionsQueryDto, WalletService

### Community 63 - "Lịch sử PostgreSQL"
Cohesion: 0.16
Nodes (15): scheduling_batches_tutor_fcfs, scheduling_candidates_batch, tnm_private.assert_scheduling_lease(), tnm_private.claim_scheduling_batch(), tnm_private.complete_scheduling_batch(), tnm_private.enqueue_scheduling_candidate(), tnm_private.retry_scheduling_batch(), tnm_private.scheduling_batches (+7 more)

### Community 64 - "Lịch sử PostgreSQL"
Cohesion: 0.13
Nodes (15): lesson_attendance_event_immutable, lesson_attendance_lesson_history_idx, lesson_attendance_verified_event_uq, tnm_private.tutor_annual_reward_entitlements, tnm_private.tutor_class_evaluations, tnm_private.tutor_class_warnings, tnm_private.tutor_rank_history, tutor_annual_reward_entitlements_immutable (+7 more)

### Community 66 - "Hạ tầng dùng chung"
Cohesion: 0.17
Nodes (8): HereLocationService, InternalEstimate, pointFrom(), record(), RoutingTransport, unknownDistance(), unknownRoute(), validPoint()

### Community 67 - "Hạ tầng dùng chung"
Cohesion: 0.13
Nodes (3): CompleteNfcDto, NfcActiveAuthenticationDto, NfcDataGroupDto

### Community 68 - "Thông báo"
Cohesion: 0.15
Nodes (3): NotificationsController, NotificationsQueryDto, NotificationsService

### Community 71 - "Gia sư và tài liệu"
Cohesion: 0.18
Nodes (3): TutorDiscoveryController, serializeProfile(), TutorDiscoveryService

### Community 74 - "Danh mục"
Cohesion: 0.18
Nodes (3): CatalogController, CatalogModule, CatalogService

### Community 75 - "Lịch sử PostgreSQL"
Cohesion: 0.25
Nodes (13): tnm_private.user_avatar_cleanup_claim(), tnm_private.user_avatar_cleanup_complete(), tnm_private.user_avatar_cleanup_failed(), tnm_private.user_avatar_command(), tnm_private.user_avatar_operations, tnm_private.user_avatar_public(), tnm_private.user_avatar_read(), tnm_private.user_avatar_removal_status() (+5 more)

### Community 76 - "Đăng lớp và ghép"
Cohesion: 0.16
Nodes (3): ClassesReadController, ClassesReadService, participantSelection()

### Community 79 - "Lịch sử PostgreSQL"
Cohesion: 0.18
Nodes (15): public.guard_identity_fingerprint_owner_v3(), tnm_private.account_auth_state, tnm_private.account_login_grants, tnm_private.auth_v5_password_candidates(), tnm_private.auth_v5_session_password(), tnm_private.auth_v5_switch_candidate(), auth_v5_primary_consent_immutable, tnm_private.auth_primary_consents (+7 more)

### Community 84 - "Lịch sử PostgreSQL"
Cohesion: 0.19
Nodes (13): class_applications_price_snapshot_trg, class_listing_prices_owner_validation_trg, commercial_offers_price_snapshot_trg, lessons_price_snapshot_trg, public.guard_class_price_snapshots(), public.guard_lesson_price_snapshot(), public.guard_retired_subject_tuition(), public.guard_tutor_class_owner() (+5 more)

### Community 86 - "eKYC và bằng chứng"
Cohesion: 0.15
Nodes (3): EkycDbService, EkycDecisionService, RegulaDocumentService

### Community 87 - "eKYC và bằng chứng"
Cohesion: 0.27
Nodes (7): CompleteDocumentDto, CompleteFaceDto, StartFaceDto, StartIdentityDto, strictInput, SubmitIdentityDto, SubmitRegulaEvidenceDto

### Community 89 - "Lịch sử PostgreSQL"
Cohesion: 0.30
Nodes (13): app_session_bindings_immutable, app_session_bindings_no_truncate, app_session_bindings_owner_generation_idx, app_session_generation_immutable, app_session_generation_no_truncate, app_session_revoke_all_operations_immutable, app_session_revoke_all_operations_no_truncate, app_session_user_barriers_immutable (+5 more)

### Community 97 - "Lịch sử PostgreSQL"
Cohesion: 0.17
Nodes (8): auth_v5_facebook_identity_singleton, auth_v5_grant_integrity, tnm_private.auth_v5_before_user_created(), tnm_private.auth_v5_facebook_identity_guard(), tnm_private.auth_v5_grant_guard(), tnm_private.auth_v5_grant_eligible(), tnm_private.auth_v5_grant_guard(), tnm_private.auth_v5_oauth_candidates()

### Community 98 - "Hạ tầng dùng chung"
Cohesion: 0.27
Nodes (4): ChangePasswordDto, EmailTokenDto, ForgotPasswordDto, ResetPasswordDto

### Community 99 - "eKYC và bằng chứng"
Cohesion: 0.25
Nodes (8): AuthenticatedProviderEvidence, EvidenceCheck, ProviderEvidenceBinding, ProviderEvidenceVerifier, ProviderEvidencePolicy, requiredChecks, validateAuthenticatedProviderEvidence(), validDate()

### Community 102 - "Lịch sử PostgreSQL"
Cohesion: 0.24
Nodes (9): auth_flows_expiry_idx, tnm_private.auth_flows, tnm_private.auth_recovery_outbox, tnm_private.auth_v5_flow_claim(), tnm_private.auth_v5_flow_read(), tnm_private.auth_v5_flow_store(), tnm_private.auth_v5_recovery_dispatch_claim(), tnm_private.auth_v5_recovery_dispatch_finish() (+1 more)

### Community 108 - "Buổi học và điểm danh"
Cohesion: 0.28
Nodes (6): money(), teachingCycleTutorReward(), TutorCoursePeriod, TutorRankState, TutorTier, verifiedNoShowPenalty()

### Community 113 - "Hạ tầng dùng chung"
Cohesion: 0.33
Nodes (3): ApiErrorFilter, codes, diagnostics()

### Community 116 - "Lịch sử PostgreSQL"
Cohesion: 0.43
Nodes (6): phase12_completion_guard, phase12_note_guard, phase12_offer_exit_guard, tnm_private.phase12_guard_completion(), tnm_private.phase12_guard_note(), tnm_private.phase12_guard_offer_exit()

### Community 122 - "Buổi học và điểm danh"
Cohesion: 0.50
Nodes (3): crc32(), evidenceImage(), signature

### Community 124 - "Lịch sử PostgreSQL"
Cohesion: 0.60
Nodes (3): api_rate_limit_expiry_idx, tnm_private.api_rate_limit_buckets, tnm_private.api_rate_limit_increment()

## Knowledge Gaps
- **66 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AuthPrincipal` connect `Quản trị và xét duyệt` to `Danh tính và phiên`, `Danh tính và phiên`, `Gia sư và tài liệu`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Buổi học và điểm danh`, `Hạ tầng dùng chung`, `eKYC và bằng chứng`, `Quản trị và xét duyệt`, `Quản trị và xét duyệt`, `Buổi học và điểm danh`, `Thanh toán và ký quỹ`, `Hạ tầng dùng chung`, `Danh tính và phiên`, `Hạ tầng dùng chung`, `Thanh toán và ký quỹ`, `Gia sư và tài liệu`, `Hồ sơ và Avatar`, `Hạ tầng dùng chung`, `Buổi học và điểm danh`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `eKYC và bằng chứng`, `Hạ tầng dùng chung`, `Yêu cầu học`, `Hạ tầng dùng chung`, `Danh tính và phiên`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `eKYC và bằng chứng`, `Hạ tầng dùng chung`, `Ví và thu nhập`, `Đăng lớp và ghép`, `Thông báo`, `Đăng lớp và ghép`, `Hạ tầng dùng chung`, `Gia sư và tài liệu`, `Hạ tầng dùng chung`, `Đăng lớp và ghép`, `Hạ tầng dùng chung`, `eKYC và bằng chứng`, `Hạ tầng dùng chung`, `Quản trị và xét duyệt`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Hồ sơ và Avatar`, `Hạ tầng dùng chung`, `Quản trị và xét duyệt`, `Hạ tầng dùng chung`, `Gia sư và tài liệu`, `Hạ tầng dùng chung`?**
  _High betweenness centrality (0.153) - this node is a cross-community bridge._
- **Should `Danh tính và phiên` be split into smaller, more focused modules?**
  _Cohesion score 0.05316021558059775 - nodes in this community are weakly interconnected._
- **Why does `public.users` connect `Lịch sử PostgreSQL` to `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`, `Lịch sử PostgreSQL`?**
  _High betweenness centrality (0.038) - this node is a cross-community bridge._
- **Should `Lịch sử PostgreSQL` be split into smaller, more focused modules?**
  _Cohesion score 0.024812362030905078 - nodes in this community are weakly interconnected._
- **Why does `CurrentUser` connect `Buổi học và điểm danh` to `Gia sư và tài liệu`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Quản trị và xét duyệt`, `Hạ tầng dùng chung`, `Quản trị và xét duyệt`, `Quản trị và xét duyệt`, `Buổi học và điểm danh`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Thanh toán và ký quỹ`, `Gia sư và tài liệu`, `Hồ sơ và Avatar`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Yêu cầu học`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `eKYC và bằng chứng`, `Hạ tầng dùng chung`, `Ví và thu nhập`, `Đăng lớp và ghép`, `Thông báo`, `Đăng lớp và ghép`, `Hạ tầng dùng chung`, `Gia sư và tài liệu`, `Hạ tầng dùng chung`, `Đăng lớp và ghép`, `Hạ tầng dùng chung`, `eKYC và bằng chứng`, `Hạ tầng dùng chung`, `Quản trị và xét duyệt`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Hạ tầng dùng chung`, `Hồ sơ và Avatar`, `Hạ tầng dùng chung`, `Quản trị và xét duyệt`, `Hạ tầng dùng chung`, `Gia sư và tài liệu`, `Hạ tầng dùng chung`?**
  _High betweenness centrality (0.037) - this node is a cross-community bridge._
- **Should `Danh tính và phiên` be split into smaller, more focused modules?**
  _Cohesion score 0.0764525993883792 - nodes in this community are weakly interconnected._
- **Should `Lịch sử PostgreSQL` be split into smaller, more focused modules?**
  _Cohesion score 0.04244694132334582 - nodes in this community are weakly interconnected._