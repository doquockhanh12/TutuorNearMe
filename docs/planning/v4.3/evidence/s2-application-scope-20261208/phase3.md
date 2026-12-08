# S2 · Nghiệm thu ứng tuyển desktop

Run `s2-app-scope-e1bcd90-20261208` đạt 16/16 trên Chromium 1440×900, API và Website `e1bcd90`, GoTrue và PostgreSQL loopback. Ví và các khoản giữ học phí trong fixture dùng simulator. Lượt trước gián đoạn khi môi trường mất phiên. [Bản dựng](../s2-integrated-desktop-20261208/build.json) · [Log desktop](desktop.txt) · [E03/E04](../s2-integrated-desktop-20261208/e03-e04.txt)

- `API-222` kiểm quyền, CSRF, DTO, nộp đồng thời và gửi lặp cùng biên nhận. Ngữ cảnh khác phiên trả 409 theo đính chính, lớp không có trả 404, Offering ngoài quyền bị trả 409 do không đủ điều kiện ứng tuyển. Gia sư B vẫn nộp hợp lệ bằng Offering của mình. Đơn của A và sổ cái giữ nguyên. CTA cập nhật đúng sau nộp và rút. [Đính chính](../../auth-context-errata.md)
- `FLOW-APP` có 6/6 API. `TF-APP-01/03` kiểm xác nhận có đồng thuận, hai chọn đồng thời, chỉ một giữ học phí và chỉ tạo Lesson khi BIND. `TF-APP-02` kiểm thiếu đồng thuận, thiếu số dư, sai vai trò và Gia sư bị hạn chế sau khi nộp. Lần chọn Gia sư bị hạn chế trả 409, màn hình hiện tiếng Việt và không tạo lựa chọn, request, ledger hoặc Lesson. `TF-APP-04` đối chiếu số lượng và trạng thái đơn qua các màn hai vai trò.
