# TutorNearMe Mobile — Coral Bloom Design System & Architecture (`apps/mobile`)

Clean-slate rebuild of **all 35 mobile screens** in React Native (`apps/mobile/src/`), visually unified 1:1 with the upgraded Website (`apps/web`) **Coral Bloom vNext (Light)** and **Warm Obsidian (Dark)** palette, Single Source of Truth domain/scheduling logic (`webSsotBridge.js`), **130 Coral Bloom 3D illustrations**, and **12 Lucian UX/UI** elements.

Set `EXPO_PUBLIC_DATA_MODE=DEMO` to open the redesigned screens with local demo data. Development sessions without an API URL default to demo. API-configured sessions and release builds default to the existing native Auth V5 and Regula verification flow.

---

## 1. Unified Website ↔ Mobile Palette Parity (`tokens.js`)

Automated parity test: [`coralThemeParity.test.mjs`](tests/coralThemeParity.test.mjs) (100% hex match against `apps/web/src/styles/tokens.css`).

| Token Role | Coral Bloom Light (`LIGHT_COLORS`) | Warm Obsidian Dark (`DARK_COLORS`) |
|---|---|---|
| Canvas | `#FAF8F6` | `#0D131F` |
| Surface | `#FFFFFF` | `#151D2E` |
| Surface Subtle | `#FAF6F3` | `#111827` |
| Surface Raised | `#F1F5F9` | `#1B253B` |
| Border / Strong | `#E8E4DC` / `#CBD5E1` | `#263248` / `#334155` |
| Coral Border | `#F2DCD6` | `rgba(242, 100, 87, 0.34)` |
| Ink Primary / Secondary | `#18213B` / `#4B5874` | `#F8FAFC` / `#CBD5E1` |
| Brand Coral / Hover | `#D83D2E` / `#B82F22` | `#F26457` / `#FF7A6E` |
| Brand Coral Soft / Tint | `#F26457` / `#FFF0ED` | `#F26457` / `rgba(242, 100, 87, 0.16)` |
| Brand Text | `#B82F22` | `#FF8A7A` |
| Semantic Lime | `#58CC02` (`#EEFCE3` bg, `#2E7000` ink) | `#7EE33B` (`rgba(88, 204, 2, 0.14)` bg) |
| Semantic Sky | `#1CB0F6` (`#E6F7FF` bg, `#07699A` ink) | `#38BDF8` (`rgba(56, 189, 248, 0.15)` bg) |
| Semantic Purple | `#962FBF` (`#F8EBFC` bg, `#6D1B8F` ink) | `#D8B4FE` (`rgba(168, 85, 247, 0.18)` bg) |
| Semantic Sun | `#FEDA75` (`#FFF9E2` bg, `#7A5800` ink) | `#FCD34D` (`rgba(254, 218, 117, 0.14)` bg) |
| Semantic Danger | `#DC2626` (`#FEF2F2` bg, `#93000A` ink) | `#EF4444` (`rgba(239, 68, 68, 0.16)` bg) |
| Chart Tiers (Low / Med / High) | `#1CB0F6` / `#FEDA75` / `#D83D2E` | Dark sky / sun / coral tiers |

---

## 2. Coral Bloom 3D Assets & Lucian UX/UI MIT Components

### 2.1 Coral Bloom 3D Illustrations
- **130 static PNG assets** indexed via [`coralBloomAssets.js`](src/assets/coralBloomAssets.js) under `apps/mobile/assets/coral-bloom/`.
- Subject icons (`Toán`, `Tiếng Anh`, `Vật lý`, `Hóa học`, `Ngữ văn`, `Piano`, ...), 3D rank medallions (`rank_elite`, `rank_inspiring`, `rank_tutor_of_the_year`), wallet/escrow icons (`earnings_wallet`, `escrow_held`), charity fund toy gift box (`toy_gift_box`), and verified badges (`id_verified` strictly gated to server-confirmed eKYC).

