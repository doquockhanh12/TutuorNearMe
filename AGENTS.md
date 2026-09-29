# AGENTS.md – Quy tắc cho Codex / coding agent

## Trước khi code

Luôn đọc theo thứ tự:

1. `PROJECT_BRIEF.md`
2. `DESIGN.md`
3. `docs/planning/MVP_SCOPE.md`
4. `docs/screens/SCREEN_INVENTORY.md`
5. Flow tương ứng trong `docs/flows/`
6. `DESIGN.md` của role đang làm trong `apps/web/src/features/<role>/`

## Quy tắc kiến trúc

- Không implement cả 3 role trong một giant component.
- Tách role theo `learner`, `tutor`, `admin` nhưng chia sẻ primitives chung.
- Không duplicate Button/Input/Modal/Table/Badge giữa role folders.
- UI component không hard-code dữ liệu demo nếu có thể truyền bằng props.
- API/module backend đi theo domain thay vì file controller/service khổng lồ.

## Quy tắc Figma

- Figma là nguồn tham chiếu về bố cục và hierarchy.
- Không chuyển x/y tuyệt đối thành CSS absolute một cách máy móc.
- Dùng Flexbox/Grid/containers/responsive layout.
- Bảng màu Figma hiện tại không phải final.

## Quy tắc làm từng luồng

Chỉ chỉnh role được yêu cầu trừ khi cần thay đổi shared design system. Nếu shared component thay đổi, kiểm tra ảnh hưởng tới cả 3 role.

## Verification

Trước khi kết thúc một batch UI:

- chạy app,
- kiểm tra responsive,
- chụp/đối chiếu giao diện,
- sửa overflow, spacing, typography, icon, state và accessibility cơ bản,
- không tuyên bố xong khi chưa visual review.
