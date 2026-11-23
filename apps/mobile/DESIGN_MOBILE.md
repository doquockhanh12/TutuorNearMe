# TutorNearMe Mobile — Design Authority & Unslop Contract

## 1. Unslop 5-Line Direction ("Paper, Graphite & Botanical Ink")

- **Product:** Ứng dụng di động TutorNearMe kết nối người học/phụ huynh và gia sư qua khóa học 4 tuần với lịch dạy, bài tập, ký quỹ minh bạch và định danh eKYC ngay trên điện thoại.
- **Character:** `calm, exact, tactile`
- **World:** Sổ tay học thuật & mực giấy hiện đại ("Paper, Graphite & Botanical Ink") — bề mặt giấy ấm dịu tĩnh lặng (`#F6F5F0` Light / `#111312` Dark) để đọc lịch học, bài tập, sổ cái và số tiền lâu không mỏi mắt; điểm nhấn duy nhất bằng **Mực Xanh Ngọc Sâu (Botanical Teal `#0F6E56` Light / `#34B391` Dark)** sinh từ Astryx OKLCH.
- **Moments:**
  1. Khối Thời khóa biểu 7 ngày (`WeeklyTimelineNative`, 05:00 lead-in + 06:00–24:00) & Biểu đồ cột tài chính/thu nhập ròng 90% có lưới trục Y căn khít và `tabular-nums`.
  2. Thẻ Vật thể Thực (Thẻ định danh eKYC CCCD + Chip NFC 5 bước & Thẻ Ví / Tài khoản nhận thu nhập).
- **Signature:** **Đường chỉ lề sổ tay 3dp (`Notebook Margin Rule`)** chạy dọc mép trái của buổi học đang mở, bước eKYC đang thực hiện và khung lịch đang chọn.

## 2. Astryx OKLCH Semantic Tokens (Light & Dark Mode)

| Role | Light Mode (Warm Paper) | Dark Mode (Night Ink) | Usage |
|---|---|---|---|
| `bg.canvas` | `#F6F5F0` | `#111312` | Toàn trang |
| `bg.surface` | `#FFFFFF` | `#191C1A` | Thẻ, thanh điều hướng, bottom sheet |
| `bg.raised` | `#ECEAE3` | `#232725` | Input, tab nền, chip chưa chọn |
| `border.hairline` | `rgba(22, 27, 24, 0.09)` | `rgba(238, 242, 239, 0.10)` | Viền mỏng 1dp |
| `text.primary` | `#161B18` | `#EEF2EF` | Tiêu đề, số liệu chính |
| `text.secondary` | `#4E5852` | `#A7B0AA` | Mô tả phụ, nhãn trường nhập |
| `text.muted` | `#6B756F` | `#808A84` | Meta, ngày giờ, chú thích (`>= 4.5:1`) |
| `accent.primary` | `#0F6E56` | `#34B391` | CTA chính, tab đang chọn, cột hiện tại |
| `accent.ink` | `#075844` | `#54BF9F` | Chữ/link nhấn trên nền sáng/tối |
| `accent.subtle` | `#E6F4EF` | `#15332B` | Vùng chọn nhẹ, badge đang hoạt động |
| `status.positive` | `#16794B` (bg `#E8F7EE`) | `#4CC38A` (bg `#142E22`) | Hoàn tất, đã giải ngân, đạt |
| `status.warning` | `#9A6108` (bg `#FDF4E3`) | `#E8B349` (bg `#302614`) | Chờ phản hồi, kiểm duyệt |
| `status.danger` | `#C2352B` (bg `#FDECEB`) | `#F06A60` (bg `#351918`) | SOS, hủy buổi phạt, lỗi |
| `status.escrow` | `#3B5998` (bg `#EDF2FA`) | `#7FA3E8` (bg `#1B263B`) | Khoản tiền ký quỹ Escrow |

## 3. Seven Cross-Platform Lock-In Rules (Android ↔ iOS)

1. **Safe Area Insets:** Chỉ dùng `<SafeAreaView>` / `useSafeAreaInsets()`, không hardcode padding status bar/home bar.
2. **Shadows:** Luôn gọi `platformShadow(level)` (`Platform.select` cho `shadow*` iOS vs `elevation` Android) kèm `borderWidth: 1` hairline.
3. **Keyboard / IME:** Bọc mọi màn có form trong `<KeyboardAwareContainer>` (`Platform.OS === 'ios' ? 'padding' : 'height'` + `keyboardShouldPersistTaps="handled"`).
4. **Fluid Sizing & Font Scale 1.3×:** 100% Flexbox (`flex: 1`, `minWidth: 0`), `minHeight: 48` trên nút/hàng bấm, cấm `width` cố định vượt `320dp`, luôn bật `tabular-nums` cho số tiền/giờ.
5. **Pressable Feedback & Back Gestures:** Chỉ dùng `<Pressable>` (`android_ripple` + `pressed` opacity), `hitSlop={10}` trên icon nhỏ, giữ nguyên Predictive Back Android / Edge-swipe iOS.
6. **Runtime & Native Guard:** Tương thích 100% với cả Dev Client (`com.tutornearme.verify`) lẫn Expo Go; lazy-load `supabaseClient` / Regula SDK khi mở `NativeEkycScreen`.
7. **Zero-Slop Typography & Iconography:** Chỉ dùng weights `400 / 500 / 600`, sentence case 100%, không dấu `!`, không emoji, tối đa 1 icon/thẻ KPI theo đúng `ICON_ROLE_MATRIX.md`.

## 4. Per-Screen 100-Point Audit Rubric

- **Unslop Craft (9 Passes):** 25 pts
- **Native Ergonomics (Impeccable + UI-UX Pro Max):** 20 pts
- **Functional Parity & Protected UX:** 20 pts
- **SSOT Data & Arithmetic Integrity (Gates 8–10):** 20 pts
- **Flow Closure, Icon-Role & Geometry (Gates 1–7):** 15 pts
- **Verdict:** `APPROVE >= 85 & 0 Blocker` | `CONDITIONAL FIX 75–84 & 0 Blocker` | `REJECT < 75 or >= 1 Blocker`
