# TutorNearMe Coral Bloom — 130 icon 3D nhiều màu

**Phạm vi:** Learner/Tutor; không thay đổi Admin, SuperAdmin hoặc API nghiệp vụ.

## Danh mục và nguồn gốc

- 130 ảnh PNG RGBA 512×512: 60 ảnh gốc, 50 ảnh đã bổ sung trước đó, 20 ảnh vừa duyệt.
- Đường dẫn ảnh: `apps/web/public/assets/icons/coral-bloom/static/`.
- Số lượng theo nhóm: `subjects/` 17; `learner/` 13; `tutor/` 20; `learning/` 35; `finance/` 12; `safety/` 12; `shared/` 10; `auth/` 5; `achievements/` 6.
- Registry: `apps/web/src/design-system/iconRegistry.js`; đường dẫn + SHA-256: `apps/web/public/assets/icons/coral-bloom/icon-locations.json`.
- Bộ 20 ảnh nguồn trước khi chuyển đổi và PREVIEW: `artifacts/design-reviews/TutorNearMe_20_Additional_Multicolor_3D_Icons_originals/`.
- 20 ảnh nguồn có kích thước 412–708 px không đồng nhất. Đã tạo ảnh 512×512 bằng cách resize theo tỷ lệ và căn giữa trên nền trong suốt. Không sửa 110 ảnh đã có.

## Sử dụng

```jsx
import TNMIcon from '../design-system/TNMIcon.jsx';
<TNMIcon name="subject_history" contextRole="learner" size={80} decorative={false} />
<TNMIcon name="rank_elite" contextRole="tutor" size={90} />
```

Registry chỉ là danh mục hình ảnh, **không phải phân quyền hay xác nhận trạng thái backend**. Icon xác minh, tiền, SOS, danh hiệu và đánh giá chỉ hiển thị theo trạng thái thực tế. Bộ ảnh là raster mô phỏng 3D, chưa có animation từng phần. Các trang hiện tại dùng Lucide độc lập; chưa tự động tích hợp TNMIcon vào các màn hình.

Báo cáo kiểm kê và phương pháp tính độ phủ: `artifacts/design-reviews/IconCoverageAudit_130.md`.

Kiểm thử: `npm --prefix apps/web run build` và `npm --prefix apps/web test`.
