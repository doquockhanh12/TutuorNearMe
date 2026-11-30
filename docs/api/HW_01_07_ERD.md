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
