# S1 V4.3 · Nghiệm thu điều khoản và chuyển phiên bản

Bản dựng `17f12c7-web-9841dec2162f9d43-api-2218cb9b7c0f00ba-db-1c6034ea312b0673`. API trên PostgreSQL cô lập 16/16, kiểm snapshot migration 1/1, Website desktop và LGC 8/8, E01 4/4.

- `TF-POLICY-01` và `TF-POLICY-02` đọc đúng bản hiệu lực, từ chối DTO lỗi và hash/version cũ. API lưu receipt riêng cho account, role và tác nhân đã chọn. Cùng mã thao tác với nội dung xung đột trả 409. Hai văn bản hiệu lực đều có receipt mới cho phép kích hoạt và đăng nhập lại vào nghiệp vụ.
- `TF-POLICY-03` thao tác gửi lại cùng chấp thuận giữ một receipt. Sau khi công bố V2, giao dịch mới bị chặn tới khi chấp thuận V2 rồi lưu đúng phiên bản và hash của V2.
- `TF-POLICY-04` giữ `LGC-06`, subpage dẫn về `/policies`. Desktop che thông tin nội bộ khi nguồn lỗi và giữ khóa kích hoạt.
- `AUTH-14` kiểm trên SQL migration theo cặp V1/V2. Bản ghi lớp đã accepted giữ snapshot V1, luật bảo lưu vẫn cho phép tiếp tục. Giao dịch renewal mới phải có V2, ảnh chụp mới ghi đúng receipt và hash.

[API](http.txt) · [Snapshot](after.txt) · [Desktop](web.txt) · [E01](../s1-session-scope-20261208/e01-acceptance.txt)
