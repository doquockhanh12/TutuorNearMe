# Graph Report - src  (2026-11-22)

## Corpus Check
- 188 files · ~204,205 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 42 file(s) not represented in the graph (top: .css 42)

## Summary
- 1318 nodes · 5517 edges · 53 communities (41 shown, 12 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 40 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Search Query & Public Help
- Post-Class & Offerings Forms
- Demo Domain State & Escrow
- Learner Workspace & API
- Auth & Account Security
- Attendance & Payments API
- App Router & Providers
- Canonical Demo Seed Data
- Weekly Schedule & Calendar
- Tutor Profile & Credentials
- Design System Icons & Buttons
- Wallet & Income Panels
- Admin Finance Management
- Appeals Workflow & Evidence
- Admin Moderation & Blind Media
- Coral Bloom Icon Registry
- Mode Toggle & Notifications
- Live Domain & Invitations
- Classes & Applications API
- Four-Week Courses & Commerce
- Tutor Class Detail & Safety
- Admin Appeals & Classes
- Attendance & No-Show Adjudication
- Lesson Schedule & Detail Modal
- HTTP Client & Session CSRF
- Tutor Dashboard & Onboarding
- Availability Geometry & Config
- Admin Issues & User Shell
- Tutor Class Search Filters
- Admin Dashboard & Overview
- Lesson Completion & Disputes
- Paginated Resource Fetchers
- Admin Identity eKYC Review
- Tutor Dashboard Seed Fixtures
- Error Pages & Boundary
- Tutor Identity Verification
- Motion & Route Loading
- Design System Documentation
- Tutor Tier Summary
- Four-Week Date Helpers
- Tutor Income Selectors
- Lesson Learning Record
- API Coverage Registry
- Plus Jakarta Font License
- Astryx Theme Module
- Curated Class Listings
- Learner Demo Portraits
- Astryx Badge Variant Types
- Demo Learner Lesson Batch

## God Nodes (most connected - your core abstractions)
1. `TNMIcon()` - 183 edges
2. `isApiMode()` - 148 edges
3. `apiClient()` - 144 edges
4. `useDemoDomain()` - 92 edges
5. `Button()` - 83 edges
6. `useDemoAuth()` - 82 edges
7. `PrototypeDomainProvider()` - 70 edges
8. `App()` - 62 edges
9. `ScrollReveal()` - 50 edges
10. `Badge()` - 49 edges

## Surprising Connections (you probably didn't know these)
- `messagesFor()` --indirect_call--> `mapSlot()`  [INFERRED]
  features/domain/LiveDomainContext.jsx → api/learner.js
- `LearnerSchedule()` --indirect_call--> `localDateKey()`  [INFERRED]
  features/learner/LearnerSchedule.jsx → data/tutorSchedule.js
- `generateProposalsFromSlots()` --calls--> `localDateKey()`  [EXTRACTED]
  features/tutor/TutorPostClass.jsx → data/tutorSchedule.js
- `TimetableBoard()` --indirect_call--> `localDateKey()`  [INFERRED]
  features/tutor/TutorTimetable.jsx → data/tutorSchedule.js
- `MessagesDisabledRedirect()` --calls--> `useDemoAuth()`  [EXTRACTED]
  App.jsx → features/auth/DemoAuthContext.jsx

## Import Cycles
- None detected.

## Communities (53 total, 12 thin omitted)

### Community 0 - "Search Query & Public Help"
Cohesion: 0.06
Nodes (64): catalogIds(), classSearchQuery(), formatValue(), present(), tutorSearchQuery(), accessCredential(), createCredentialIntent(), CREDENTIAL_MAX_BYTES (+56 more)

### Community 1 - "Post-Class & Offerings Forms"
Cohesion: 0.07
Nodes (59): tutorFeeInput(), createTutorOffering(), deleteTutorOffering(), detailAfter(), fetchTutorOffering(), getLocalOfferings(), offeringInput(), pendingCreates (+51 more)

### Community 2 - "Demo Domain State & Escrow"
Cohesion: 0.07
Nodes (70): linkedEscrow(), settleEscrow(), addDomainLocation(), addDomainNotification(), addDomainSubject(), approveTutor(), cancelDomainLessonWithPenalty(), canCompleteLesson() (+62 more)

### Community 3 - "Learner Workspace & API"
Cohesion: 0.07
Nodes (57): classPayload(), createLearnerActions(), displayMoneyNumber(), formatName(), learnerPage(), learnerPages(), learnerRead(), loadLearnerDomain() (+49 more)

### Community 4 - "Auth & Account Security"
Cohesion: 0.12
Nodes (42): clearApiSession(), contextSnapshot(), snapshotCurrent(), roles, AccountSecurityPage(), LiveAccountSecurity(), methodLabel, ApiAuthProvider() (+34 more)

### Community 5 - "Attendance & Payments API"
Cohesion: 0.11
Nodes (50): createAttendanceCaptureIntent(), fetchAttendanceCaptureStatus(), finalizeAttendanceCapture(), isValidAttendancePhoto(), isValidMeasuredGps(), lessonBase(), nonEmptyString(), normalizeAttendanceCapture() (+42 more)

### Community 6 - "App Router & Providers"
Cohesion: 0.07
Nodes (52): AccountSecurityPage, AdminApiWorkspace, AdminAppealsPage, AdminClassesPage, AdminDashboard, AdminFinancePage, AdminIssuesPage, AdminLogsPage (+44 more)

### Community 7 - "Canonical Demo Seed Data"
Cohesion: 0.04
Nodes (47): accounts, activeIeltsLessons, activeIeltsSlots, appeals, auditLogs, canonicalFallbackPdfDataUrl, canonicalFourWeekCourses, canonicalShortFallbackPdfDataUrl (+39 more)

### Community 8 - "Weekly Schedule & Calendar"
Cohesion: 0.13
Nodes (37): availabilityLabels(), CANONICAL_TUTOR_ID, END_MINUTES, firstFreeStart(), getBookableRanges(), isFutureSession(), isValidProposal(), latestAllowedStart() (+29 more)

### Community 9 - "Tutor Profile & Credentials"
Cohesion: 0.11
Nodes (42): AVATAR_ALLOWED_TYPES, AVATAR_MAX_BYTES, boundedBlobRequest(), confirmAvatar(), confirmVideo(), createAvatarIntent(), createVideoIntent(), credentialContent() (+34 more)

### Community 10 - "Design System Icons & Buttons"
Cohesion: 0.12
Nodes (25): Button(), getTNMIcon(), FALLBACKS, SIZE_PRESETS, TNMIcon(), AdminApiWorkspaceContent(), errorText(), labels (+17 more)

### Community 11 - "Wallet & Income Panels"
Cohesion: 0.11
Nodes (29): adaptApiIncome(), incomeChartRatio(), tutorTransactionLabel(), useTutorIncome(), banks, button, DemoDepositDialog(), DemoMoneyDialog() (+21 more)

### Community 12 - "Admin Finance Management"
Cohesion: 0.09
Nodes (36): AdminFinancePage(), AdminFinancePageDemo(), card, cell, dateText(), financialStatus(), getOwnerName(), money() (+28 more)

### Community 13 - "Appeals Workflow & Evidence"
Cohesion: 0.14
Nodes (31): appealView(), createAppeal(), fetchAppealDetail(), loadAppeals(), loadAttendanceAppealTargets(), request(), respondToAppeal(), submitAttendanceEventAppeal() (+23 more)

### Community 14 - "Admin Moderation & Blind Media"
Cohesion: 0.18
Nodes (24): Badge(), AdminBlindMediaPanel(), CONTENT_STATUS_LABELS, formatBlindError(), formatBytes(), formatCountdown(), REASON_MAX, AdminReviewsPage() (+16 more)

### Community 15 - "Coral Bloom Icon Registry"
Cohesion: 0.08
Nodes (27): categoryOverrides, existingGroups, fallbackByCategory, fallbackOverrides, ICON_ASSET_BASE, ICON_ASSET_FOLDER_BY_ID, ICON_CATALOG, ICON_COUNTS (+19 more)

### Community 16 - "Mode Toggle & Notifications"
Cohesion: 0.20
Nodes (16): DATA_MODE, isApiMode(), ApiPagination(), NotificationBell(), SidebarItem(), CustomOfferCard(), FloatingChatWidget(), MessagesPage() (+8 more)

### Community 17 - "Live Domain & Invitations"
Cohesion: 0.14
Nodes (25): acceptCommercialOffer(), cancelCommercialOffer(), createCommercialOffer(), invitationPayload(), loadInvitationOfferings(), rejectCommercialOffer(), currentWeek(), financeView() (+17 more)

### Community 18 - "Classes & Applications API"
Cohesion: 0.13
Nodes (24): acceptApplication(), cancelClass(), createClass(), editClass(), fetchClassDetail(), rejectApplication(), submitProposal(), withdrawApplication() (+16 more)

### Community 19 - "Four-Week Courses & Commerce"
Cohesion: 0.16
Nodes (26): generateFourWeekCourseLessons(), resolveFourWeekCourseStatus(), acceptDomainOffer(), accountForTutor(), openDomainConversation(), openDomainSupport(), profileForTutor(), selectTutorTier() (+18 more)

### Community 20 - "Tutor Class Detail & Safety"
Cohesion: 0.17
Nodes (23): tutorMoney(), formatFee(), Interactive3DCard(), SosHoldButton(), dateLabel(), offsetDate(), readFileAsDataUrl(), statusLabel (+15 more)

### Community 21 - "Admin Appeals & Classes"
Cohesion: 0.14
Nodes (21): AdminApiWorkspace(), actionLabels, AdminAppealsPage(), AdminAppealsPageDemo(), emptyActions, PartyEvidence(), AdminClassesPage(), AdminClassesPageDemo() (+13 more)

### Community 22 - "Attendance & No-Show Adjudication"
Cohesion: 0.24
Nodes (22): adminLesson(), appealAttendance(), appealNoShow(), decideAttendance(), decideNoShow(), evaluateTutorClass(), fetchAttendanceCase(), fetchAttendanceEvidence() (+14 more)

### Community 23 - "Lesson Schedule & Detail Modal"
Cohesion: 0.25
Nodes (15): shortDate(), timeLabel(), selectFourWeekCourses(), LearnerLessonDetailModal(), LearnerSchedule(), parse24HourTime(), TimeConfirmation(), LessonDetailModal() (+7 more)

### Community 24 - "HTTP Client & Session CSRF"
Cohesion: 0.25
Nodes (18): csrf(), normalizeHeaders(), refreshSession(), request(), scopedRequest(), setSessionCsrf(), stripContextHeaders(), adoptAccountContext() (+10 more)

### Community 25 - "Tutor Dashboard & Onboarding"
Cohesion: 0.21
Nodes (14): listCredentials(), fetchIdentityVerificationStatus(), fetchTutorOfferings(), schedulingMessage(), schedulingPending(), SchedulingStatus(), DashboardRequests(), preferredDaysLabel() (+6 more)

### Community 26 - "Availability Geometry & Config"
Cohesion: 0.18
Nodes (17): acceptanceResult(), isValidAvailability(), normalizeRanges(), overlaps(), subtractLessons(), subtractRange(), hasUploadedStudentCard(), reconcileSubjectCatalog() (+9 more)

### Community 27 - "Admin Issues & User Shell"
Cohesion: 0.20
Nodes (12): distanceLabel(), Avatar(), AccountReportHistory(), date(), AdminIssuesPage(), AdminIssuesPageDemo(), ISSUE_TABS, AdminHeader() (+4 more)

### Community 28 - "Tutor Class Search Filters"
Cohesion: 0.18
Nodes (13): demoReferenceData, classSearchMetadata, feeBounds, filterTutorClasses(), fitsSavedAvailability(), requestMetadata(), savedFreeRanges(), allAvailable (+5 more)

### Community 29 - "Admin Dashboard & Overview"
Cohesion: 0.24
Nodes (14): SearchInput(), StatItem(), AdminDashboard(), AdminDashboardDemo(), ApprovalSection(), createStatIcon(), IssueSection(), LiveClassesSection() (+6 more)

### Community 30 - "Lesson Completion & Disputes"
Cohesion: 0.28
Nodes (11): attachLessonDisputeEvidence(), completeLessonApi(), createLessonDispute(), fetchAdminDispute(), fetchAdminDisputeEvidence(), fetchLessonCompletion(), fetchLessonEvidence(), lessonPath() (+3 more)

### Community 31 - "Paginated Resource Fetchers"
Cohesion: 0.33
Nodes (11): fetchClassApplications(), fetchOwnApplications(), searchClasses(), fetchLessons(), apiPage(), fetchTutorRequests(), tutorPages, fetchWallet() (+3 more)

### Community 32 - "Admin Identity eKYC Review"
Cohesion: 0.36
Nodes (9): claimIdentityReview(), currentIdentityReview(), decideIdentityReview(), identityEvidenceKinds, identityReviewError(), identityReviewEvidence(), AdminIdentityReviewPage(), AssignedReview() (+1 more)

### Community 33 - "Tutor Dashboard Seed Fixtures"
Cohesion: 0.17
Nodes (10): tutorDashboardScheduleReference, dashboardIncome, dashboardProfile, dashboardRequests, initialScheduleChecks, octoberIncome, scheduleDays, scheduledCells (+2 more)

### Community 35 - "Error Pages & Boundary"
Cohesion: 0.29
Nodes (5): AppErrorBoundary, ErrorLayout(), ForbiddenPage(), NotFoundPage(), ServerErrorPage()

### Community 36 - "Tutor Identity Verification"
Cohesion: 0.28
Nodes (6): startIdentityVerification(), ApiTutorVerification(), CHIP_CHECK_LABELS, EKYC_STATUS_LABELS, MODERATION_LABELS, TutorVerification()

### Community 37 - "Motion & Route Loading"
Cohesion: 0.28
Nodes (4): CORAL_LOADER_ANIMATION, LoadingSpinner(), RouteLoadingFallback(), AnimatedRouteLayout()

### Community 38 - "Design System Documentation"
Cohesion: 0.33
Nodes (6): TutorNearMe Coral Bloom 3D Icon Set (130 PNG RGBA 512x512), Icon Coverage Audit Report (IconCoverageAudit_130.md), Icon Locations and SHA-256 Manifest (icon-locations.json), Icon Registry (iconRegistry.js), Lucide Icons, TNMIcon Component (TNMIcon.jsx)

### Community 39 - "Tutor Tier Summary"
Cohesion: 0.29
Nodes (6): EVENT_LABELS, PERIOD_REASON_LABELS, PERIOD_STATUS_LABELS, RANK_ICON, RANK_LABELS, statBoxStyle

### Community 40 - "Four-Week Date Helpers"
Cohesion: 0.40
Nodes (5): computeFirstCourseSessionDate(), formatDateKey(), formatMinuteRange(), normalizeFourWeekSlot(), parseIsoDateAtNoon()

### Community 41 - "Tutor Income Selectors"
Cohesion: 0.70
Nodes (4): eligibleIncomeLessons(), lastCalendarMonths(), monthlyIncome(), selectTutorIncome()

## Knowledge Gaps
- **4 isolated node(s):** `Icon Locations and SHA-256 Manifest (icon-locations.json)`, `Icon Coverage Audit Report (IconCoverageAudit_130.md)`, `Lucide Icons`, `Plus Jakarta Sans Font Software`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 272 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **12 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `apiClient()` connect `Classes & Applications API` to `Search Query & Public Help`, `Post-Class & Offerings Forms`, `Learner Workspace & API`, `Auth & Account Security`, `Attendance & Payments API`, `Tutor Profile & Credentials`, `Design System Icons & Buttons`, `Appeals Workflow & Evidence`, `Admin Moderation & Blind Media`, `Mode Toggle & Notifications`, `Live Domain & Invitations`, `Attendance & No-Show Adjudication`, `Lesson Schedule & Detail Modal`, `HTTP Client & Session CSRF`, `Tutor Dashboard & Onboarding`, `Lesson Completion & Disputes`, `Paginated Resource Fetchers`, `Admin Identity eKYC Review`, `Tutor Identity Verification`?**
  _High betweenness centrality (0.112) - this node is a cross-community bridge._
- **What connects `Icon Locations and SHA-256 Manifest (icon-locations.json)`, `Icon Coverage Audit Report (IconCoverageAudit_130.md)`, `Lucide Icons` to the rest of the system?**
  _4 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Search Query & Public Help` be split into smaller, more focused modules?**
  _Cohesion score 0.05787545787545788 - nodes in this community are weakly interconnected._
- **Why does `isApiMode()` connect `Mode Toggle & Notifications` to `Search Query & Public Help`, `Post-Class & Offerings Forms`, `Demo Domain State & Escrow`, `Learner Workspace & API`, `Auth & Account Security`, `App Router & Providers`, `Weekly Schedule & Calendar`, `Tutor Profile & Credentials`, `Design System Icons & Buttons`, `Wallet & Income Panels`, `Admin Finance Management`, `Appeals Workflow & Evidence`, `Admin Moderation & Blind Media`, `Classes & Applications API`, `Tutor Class Detail & Safety`, `Admin Appeals & Classes`, `Attendance & No-Show Adjudication`, `Lesson Schedule & Detail Modal`, `HTTP Client & Session CSRF`, `Tutor Dashboard & Onboarding`, `Admin Issues & User Shell`, `Admin Dashboard & Overview`, `Tutor Identity Verification`, `Tutor Tier Summary`, `Lesson Learning Record`?**
  _High betweenness centrality (0.095) - this node is a cross-community bridge._
- **Should `Post-Class & Offerings Forms` be split into smaller, more focused modules?**
  _Cohesion score 0.07404664938911515 - nodes in this community are weakly interconnected._
- **Why does `TNMIcon()` connect `Design System Icons & Buttons` to `Search Query & Public Help`, `Post-Class & Offerings Forms`, `Demo Domain State & Escrow`, `Learner Workspace & API`, `Auth & Account Security`, `Attendance & Payments API`, `Weekly Schedule & Calendar`, `Tutor Profile & Credentials`, `Wallet & Income Panels`, `Admin Finance Management`, `Appeals Workflow & Evidence`, `Admin Moderation & Blind Media`, `Mode Toggle & Notifications`, `Tutor Class Detail & Safety`, `Admin Appeals & Classes`, `Attendance & No-Show Adjudication`, `Lesson Schedule & Detail Modal`, `Tutor Dashboard & Onboarding`, `Admin Issues & User Shell`, `Admin Dashboard & Overview`, `Lesson Completion & Disputes`, `Admin Identity eKYC Review`, `Error Pages & Boundary`, `Tutor Identity Verification`, `Tutor Tier Summary`, `Lesson Learning Record`?**
  _High betweenness centrality (0.094) - this node is a cross-community bridge._
- **Should `Demo Domain State & Escrow` be split into smaller, more focused modules?**
  _Cohesion score 0.06553128470936691 - nodes in this community are weakly interconnected._