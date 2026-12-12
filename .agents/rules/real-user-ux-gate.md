---
trigger: always_on
description: Enforce Layer-1 exploratory real-user UX verification before declaring any UI or user-flow task done.
---

# Layer-1 Gate — Real-User UX Verification

Before concluding PASS or done on any web UI, navigation, or user-flow change:

1. **Read & run `real-user-ux-gate`** (`~/.gemini/config/skills/real-user-ux-gate/SKILL.md`). Never validate solely with a pre-scripted straight-line happy-path test.
2. **Test real non-linear user behavior in `/browser`:** click back and forth across shared header/footer/logo items, move between subpages and landing pages, test browser Back/Forward, reload (`F5`), exit mid-flow, and repeat actions.
3. **Multi-screen responsive verification (never single-viewport):** always verify across multiple distinct breakpoints — mobile portrait (`375×812`/`360×800`), tablet portrait (`768×1024`), tablet landscape/small laptop (`1024×768`), standard laptop (`1366×768`), and wide desktop (`1440×900`/`1920×1080`) — confirming zero horizontal overflow (`scrollWidth <= innerWidth`), no clipped/overlapping UI, and clean Light/Dark parity.
4. **Zero normalization:** Never click "Skip" past unexpected re-triggered intros/overlays/modals, jarring redirects, lost form state, or contradictory copy just to finish a test—stop, diagnose the root cause, and report it explicitly.
5. **Separate reporting from editing:** Restrictions against editing legacy/shared UI never excuse failing to test or report UX bugs caused when shared components interact with the current flow.
