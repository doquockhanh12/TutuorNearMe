# S2 · Khóa đề hợp đồng hồ sơ Learner

Run `s2-learner-profile-before-b4d8e7c-20261208` dùng Chromium desktop 1440×900, GoTrue và PostgreSQL cô lập. HERE fixture trả tọa độ biết trước cho hai địa chỉ tổng hợp và không trả bản ghi cho địa chỉ chưa xác định. [Bản dựng](../s2-class-list-20261208/build.json) · [Quyết định địa chỉ](../../learner-address-errata.md)

4 PASS và 1 FAIL. Bộ đọc hồ sơ kiểm vai trò, phân tách hai Learner và phản hồi lỗi 500 trên Website. Lưu nguyên vẹn tọa độ hợp lệ và replay đồng thời dùng một bản ghi. Ca `TF-LEARNER-02` đỏ đúng lỗi địa chỉ chưa xác định được vẫn trả 200 cùng `geocodingStatus=unresolved`. [Log baseline](baseline.txt)