### 2.2 Lucian UX/UI Elements Attribution (MIT License · `https://lucianlabs.dev/uxui-prompt/`)
| Component (`src/components/lucian/`) | Prompt ID | Purpose in TutorNearMe Mobile |
|---|---|---|
| `LucianBottomTabBar.js` | `#057` | Raised center active Coral tab bar (`LEARNER_ROOT_TABS`, `TUTOR_ROOT_TABS`) |
| `LucianAvatarMenu.js` | `#165` | Avatar dropdown menu with role links, theme anchor, & logout footer |
| `LucianCategoryBar.js` | `#242` | Horizontal filter pills (`>=48dp`) with 3D icons & tab counts |
| `LucianQuickActionGrid.js` | `#042` | Quick navigation shortcut grid on Landing & Dashboards |
| `LucianBarChart.js` | `#248` | Interactive 6-month vertical bar chart with 3-tier colors & touch details |
| `LucianBottomSheet.js` | `#089` | Native bottom sheets for Booking, Applying, Deposits, Payouts & Confirmations |
| `LucianSkeleton.js` | `#097` | Non-blocking skeleton loaders |
| `LucianEmptySearch.js` | `#109` | Empty filter recovery state with 1-tap reset chips |
| `LucianToastAndAlert.js` | `#112` | Inline status alerts & dismissible banners (never pre-rendered on mount) |
| `LucianNotificationBell.js` | `#174` | Unread badge counter in header chrome |
| `LucianStepProgress.js` | `#201` | Multi-step eKYC & workflow indicator |
| `LucianSegmentedControl.js` | `#198` | Compact Light/Dark segmented switcher |

---

## 3. Clean-Architecture SSOT & Hygiene Guarantees
- **Zero Duplicate Domain Math:** [`webSsotBridge.js`](src/shared/webSsotBridge.js) imports canonical seeds, schedule selectors (`weekDates`, `localDateKey`, `selectPublicTutorSchedule`), ledger arithmetic, Primary Curriculum Guard, School Conflict, Rewards V2.0 (`computeRewardPoolSummary`), and Appeals directly from `apps/web/src/`.
- **Gate 5 Role Isolation & Chrome:** Root `CoralHeader` embeds ZERO Demo Account Switchers; Admin sub-routes are completely excluded from Mobile; suspended accounts (`Phạm Quốc Huy` / `user.appealOnly`) isolate cleanly onto `M31 UserAppealsScreen` with no bottom tabs.
- **Gate 12 Clean Copy:** Verified via [`uiHygiene.test.mjs`](tests/uiHygiene.test.mjs) — 0 spec IDs (`API x.y`), 0 internal audit codes (`LC-AUD-*`), 0 raw `bps` / `CSPRNG` / `NestJS` leaks, 0 legacy teal hex residue.

---

## 4. Real-Device 12-Gate Audit Scores (OPPO CPH2625 · `4T7LPZSCHMT4P7PJ`)

All **35/35 screens** were rendered via Metro Dev Client (`com.tutornearme.verify`, port `8082`) on OPPO CPH2625, captured via real ADB screenshots, visually verified, and signed off by dedicated Android Screen Auditor subagents (**0 Blockers**):

| Wave | Scope | Screens | Score Range | Verdict |
|---|---|---|---|---|
| **Wave 1** | Public, Auth & Legal (`M01–M06`, `M29–M30`) | 8 | `94–98 / 100` | **8/8 APPROVE** |
| **Wave 2** | Learner Core & Booking (`M07–M11`, `M13`) | 6 | `95–97 / 100` | **6/6 APPROVE** |
| **Wave 3** | Learner Classes, Week Schedule & Wallet (`M12`, `M14–M17`) | 5 | `96–99 / 100` | **5/5 APPROVE** |
| **Wave 4** | Tutor Dashboard, Marketplace, Offerings & Classes (`M18–M23`) | 6 | `93–96 / 100` | **6/6 APPROVE** |
| **Wave 5** | Class Detail, Read-Only Timetable, Wallet, Rewards, Profile, Appeals, Help, eKYC, Check-in & SOS (`M24–M28`, `M31–M35`) | 10 | `87–95 / 100` | **10/10 APPROVE** |
| **Total** | **Full Mobile Application** | **35 / 35** | **`87–99 / 100`** | **35/35 APPROVE · 0 Blockers** |

---

## 5. Automated Verification & Cross-Role E2E Summary

- `npm --prefix apps/mobile test`: **68/68 PASS** (`coralThemeParity`, `uiHygiene`, `latestSpecCompliance`, `walletArithmetic`, `storageMigration`, `ssotBridge`, `kyc`, `regula`, `apiClient`, `authRedirect`).
- `npx expo export --platform android` (`apps/mobile`): **PASS** (`923 modules`, `173 assets`, `0 errors`).
- `npm --prefix apps/web test`: **461/461 PASS** (`0` failures).
- **OPPO CPH2625 Cross-Role E2E:** Learner `Nguyễn Minh Anh` posted `Hóa học Lớp 9` (`M11`) → Tutor `Trần Gia Bảo` applied (`M19`) → Learner selected Tutor (`M13` → `Chờ ký quỹ` / `Đã chọn`) → single-week `M15` schedule confirmed zero multi-month overlap (`E2E_learner_schedule_after_match.png`) → accessibility check at `font_scale 1.3` captured cleanly and restored to `1.0` (`E2E_font13_dashboard_dark.png`).
