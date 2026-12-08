# Hồi quy S0 và fixture khiếu nại

- Bản V4.2 có 68 route. Kiểm trực tiếp với source Website hiện hành lệch đúng ba route Auth đã bổ sung trong V4.3. BASE-01 và BASE-03 chuyển sang manifest V4.3, tiếp tục kiểm chính xác route, trace và hợp đồng API. Mốc V4.3 kiểm 71 route và 267 API core. Cổng S0 sau đồng bộ đạt 12/12.
- Test nghiệp vụ vắng mặt đọc SQL qua một helper riêng và còn dừng khi thay nội dung function đã có CRLF. Chuẩn hóa cùng cách như migration runner chính. Bộ PGlite khiếu nại, kỷ luật và vắng mặt đạt 24/24.
