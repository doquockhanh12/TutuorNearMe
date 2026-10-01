# Architecture — frontend prototype hiện hành

> Phần mô tả backend/database trong bản scaffold cũ chỉ còn ở `docs/archive/LEGACY_SCAFFOLD.md`. Giai đoạn hiện tại không có API, database hoặc authorization server-side.

## Mục tiêu

Tách giao diện public và ba role trong một React/Vite app. Dữ liệu minh họa ở `src/data`; local state và localStorage chỉ phục vụ prototype.

```text
apps/web
  src/App.jsx — React Router
  src/components — primitive dùng chung
  src/data — mock data
  src/styles — token, reset, global, shared flow styles
  src/hooks — local demo state helper
  features/public — 3 landing và public UI
  features/learner
  features/tutor
  features/admin
```

## Frontend

- Router ở `src/App.jsx`; entry point ở `src/main.jsx`.
- Shared UI primitives ở `src/components`.
- Semantic tokens ở `src/styles/tokens.css`.
- Business UI theo role ở `src/features/*`.
- Không có API client hoặc auth guard backend.

## Visual boundary

`reference/final/*` là nguồn appearance; Figma analysis là nguồn structural evidence. Workspace Tutor và Admin không dùng cùng shell với public landing. Các route và trạng thái hiện tại là demo UI, chưa phải quy tắc nghiệp vụ cuối cùng.
