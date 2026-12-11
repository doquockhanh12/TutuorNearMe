# Baseline nghiệm thu TutorNearMe Website V4.3

V4.3 là bộ nghiệm thu hiện hành cho S0–S6. V4.2 vẫn đối chiếu được bằng tracker, tài liệu và khóa SHA-256 đã công bố. [V4.2](../v4/acceptance/README.md)

- [Kế hoạch](TutorNearMe_Web_V4.3.md) và [bản Word](TutorNearMe_Web_V4.3.docx)
- [Workbook ca kiểm](TutorNearMe_Web_V4.3.xlsx) và [manifest](integration-manifest.json)
- [Checklist hiện hành](checklist-v4.3.json) và [khóa SHA-256](v4.3-baseline.lock.json)
- [Đính chính mã lỗi theo ngữ cảnh phiên S1](auth-context-errata.md)
- [Đính chính quyền đọc danh mục Website S2](public-catalog-errata.md)
- [Đính chính bookmark Offering và API tương thích S2](bookmark-errata.md)
- [Đính chính kiểm mã hóa đầu ra S2](output-encoding-errata.md)
- [Đính chính địa chỉ học mặc định của Learner S2](learner-address-errata.md)
- [Bán kính di chuyển trong hồ sơ Gia sư S2](tutor-travel-radius-errata.md)
- [API môn tương thích và quyền đọc ảnh đại diện S2](tutor-subject-avatar-errata.md)
- [Đính chính API gửi báo cáo hoàn thành S3](lesson-completion-compat-errata.md)

SHA-256 của biên bản đính chính sau khi chuẩn hóa xuống dòng LF là `15b4780178f593e21095dfcbd46574c191c17c77d670d997d5ddf30b24fb0715`.

SHA-256 của biên bản quyền đọc danh mục Website sau khi chuẩn hóa xuống dòng LF là `fc0bcda8f4577b47ef7190a7a730dc9f7627aa02510353e8391a6ac46098bd4e`.

SHA-256 của biên bản bookmark Offering sau khi chuẩn hóa xuống dòng LF là `6969584ac3d0f8d00c0e18d5303d39028a8fa156821301649e766625d977db12`.

SHA-256 của biên bản kiểm mã hóa đầu ra sau khi chuẩn hóa xuống dòng LF là `10efad860173a995a298e628908a318d4b47d3373507232c838d17c7c481d84a`.

SHA-256 của biên bản địa chỉ học mặc định sau khi chuẩn hóa xuống dòng LF là `aceb2492273b731887fe4cd0d65f12c78a9f4ea33ace3ed12594f9b2932a8c22`.

SHA-256 của biên bản API gửi báo cáo hoàn thành sau khi chuẩn hóa xuống dòng LF là `17c8b12f6dbe4b131cd32b092a09d160783d7cbfe3519af33cf00077cd1b2055`.

Các mục có tiêu chí hoặc ca bắt buộc thay đổi cần bằng chứng V4.3. Kết quả cũ còn hiệu lực nếu tiêu chí giữ nguyên. Khi đóng lát, tất cả mục của lát phải có bằng chứng đồng nhất trên một bản dựng.

```powershell
node docs/planning/v4.3/verify-v4.3.mjs
node docs/planning/v4.3/track-v4.3.mjs
node docs/planning/v4.3/track-v4.3.mjs --list S1/API-307
node docs/planning/v4.3/track-v4.3.mjs --complete S1/API-307 <proof.json>
```

Mỗi proof dùng `accepted`, `build`, đường dẫn `criteria` và các `reports`. Mỗi báo cáo ghi `runId`, `build`, `status` và tình trạng từng ID trong `tests`. Cả báo cáo và các ca bắt buộc phải PASS. Xem quy trình ghi bằng chứng trong [hướng dẫn nghiệm thu](../v4/acceptance/README.md).
