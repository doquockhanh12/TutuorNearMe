# S2 · Pha 1 · Theo dõi yêu cầu trực tiếp

Chromium desktop 1440×900 dùng bản Web `23bc7cf` ở chế độ API và phản hồi nguồn tổng hợp theo phạm vi phiên. Cả bốn ca đỏ đúng kỳ vọng. [Bản dựng](../s2-offer-flow-20261209/build.json) · [Baseline đỏ](baseline.txt)

- Tab kết thúc chỉ gửi điều kiện hoàn tất buổi. Yêu cầu bị từ chối, hủy, hết hạn và vướng trùng lịch bị lọc ra.
- Thẻ hết hạn và trùng lịch dùng cùng nhãn trạng thái không xác định.
- Thẻ có dữ liệu môn, Gia sư và lịch nhưng bỏ tên riêng của Offering trong phản hồi.
- Lượt native nháp trước đó ngắt do lỗi HTTP loopback khi đọc chi tiết. Bằng chứng baseline hiện dùng fixture desktop có response xác định. Lượt nghiệm thu cần chạy lại các chuyển trạng thái với API và DB cô lập.
