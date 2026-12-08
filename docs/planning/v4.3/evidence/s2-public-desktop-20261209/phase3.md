# S2 · Pha 3 · Trang công khai desktop

Website chạy ở chế độ API với fixture khách. Chromium 158, Firefox 155 và WebKit 26.6 dùng cùng bản Web có SHA-256 `7a867e951f38ca0d0f1042b8b03db9485e41ca9d0add603e8161c8e85aef9252`. Bản dựng lấy source `3bb6e3f` với đúng hai thay đổi portal ở `e441543`. [Bản dựng](build.json) · [Phạm vi bản vá](source-delta.json)

| Trình duyệt | PUB-05 · Chiều rộng trong intro | PUB-05 · Tiêu điểm | PUB-05 · Bố cục sau intro | PUB-06 · Giảm chuyển động và lỗi media |
| --- | --- | --- | --- | --- |
| Chromium | [6/6](chromium-width.txt) | [6/6](chromium-focus.txt) | [5/5](chromium-desktop.txt) | [6/6](chromium-desktop.txt) |
| Firefox | [6/6](firefox-width.txt) | [6/6](firefox-focus.txt) | [5/5](firefox-layout.txt) | [6/6](firefox-media.txt) |
| WebKit | [6/6](webkit-width.txt) | [6/6](webkit-focus.txt) | [5/5](webkit-layout.txt) | [6/6](webkit-media.txt) |

Ma trận bố cục gồm 24 tổ hợp trên mỗi trình duyệt, với hai giao diện sáng và tối ở 1024×900 và 1440×900. Trợ giúp và Chính sách có thêm kiểm tra bố cục ở khung CSS 720×450, tương ứng mức phóng đại 200% từ 1440×900. Các ca bàn phím xác nhận focus nhìn thấy và trở về trang sau khi Bỏ qua. WebKit dùng thứ tự Tab gốc của trình duyệt. Các ca lỗi media kiểm cả tự thoát intro và Bỏ qua rồi đi đến đúng đích của liên kết chính. WebKit dùng HTTP loopback để video và ảnh bìa nhận lỗi nguồn theo đúng đường truyền. [Hồi quy portal 8/8](units.txt)
