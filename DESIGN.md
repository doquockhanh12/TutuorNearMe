# DESIGN FOUNDATION – TutorNearMe

## Vai trò của Figma hiện tại

Figma hiện tại là **structural reference**:

- Có thể giữ layout, information hierarchy, cách chia section, mật độ thông tin và pattern điều hướng nếu hợp lý.
- **Không** xem màu sắc hiện tại là bảng màu cuối cùng.
- Không bê nguyên absolute positioning từ Figma sang code.
- Không bắt buộc giữ icon placeholder hoặc chi tiết trang trí chưa hoàn thiện.

## Một design system – ba trải nghiệm

Ba khu vực phải dùng chung:

- Typography system.
- Spacing scale.
- Border radius scale.
- Icon family.
- Button / input / modal / badge / table primitives.
- Semantic states: success, warning, danger, info, disabled.
- Motion principles.
- Accessibility rules.

Nhưng được khác nhau về ưu tiên:

### Người học / Phụ huynh
Thân thiện, dễ khám phá, tập trung search/filter, hồ sơ gia sư, lịch và CTA gửi yêu cầu.

### Gia sư
Chuyên nghiệp, có tổ chức, tập trung hồ sơ, lịch rảnh, yêu cầu học và trạng thái buổi học.

### Admin
Information-dense, ít trang trí, ưu tiên table/filter/status/action, thao tác nhanh và dễ scan.

## Màu sắc

**Chưa khóa palette.** Khi bắt đầu thiết kế UI, hãy thử 2–3 direction màu có cùng brand personality rồi chọn một direction chung cho cả hệ thống.

Không mặc định dùng:

- gradient tím/xanh kiểu AI SaaS,
- glassmorphism,
- quá nhiều shadow,
- card bo tròn quá mức,
- accent màu ngẫu nhiên giữa các màn.

## Responsive

- Desktop >= 1280px.
- Tablet 768–1279px.
- Mobile < 768px.

Sidebar phải chuyển sang drawer/collapsed navigation khi không đủ chiều rộng. Table được phép horizontal scroll hoặc chuyển sang compact cards nếu hợp lý.

## Quy tắc khi AI tạo màn hình chưa có trong Figma

1. Đọc screen inventory và flow trước.
2. Tái sử dụng design primitives đã có.
3. Không tạo một visual language mới cho mỗi role.
4. Cho phép cải thiện spacing, icon, hover/focus, responsive và accessibility.
5. Sau khi code phải có visual QA so với design direction đã chọn.
