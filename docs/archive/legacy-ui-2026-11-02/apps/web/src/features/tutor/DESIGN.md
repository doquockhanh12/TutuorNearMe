---
name: "TutorNearMe Tutor workspace"
description: "Scoped Stitch-derived Organic Modern system for the Tutor browser demo"
colors:
  primary: "#3525cd"
  primary-hover: "#2c1eb5"
  primary-container: "#4f46e5"
  on-primary: "#ffffff"
  primary-fixed: "#e2dfff"
  on-primary-fixed-variant: "#3323cc"
  secondary-container: "#fea619"
  secondary-fixed: "#ffddb8"
  on-secondary-fixed: "#2a1700"
  tertiary: "#005338"
  tertiary-fixed: "#6ffbbe"
  on-tertiary-fixed: "#002113"
  background: "#faf8ff"
  surface-container-lowest: "#ffffff"
  surface-container-low: "#f2f3ff"
  surface-container: "#eaedff"
  surface-container-high: "#e2e7ff"
  surface-container-highest: "#dae2fd"
  on-surface: "#131b2e"
  on-surface-variant: "#464555"
  error-container: "#ffdad6"
  on-error-container: "#93000a"
typography:
  display:
    fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: "clamp(1.75rem, 3vw, 2.25rem)"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  title:
    fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.15rem"
    fontWeight: 700
  body:
    fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
  label:
    fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
rounded:
  sm: "8px"
  md: "16px"
  lg: "32px"
  xl: "48px"
  full: "9999px"
spacing:
  compact-gap: "0.5rem"
  control-gap: "0.75rem"
  item: "1rem"
  panel: "1.5rem"
  section: "2rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0.65rem 1.25rem"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface-container-high}"
    textColor: "{colors.primary}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0.65rem 1.25rem"
  button-white:
    backgroundColor: "{colors.surface-container-lowest}"
    textColor: "{colors.primary}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0.65rem 1.25rem"
  input:
    backgroundColor: "{colors.surface-container-low}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.md}"
    padding: "0.75rem 1rem"
  nav-active:
    backgroundColor: "{colors.surface-container-low}"
    textColor: "{colors.primary}"
    rounded: "{rounded.full}"
    padding: "8px 10px"
  badge-primary:
    backgroundColor: "{colors.primary-fixed}"
    textColor: "{colors.on-primary-fixed-variant}"
    rounded: "{rounded.full}"
    padding: "0.25rem 0.65rem"
  card:
    backgroundColor: "{colors.surface-container-lowest}"
    rounded: "{rounded.lg}"
    padding: "1.5rem"
---

# Design System: TutorNearMe Tutor workspace

## Overview

**Creative North Star: "Organic Modern Tutor workspace"**

The Tutor workspace uses a pale lavender canvas, white rounded surfaces and concentrated indigo actions. Plus Jakarta Sans gives headings, controls and dense teaching information one consistent voice; amber and green distinguish supporting status information.

This is a scoped record of the implemented React, JavaScript, CSS and Vite browser demo. It applies to Tutor pages and the Tutor branch of messages. The separate Learner, Admin and Auth surfaces keep their own systems.

**Key Characteristics:**

- Lavender tonal layering with indigo actions.
- Rounded panels and pill controls.
- Compact operational content with responsive column changes.
- Visible keyboard focus and reduced-motion support.

Visual authority is the current Stitch project (16580336374153964739), as mapped by [design-contract.json](../../../../../artifacts/tutor-stitch-2026-10-15/design-contract.json). [discovery.json](../../../../../artifacts/tutor-stitch-2026-10-15/discovery.json) identifies the screens; [reference-access.json](../../../../../artifacts/tutor-stitch-2026-10-15/reference-access.json) records successful HTTP 200 downloads of HTML and screenshots for all ten references. The contract identifies the older combined dashboard/profile screen as superseded by the dedicated screens. These records establish provenance, not visual acceptance.

Token ground truth is the shipped Tutor CSS. In particular, the CSS surface token shares the lavender canvas; white cards use surface-container-lowest. The contract's shorthand white surface is not a reason to rename the actual CSS token. Root DESIGN.md carries pre-existing blue/Nunito guidance and remains untouched. PRODUCT.md is absent; no replacement product policy is inferred here. Existing eyebrow/kicker treatments are not canonized as reusable visual rules.

## Colors

Lavender neutrals carry most of the interface; indigo marks actions and selected states.

### Primary

- **Royal Indigo** (primary): primary actions, selected navigation and strong accents.
- **Indigo Container** (primary-container): brand roundel and supporting accent surfaces; primary-hover deepens an interactive action.
- **Pale Indigo** (primary-fixed): low-emphasis status backgrounds with on-primary-fixed-variant text.
- **White on Indigo** (on-primary): text on the primary action surface.

### Secondary

- **Sunny Amber** (secondary-container): highlighted supporting information.
- **Soft Amber** (secondary-fixed): secondary badges paired with on-secondary-fixed ink.

### Tertiary

- **Mint Emerald** (tertiary): positive amounts and success emphasis.
- **Bright Mint** (tertiary-fixed): success badges paired with on-tertiary-fixed ink.

### Neutral

- **Lavender Canvas** (background): the page backdrop.
- **White Panel** (surface-container-lowest): cards, widgets and input focus.
- **Lavender Layers** (surface-container-low through surface-container-highest): nested content, fields, hover and selected surfaces.
- **Deep Ink** (on-surface) and **Muted Ink** (on-surface-variant): primary and supporting text.
- **Soft Error** (error-container) with **Error Ink** (on-error-container): explicit failure feedback.

