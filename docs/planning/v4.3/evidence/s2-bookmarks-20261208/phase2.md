# S2 · Hồi quy bookmark và danh mục Public

Nguồn Website, API và migration của `653ff98` khớp bản dựng đã đối chiếu tại `8212ac1`. Hành vi hiện hành đạt spec đã khóa nên pha này ghi kết quả hồi quy và giữ nguyên source. [Bản dựng](../s2-selection-20261208/build.json)

| Run ID | Kết quả |
|---|---|
| `s2-bookmarks-catalog-api-653ff98-20261208` | 39/39 kiểm tra service và HTTP cho danh mục công khai, Offering và API bookmark tương thích. [Log](api-regression.txt) |
| `s2-bookmarks-catalog-web-653ff98-20261208` | 14/14 kiểm tra desktop gồm race tìm kiếm, bookmark trên dashboard, dữ liệu media, hồi quy S0 khi lỗi nguồn và `LGC-06`. [Log](web-regression.txt) |

Khóa SDD 49 file và SHA-256 của V4.3, V4.2 đều xác minh thành công sau commit khóa đề.
