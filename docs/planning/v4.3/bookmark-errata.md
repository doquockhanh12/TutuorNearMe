# V4.3 · nghiệm thu bookmark Offering và API tương thích

Ngày 08/12/2026, chủ sản phẩm chốt giữ `GET /api/users/me/saved-tutors`, `PUT /api/users/me/saved-tutors/:tutorId` và `DELETE /api/users/me/saved-tutors/:tutorId` cho client cũ. Website dùng `GET /api/users/me/saved-offerings` và `PUT` hoặc `DELETE /api/users/me/saved-offerings/:offeringId` cho danh sách lưu, lưu và bỏ lưu. [Đặc tả API mục 1.1](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

| Mục checklist | Tiêu chí Website thay thế |
|---|---|
| `API-011` · `T-API-011-WEB-SYNC` | Trace bỏ lưu Offering ghi một `DELETE` theo `offeringId`. Không có `DELETE` tới API lưu gia sư cũ. |
| `API-145` · `T-API-145-WEB-LIVE` | Tìm kiếm, hồ sơ gia sư và dashboard đọc bookmark được lưu thực tế. Không có `GET` tới API lưu gia sư cũ. |
| `API-301` · `T-API-301-WEB-SYNC` | Trace lưu Offering ghi một `PUT` theo `offeringId`. Không có `PUT` tới API lưu gia sư cũ. |

Các ca API của ba route giữ yêu cầu về phản hồi, phân trang, vai trò, CSRF khi ghi, quyền sở hữu, payload hợp lệ và replay. Các ID V4.3 giữ nguyên để tracker liên kết bằng chứng với workbook và manifest đã khóa SHA-256. Bằng chứng Website và backend phải dùng cùng bản dựng. [Manifest](integration-manifest.json) · [Checklist](checklist-v4.3.json)