**The Scoped World Rule.** Apply this palette and type stack within the Tutor workspace; keep other role shells independent.

## Typography

**Display Font:** Plus Jakarta Sans, with the fallback stack in the frontmatter.
**Body Font:** The same scoped stack, including buttons, inputs, selects and textareas.

The bundled normal font faces provide weights 400, 600, 700 and 800 with font-display swap. Heavy, slightly tightened headings contrast with compact, quieter metadata. There is no single uniform body size across every Tutor surface; the body role records the shared family only.

### Hierarchy

- **Display:** The page heading uses the responsive clamp, heavy weight and tight tracking in the frontmatter.
- **Title:** Standard card headings use the title role; wallet headings also use a compact 18px role.
- **Body:** Context-specific copy varies from compact 12-14px information to 0.95rem page descriptions. Preserve the surrounding component's scale.
- **Label:** Button labels use the label role; final desktop navigation uses 12px at weight 600. These are distinct roles, not a universal minimum text size.

**The Shared Voice Rule.** Use the shipped Plus Jakarta Sans stack for Tutor headings, body copy and controls.

## Layout

The shared centered container has a maximum width of 1280px and desktop padding of 1.5rem on either side, with 4rem below. At 640px and below, it uses 0.75rem side padding and 3rem below. The sticky header is 72px tall, reducing to 60px at that breakpoint.

Operational panels use recurring 1rem to 1.5rem gaps. The dashboard splits into 8:4 columns at 1024px; its KPI row grows from one to two columns at 640px and four at 1024px. Search cards grow from one to two to three columns at the same thresholds. Profile panels use a 7:5 desktop split, with a 2:1 preview variation.

At 1100px and below, the header navigation gives way to a menu and drawer. The drawer is 280px wide with an 85vw cap. Messages use three desktop panes, then two at 1100px, and a thread/conversation switch at 768px. Wallet panels stack below 768px. Preserve those page-specific breakpoints rather than forcing every screen into one grid. The direction contract names review widths of 1440, 1024, 390 and 320px; those are review targets, not CSS breakpoints.

## Elevation & Depth

Depth combines lavender tonal layers, faint tinted borders and soft indigo shadows. Standard cards use the medium shadow; larger search surfaces use the large shadow. Interactive cards may rise by a few pixels, while buttons rise by one pixel. The header adds translucent white and a 16px backdrop blur. Exact shadows, focus styles and motion values are recorded in the sidecar.

**The Soft Layer Rule.** Separate panels through lavender tone, fine borders and diffuse shadows; keep hover lifts small.

Motion is brief and functional: shared controls use 180ms ease, KPI cards 200ms, search cards 220ms and progress fills 600ms. The scoped reduced-motion query removes animations and transitions. Keep that override when extending a component.

## Shapes

Pill controls, circular avatars and rounded containers define the form language. The radius scale in the frontmatter covers small details, nested fields, standard panels and large search surfaces. Page-specific panels also use 20px, 24px and 28px corners; these observed variants do not replace the shared scale. Shared cards and widgets reduce to 20px corners at 640px and below. Borders are fine and tinted, used alongside tonal separation.

## Components

### Buttons

Confident pill actions with concise labels. Primary uses indigo and white; secondary uses a lavender layer with indigo text; the white variant has a subtle outline. Shared padding and shapes are in the frontmatter. Hover deepens the primary fill and lifts enabled buttons slightly; disabled buttons reduce opacity and suppress the lift. Interactive Tutor elements retain a 3px indigo focus outline with a 3px offset.

### Chips

Status badges are compact pills with paired foreground/background colors. Indigo denotes primary information, amber secondary information, mint success and soft red failure. Filter chips in wallet and class tabs use a filled indigo selected state and explicit aria state. A static status badge does not imply an action.

### Cards / Containers

White panels use a standard large rounded shape, 1.5rem padding, medium diffuse shadow and faint lavender border. Narrow screens tighten padding and corners. Nested class, schedule and profile information uses lavender surfaces with smaller corners. Keep title, supporting text and action grouping from the existing component.

### Inputs / Fields

Lavender fields use medium corners and a fine high-surface border. Focus changes the field to white, strengthens its indigo border and adds a soft three-pixel ring; keyboard focus also retains the scoped outline. Font inheritance keeps controls in the same type system.

### Navigation

Desktop links are compact text pills with muted default text, lavender hover and lavender/indigo active state. Header icons are hidden in the final desktop navigation. The narrow-screen menu exposes the separate drawer. Profile identity and account actions remain distinct from route links; unavailable role switching stays disabled.

### Operational Panels

Dashboard KPI cards emphasize a value above supporting context, with optional progress. Profile previews pair identity with stacked facts; messages separate threads, conversation and optional context. Wallet figures and transaction status remain inside the local demo's explicit capability labels. These are compositions of the shared components, not evidence of external services.

## Do's and Don'ts

### Do:

- **Do** reuse the scoped Tutor tokens and shipped components before adding another variant.
- **Do** retain keyboard focus, disabled-state feedback and reduced-motion behavior.
- **Do** adapt dense desktop columns to the existing narrow-screen stacks and message navigation.
- **Do** preserve clear local-demo labels on wallet, profile and messaging capabilities.

### Don't:

- **Don't** apply this scoped system to Learner, Admin or Auth without a separate approved change.
- **Don't** infer live billing, KYC, bank, grading, coordinates or realtime behavior from a styled demo.
- **Don't** treat a reference download or this design record as proof of pixel-perfect parity or production readiness.
