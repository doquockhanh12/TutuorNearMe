# HW-01–HW-07 · ERD bài tập

Phạm vi lớp, Learner và Tutor được kiểm qua phiên Auth V5 và các quan hệ hiện hành. Một đề `kind=homework` chỉ nhận bài sau khi đã `ready`. Mỗi lượt hợp lệ có `submissionId` riêng. Thay file tăng `content_revision`, giữ thứ tự lượt và ID. Xóa ghi tombstone và biên nhận. Yêu cầu tải hợp lệ của Tutor khóa đúng version trước khi Backend đọc bytes từ Storage. [Đặc tả API §4.6](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

```mermaid
erDiagram
    LESSONS ||--o{ LESSON_MATERIALS : lesson_id
    USERS ||--o{ HOMEWORK_SUBMISSIONS : learner_id
    LESSONS ||--o{ HOMEWORK_SUBMISSIONS : lesson_id
    LESSON_MATERIALS o|--o{ HOMEWORK_SUBMISSIONS : assignment_id
    LESSON_MATERIALS ||--o{ HOMEWORK_UPLOAD_INTENTS : assignment_id
    HOMEWORK_SUBMISSIONS o|--o{ HOMEWORK_UPLOAD_INTENTS : predecessor_or_replace_target
    HOMEWORK_SUBMISSIONS ||--|{ HOMEWORK_SUBMISSION_VERSIONS : submission_id
    HOMEWORK_SUBMISSION_VERSIONS ||--o{ HOMEWORK_SUBMISSION_GRADES : submission_id_content_revision
    HOMEWORK_SUBMISSIONS ||--o{ HOMEWORK_DELETE_RECEIPTS : submission_id
    HOMEWORK_UPLOAD_INTENTS o|--o{ HOMEWORK_STORAGE_CLEANUP : intent_id
```

| Quan hệ | Khóa và nội dung |
|---|---|
| `public.homework_submissions` | PK `id`, FK `assignment_id`, `lesson_id`, `learner_id`. Thứ tự duy nhất theo `(assignment_id, lesson_id, learner_id, attempt_number)`. Lưu loại lượt, revision file, version được Tutor khóa, thời điểm khóa và thời điểm thu hồi. |
| `tnm_private.homework_submission_versions` | PK `(submission_id, revision)`. Mỗi bản lưu key, ID/version Storage, size, SHA-256, `submitted_at`, `ready_at` và mốc thu hồi. Key được lập chỉ mục để giữ an toàn cho dữ liệu lịch sử từng dùng chung đường dẫn. |
| `tnm_private.homework_submission_grades` | PK `(submission_id, revision điểm)`, FK `(submission_id, content_revision)` đến file đã khóa. Grade ghi nối tiếp và có operation ID riêng. |
| `tnm_private.homework_upload_intents` | PK `id`, unique `(learner_id, operation_id)`. Lưu loại intent, chu kỳ, predecessor, mục tiêu sửa và revision mong đợi. Biên nhận và trạng thái từ chối giữ nguyên khi replay. |
| `tnm_private.homework_delete_receipts` | PK `(learner_id, operation_id)`, FK tới submission. Giữ revision và thời điểm thu hồi. |
| `tnm_private.homework_storage_cleanup` | PK `id`, unique `(storage_key, storage_object_id)`. Chỉ claim đúng phiên bản không còn tham chiếu hiện hành. ACK sau khi xác minh object đã bị xóa qua Storage API. |

Upload mới dùng key bất biến theo intent. `submittedAt` lấy từ Storage, `readyAt` lấy khi xác minh và finalize. Hạn `submissionDeadlineAt` chỉ áp dụng bài đầu và file thay thế của bài đầu. Các lượt nộp lại chỉ mở sau khi chấm bài còn hiệu lực liền trước. Các quan hệ trên độc lập với nghĩa vụ tài liệu Tutor và quyết toán lớp.

## Security V1 cho fixture học tập

```mermaid
erDiagram
    LESSONS ||--o{ LEARNING_FILE_SECURITY_FIXTURES : lesson_id
    LESSONS ||--o{ LESSON_MATERIAL_UPLOADS : lesson_id
    LEARNING_FILE_SECURITY_FIXTURES {
        uuid lesson_id PK,FK
        uuid account_id PK
    }
    LESSON_MATERIAL_UPLOADS {
        uuid id PK
        timestamptz security_rejected_at
        timestamptz ready_at
    }
    LEARNING_FILE_SECURITY_BLOCKS {
        uuid file_id PK
        text object_version PK
        text storage_key
        text sha256
        bigint size_bytes
        timestamptz blocked_at
    }
```

- `learning_file_security_fixtures` nằm trong `tnm_private`. FK `lesson_id` xóa theo lesson. Cặp khóa `(lesson_id, account_id)` xác định người tham gia fixture được đánh dấu bởi operator. Backend chỉ gọi RPC đọc phạm vi. ACL nghiệp vụ vẫn kiểm tra phiên và phân công.
- `learning_file_security_blocks` nằm trong `tnm_private`. `file_id` là ID tài liệu hoặc bài nộp, nên không có một FK chung tới hai bảng đích. Unique bổ sung `(storage_key, object_version)` giúp chặn cùng đối tượng theo cả key lẫn ID. `object_version` mã hóa cặp ID/version từ Storage. Hash và kích thước gắn với bản bị chặn. Bản ghi tồn tại qua restart và cleanup.
- `lesson_material_uploads.security_rejected_at` chỉ có giá trị khi `ready_at` còn null. Quyết định từ chối dứt điểm ghi nghĩa vụ vào `homework_storage_cleanup` sau khi xác định đúng key và ID/version Storage. Backend có thể claim đúng một job bằng ID tài liệu. Cả claim này và sweep định kỳ đều kiểm tra trạng thái từ chối, phiên bản Storage và tham chiếu READY trước khi worker xóa.
- RLS chặn truy cập trực tiếp hai bảng Security. Quyền Backend theo RPC giới hạn. Cache CLEAN chỉ giữ metadata trong tiến trình Backend theo `fileId`, key/version, SHA-256, size, policy, environment, scanner profile và generation. Dữ liệu tệp vẫn nằm trong Supabase Private Storage.
