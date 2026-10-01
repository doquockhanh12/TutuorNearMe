# Legacy skeleton notes (archived)

These are the original placeholder README contents from the initial full-stack skeleton. They are retained for history only. The current product is a frontend-only prototype; none of these directories implies an active backend, database, API, or TypeScript implementation.

## apps/api/README.md

# API

Backend application container. Recommended structure is domain-module based rather than one large controller/service folder.

## apps/api/src/modules/admin/README.md

# admin

Admin-only orchestration, dashboard summaries and account-issue operations.

## apps/api/src/modules/auth/README.md

# auth

Authentication, session/token handling, login/register and role authorization.

## apps/api/src/modules/availability/README.md

# availability

Tutor available time slots and schedule validation.

## apps/api/src/modules/locations/README.md

# locations

Area/location data used by tutor teaching areas and learner filters.

## apps/api/src/modules/reviews/README.md

# reviews

Post-lesson tutor review creation and admin moderation.

## apps/api/src/modules/sessions/README.md

# sessions

Confirmed tutoring lessons/sessions and completion status. Recommended derived domain.

## apps/api/src/modules/shared/README.md

# shared

Cross-cutting utilities: errors, response format, validation helpers, logging, auth middleware.

## apps/api/src/modules/subjects/README.md

# subjects

Subject catalog CRUD and tutor-subject relationships.

## apps/api/src/modules/tutoring-requests/README.md

# tutoring-requests

Learner -> tutor request lifecycle, statuses, accept/reject and schedule confirmation.

## apps/api/src/modules/tutors/README.md

# tutors

TutorProfile lifecycle and tutor-specific profile data.

## apps/api/src/modules/users/README.md

# users

Base account/profile management for learners/parents and shared user status.

## apps/web/src/app/README.md

# app

Place router configuration, root providers, authentication guards, app shell and global error/loading boundaries here.

## apps/web/src/assets/README.md

# Assets

Local images/icons/illustrations that are part of the product. Avoid storing generated build output here.

## apps/web/src/components/README.md

# Shared Components

Reusable product components belong here, e.g. AppShell, Button, Input, Select, Dialog, Badge, DataTable, Avatar, EmptyState, Pagination, SearchBox and FilterBar.

## apps/web/src/design-system/README.md

# Design System

Store shared tokens/theme definitions and UI primitives here.

Color palette is intentionally TBD. Start with semantic token names (`brand`, `surface`, `text`, `muted`, `success`, `warning`, `danger`, `info`) and map them to actual values only after visual direction is approved.

## apps/web/src/hooks/README.md

# Hooks

Reusable frontend hooks: auth/session, debounced search, pagination, query state, responsive helpers, etc.

## apps/web/src/services/README.md

# Services

API clients and request helpers. Keep network concerns out of visual components.

## apps/web/src/types/README.md

# Types

Shared frontend types/interfaces. Prefer deriving API types from a shared schema later if the stack supports it.

## database/migrations/README.md

# Migrations

Framework-generated or handwritten migrations go here after the database technology is chosen.

## database/README.md

# Database

Database artifacts are separated from application code so schema, migrations and seed data remain reviewable.

## database/schema/README.md

# Schema

Place DBML/SQL/ORM schema definitions here. Start from `docs/data/DATA_MODEL.md` and refine before coding persistence logic.

## database/seeds/README.md

# Seeds

Demo data for subjects, locations, tutor profiles, requests and reviews. Never put real user personal data in seed files.

## scripts/README.md

# Scripts

Development/setup/data scripts belong here after tooling is selected, e.g. seed database, create demo accounts, lint/check or local bootstrap.

## tests/api/README.md

# API Tests

Unit/integration tests for domain services, validation, authorization and request state transitions.

## tests/e2e/README.md

# E2E Tests

Core end-to-end journeys across Learner, Tutor and Admin. Focus on the MVP flows first.

## tests/README.md

# Tests

Test folders are split by layer. Add testing framework configuration after the runtime/framework is selected.

## tests/web/README.md

# Web Tests

Component/integration tests for frontend behavior, forms, role guards and UI states.

## PROJECT_TREE.txt

The original skeleton tree is kept below verbatim. It is not the current project tree.

```text
TutorNearMe_Project_Skeleton/
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   └── modules/
│   │   │       ├── admin/
│   │   │       │   └── README.md
│   │   │       ├── auth/
│   │   │       │   └── README.md
│   │   │       ├── availability/
│   │   │       │   └── README.md
│   │   │       ├── locations/
│   │   │       │   └── README.md
│   │   │       ├── reviews/
│   │   │       │   └── README.md
│   │   │       ├── sessions/
│   │   │       │   └── README.md
│   │   │       ├── shared/
│   │   │       │   └── README.md
│   │   │       ├── subjects/
│   │   │       │   └── README.md
│   │   │       ├── tutoring-requests/
│   │   │       │   └── README.md
│   │   │       ├── tutors/
│   │   │       │   └── README.md
│   │   │       └── users/
│   │   │           └── README.md
│   │   └── README.md
│   └── web/
│       ├── src/
│       │   ├── app/
│       │   │   └── README.md
│       │   ├── assets/
│       │   │   └── README.md
│       │   ├── components/
│       │   │   └── README.md
│       │   ├── design-system/
│       │   │   └── README.md
│       │   ├── features/
│       │   │   ├── admin/
│       │   │   │   └── DESIGN.md
│       │   │   ├── learner/
│       │   │   │   └── DESIGN.md
│       │   │   └── tutor/
│       │   │       └── DESIGN.md
│       │   ├── hooks/
│       │   │   └── README.md
│       │   ├── services/
│       │   │   └── README.md
│       │   └── types/
│       │       └── README.md
│       └── README.md
├── database/
│   ├── migrations/
│   │   └── README.md
│   ├── schema/
│   │   └── README.md
│   ├── seeds/
│   │   └── README.md
│   └── README.md
├── docs/
│   ├── architecture/
│   │   ├── ARCHITECTURE.md
│   │   └── ROUTING_AND_ROLES.md
│   ├── data/
│   │   └── DATA_MODEL.md
│   ├── deliverables/
│   │   └── COURSE_DELIVERABLES.md
│   ├── flows/
│   │   ├── ADMIN_FLOW.md
│   │   ├── LEARNER_FLOW.md
│   │   └── TUTOR_FLOW.md
│   ├── planning/
│   │   ├── BACKLOG.md
│   │   └── MVP_SCOPE.md
│   ├── requirements/
│   │   ├── FUNCTIONAL_REQUIREMENTS.md
│   │   └── NON_FUNCTIONAL_REQUIREMENTS.md
│   └── screens/
│       └── SCREEN_INVENTORY.md
├── prompts/
│   ├── 00_MASTER_CONTEXT.md
│   ├── 01_LEARNER_UI_PROMPT.md
│   ├── 02_TUTOR_UI_PROMPT.md
│   ├── 03_ADMIN_UI_PROMPT.md
│   └── 04_VISUAL_QA_PROMPT.md
├── references/
│   ├── FIGMA_REFERENCE.md
│   ├── IE104_Quan_ly_du_an.xlsm
│   ├── SOURCE_SUMMARY.md
│   └── workflow-3-roles.png
├── scripts/
│   └── README.md
├── tests/
│   ├── api/
│   │   └── README.md
│   ├── e2e/
│   │   └── README.md
│   ├── web/
│   │   └── README.md
│   └── README.md
├── .editorconfig
├── .gitignore
├── AGENTS.md
├── DESIGN.md
├── PROJECT_BRIEF.md
└── README.md
```
