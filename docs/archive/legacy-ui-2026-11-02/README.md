# Archived legacy UI material — TutorNearMe (2026-11-02)

**NON-AUTHORITATIVE / RECOVERY ONLY.** This directory holds the previous static visual drafts, old Stitch/Figma references and superseded DESIGN.md documents. The live design mandate is at workspace root `DESIGN.md`; the current implementation contract is `docs/design/WEB_REDESIGN_BLUEPRINT.md` plus `FEATURE_PRESERVATION.md`.

## What was removed from active search paths

- `docs/design/LEARNER_TUTOR_DESIGN.md` (old narrow-scope Coral Bloom v2.0), `STITCH_VISUAL_DIRECTION_2026-10-12.md`, `LEARNER_STITCH_IMPLEMENTATION_2026-10-12.md`.
- `apps/web/src/features/tutor/DESIGN.md` and its `.impeccable/design.json` sidecar — historic Tutor indigo/Plus Jakarta system. Both preserved together so the relative sidecar reference remains auditable.
- `reference/stitch/` — 25 screenshot/HTML/metadata files of older design.
- `reference/final/` — 26 original static HTML/CSS/JS/README files, including **the user-valued tutor-timetable visual/layout reference**.
- `reference/figma/` — 3 empty Learner/Tutor/Admin placeholder directories, **no native Figma design files were present**.
- `DESIGN_2026-11-02_before_vnext.md` — backup of root DESIGN.md before the new mandate.
- `codextask.txt` (if present here) — older API phase prompt, not an active Antigravity design assignment.

All original file names and relative paths are preserved **under this archive root**. `manifest.json` records per-file SHA-256 digest, size and original location. Nothing was permanently removed; no app JSX/CSS components or backend files were deleted.

## What was intentionally NOT removed

- The React/Vite source, CSS, assets, routes and tests.
- The 130 Coral Bloom original icons/registry/manifests.
- All business rules, API specification and backend docs under `docs/api/`.
- `docs/planning/PRODUCT_SPEC.md` and `AGENTS.md` operational safety.
- `apps/web/src/features/scheduling/WeeklyTimeline.jsx`, geometry, validators, and the actual Learner/Tutor class-post forms.
- Screenshots `artifacts/tutor-timetable-restored/desktop.jpg` and `mobile-320.jpg`, as protected reusable UX evidence.
- The public/auth, Tutor/Admin and all 54 web URL behaviors present at the time of archive.

## Recover safely (example, PowerShell from repository root)

```powershell
# Copy back ONLY the file needed; do not overwrite a redesigned file blindly.
Copy-Item "docs/archive/legacy-ui-2026-11-02/docs/design/LEARNER_TUTOR_DESIGN.md" "docs/design/LEARNER_TUTOR_DESIGN.restored.md"

# The original timetable prototype, if needed for visual study:
Get-ChildItem "docs/archive/legacy-ui-2026-11-02/reference/final/tutor-timetable/"
```

The archive is intentionally ignored by default search/agent context. Open specific files only to recover **behavioral value**; do not accidentally promote historic colors, old mock business flows, or outdated design instructions to current authority.

## Archive quality guarantee

The archival action checks every original file's SHA-256 against its relocated copy. Later checks can re-run on `manifest.json`. A file moved out of Git's tracked path may appear as “deleted” in `git status`, while its preserved archive copy appears untracked. **Do not run `git clean -fd` or force reset/push until archived files are intentionally added/committed.**

