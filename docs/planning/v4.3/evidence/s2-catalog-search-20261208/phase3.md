# S2 · Nghiệm thu Public và lỗi điều hướng trên desktop

Run `s2-public-acceptance-bb80502-20261208` đạt 18/18 trên Website API và Nest với fixture tổng hợp. Chromium dùng 1440×900. [Bản dựng](../s2-selection-20261208/build.json) · [Log](acceptance.txt)

| Ca | Đối chiếu |
|---|---|
| `TF-PUBLIC-01` | Khách lọc danh mục thật trên `/learner` và `/tutor`, đi qua Auth với intent còn hiệu lực, đọc phần giới thiệu Quỹ và chính sách. |
| `TF-PUBLIC-02` | URL không tồn tại có trang lỗi sạch. Khách và phiên hết hạn nhận `401` ở API quản trị. Payload danh mục giữ các trường đã công bố. |
| `TF-PUBLIC-03` | Mỗi trang Public tải trực tiếp và F5 đúng URL. Test bổ sung đổi liên tiếp bảy lượt điều hướng khi document vừa commit, trang cuối hiển thị và không lỗi console. [Log](fast-navigation.txt) |
| `TF-PUBLIC-04` | Ca xuyên tầng dùng danh mục đang hoạt động từ PostgreSQL, xác nhận môn đã lưu trữ biến mất khỏi Search của Learner, trường đã lưu trữ không còn trong kết quả theo alias của hai trang giới thiệu. Fixture kiểm API lỗi và `LGC-06` trên cùng build. |
| `PUB-04` | Phân biệt trang `403`, `404`, `500` và bảo trì, có lối tới Trợ giúp. Hồ sơ bị API từ chối `403` không gửi request media. Khi ví trả `503`, nút Thử lại khôi phục dữ liệu API và giữ phiên Learner. [Hồi quy Website](../s2-bookmarks-20261208/web-regression.txt) |

Hợp đồng HTTP của danh mục và `LGC-06` được kiểm trên cùng artifact. [Hồi quy API](../s2-bookmarks-20261208/api-regression.txt) · [Đính chính Public](../../public-catalog-errata.md)
