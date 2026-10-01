# TutorNearMe — active design foundation

TutorNearMe hiện là **frontend-only interactive prototype**. Nguồn visual cao nhất là ba bản finalized, giữ nguyên file gốc:

- [`reference/final/homepage/`](reference/final/homepage/) — trang chủ `/`;
- [`reference/final/learner/`](reference/final/learner/) — landing Người học / Phụ huynh `/learner`;
- [`reference/final/tutor/`](reference/final/tutor/) — landing tuyển gia sư `/tutor`, **không phải** tutor dashboard.

Đọc [`DESIGN_SOURCE_OF_TRUTH.md`](DESIGN_SOURCE_OF_TRUTH.md) cho quy tắc visual đầy đủ. Hệ Editorial Utility màu xanh rêu trước đây **DEPRECATED**; bản đặc tả cũ được giữ tại [`docs/design/VISUAL_DIRECTION.md`](docs/design/VISUAL_DIRECTION.md) để tra cứu lịch sử, không dùng làm hướng triển khai mới.

## Nền tảng hiện hành

- Một thương hiệu giáo dục sống động, gần gũi, giàu hình ảnh: xanh đậm/xanh sáng, đỏ/coral, vàng, cyan, violet, kem. Giữ khác biệt màu nhẹ giữa ba reference khi cần đạt visual parity.
- **Nunito** cho heading và **Nunito Sans** cho UI/body là font hiện hành; kiểm tra đầy đủ glyph tiếng Việt. **Lucide** là icon family dùng trong React.
- CSS tokens semantic nằm ở `apps/web/src/styles/tokens.css`. Green chỉ dành cho status success/verified/available, không là màu brand.
- Public Homepage, Learner landing, Tutor acquisition có cấu trúc và nhịp màu riêng. Learner search dùng discovery UI; Tutor Dashboard là workspace; Admin dùng UI vận hành ít decoration và mật độ cao hơn.
- Figma được lưu ở [`docs/design/FIGMA_ANALYSIS.md`](docs/design/FIGMA_ANALYSIS.md) làm nguồn evidence về bố cục, hierarchy và flow. Finalized references quyết định appearance hiện tại.
- Dữ liệu chỉ là mock/local frontend state; trạng thái chỉ phục vụ tương tác demo. Không suy ra business rules backend từ prototype.

## Responsive và accessibility

Desktop từ 1280px, tablet 768–1279px, mobile dưới 768px. Reflow section, filter, table, calendar và sidebar theo từng loại màn. Focus visible, target đủ lớn, trạng thái có text/icon ngoài màu, body/table dễ đọc. Không copy vị trí tuyệt đối của Figma thành layout cứng.
