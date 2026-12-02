# TutorNearMe Security Module V1

## Xác minh bản sửa bốn khoản trừ ngày 02/12/2026

Đã xử lý **4/4 khoản trừ** của lần chấm mã nguồn `5737f19`. Nhánh `codex/security-v1-ci` hiện ở `1aa09cecb9d6a94783cdb356f2058a6ec2d432b8`.

| Khoản trừ tại `5737f19` | Bằng chứng trên commit mới |
|---|---|
| TTL phát hành | `SECURITY_LEARNING_SCAN_CACHE_TTL_SECONDS` nhận số giây nguyên dương. Thiếu hoặc sai cấu hình thì lượt tải hợp lệ đi qua quét mới. Ca hồi quy kiểm tra ba cấu hình. |
| Đọc cache lỗi | Lần đọc ban đầu ném lỗi làm mất hiệu lực bản ghi cục bộ. Admission giữ nguyên các giới hạn và cấp lượt quét mới nếu đủ điều kiện. Ca hồi quy xác minh bytes, số lượt quét và `CACHE_READ_FAILED`. |
| Client ngắt kết nối | Năm route lưu/tải truyền `AbortSignal` tới Scan Gate. Tác vụ đang chờ được rút, tác vụ đang chạy được hủy theo trạng thái xác nhận của scanner. Test dùng client HTTP thật để đóng kết nối sau mốc khóa tải Tutor. |
| Lý do vô hiệu hoá | Sự kiện `CACHE_STALE` ghi nguyên nhân như hết TTL, đổi phiên bản hoặc generation. Audit bổ sung thời gian chờ và tín hiệu kết thúc khi runtime chưa xác minh hoặc Storage đọc lỗi sau `CACHE_HIT`. |

[GitHub Actions](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46765025831) đạt **3/3 job, 157/157 ca đã chạy**. Backend build/lint đạt, T2 **72/72** và T3 **84/84**. `LITE_REAL` đạt **1/1** ca HTTP dùng ClamAV thật. `FULL` đạt smoke tham chiếu. Staging E2E, T5 và TTL dành cho phát hành vẫn cần nghiệm thu riêng.

---

## Chấm lại theo đặc tả ngày 02/12/2026

**76/80 điểm mã nguồn (95%)** trên `codex/security-v1-ci` tại `5737f1985531e59841f9337ec0eede63a1f7d942`. Giữ ba trọng số của lần chấm trước. Đối chiếu trực tiếp [Security Spec §3A, §4, §8A–8B](https://docs.google.com/document/d/1VTlnDO_VdpvKZc_IQ_RnoFznE0gP9GSGYLUK8vxVg4o/edit), [API Spec §4.6, §4.16](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) và [Kiểm soát vòng đời lớp học §F.4](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit) từ Drive. Lỗi `503` giữa hai tệp đã được xử lý. Bốn khoản trừ là các yêu cầu mã nguồn đã bỏ sót ở lần chấm 80/80.

| Hạng mục | Điểm | Căn cứ |
|---|---:|---|
| ClamAV Lite, Scan Cache, Queue, Timeout và Rate Limit | **26/30** | Bốn khoản trừ mỗi khoản một điểm theo mục 3A, liệt kê bên dưới. |
| Quyền, Storage, hash/version và cleanup | **25/25** | Cấp quyền trên từng phiên bản Storage. Từ chối và xếp lịch cleanup trong transaction. Khoá tải, `submittedAt` và replay theo quy tắc nghiệp vụ. |
| Tích hợp upload/download tài liệu lớp học | **25/25** | Đề, tài liệu và bài làm Learner đi qua Scan Gate theo scope đã phê duyệt. Download kiểm tra lại quyền và phiên bản sau I/O trước khi phát bytes. |

1. **TTL phát hành.** Gate khởi tạo Scan Cache với TTL cố định 24 giờ ở mọi môi trường, chưa có cấu hình TTL phát hành và chưa tắt HIT khi thiếu TTL hợp lệ. [`security-scan-gate.service.ts` dòng 88–91](../../apps/api/src/security/security-scan-gate.service.ts#L88)
2. **Khôi phục khi đọc cache lỗi.** Exception từ lần `lookup` đầu trả `503` thay vì yêu cầu lượt quét mới khi scanner sẵn sàng và các kiểm tra quyền/phiên bản vẫn đạt. Nhánh lỗi ghi cache đã có xử lý riêng. [`security-scan-gate.service.ts` dòng 211–219](../../apps/api/src/security/security-scan-gate.service.ts#L211)
3. **Huỷ theo vòng đời HTTP.** Scan Gate có timeout và dọn ticket, nhưng tín hiệu đóng kết nối HTTP chưa được truyền tới pipeline để huỷ lượt quét đang chờ hoặc đang chạy theo quy tắc admission. [`lesson-materials.controller.ts` dòng 115–127](../../apps/api/src/lessons/lesson-materials.controller.ts#L115) · [`security-scan-gate.service.ts` dòng 180–182](../../apps/api/src/security/security-scan-gate.service.ts#L180)
4. **Audit nguyên nhân vô hiệu hoá.** Audit đã có HIT/MISS/STALE, `scanId`, generation và kết quả quét. Sự kiện STALE chưa nêu nguyên nhân cụ thể như hết TTL, đổi phiên bản hoặc đổi generation. [`clean-scan-cache.ts` dòng 90–105](../../apps/api/src/security/cache/clean-scan-cache.ts#L90) · [`security-scan-gate.service.ts` dòng 320–325](../../apps/api/src/security/security-scan-gate.service.ts#L320)

Đã xác minh lại [GitHub Actions trên đúng SHA](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46761236029). Backend **144/144**, trong đó Scan Gate **24/24**. `LITE_REAL` **1/1** HTTP fixture với scanner thật. `FULL` đạt smoke scanner tham chiếu; T4 HTTP FULL bị skip theo workflow. Lượt chấm lại đọc source và đối chiếu log CI hiện có. Staging E2E và T5 chưa có bằng chứng nghiệm thu trên SHA này.

---

## Chốt điểm mã nguồn Backend ngày 02/12/2026

**80/80 điểm (100%)** trong ba hạng mục mã nguồn đã chốt. ClamAV Lite, Scan Cache, Queue, Timeout và Rate Limit đạt **30/30**. Quyền, Storage, hash/version và cleanup đạt **25/25**. Tích hợp upload/download đạt **25/25**.

Khi lượt quét CLEAN hợp lệ gặp lỗi ghi cache, tín hiệu vô hiệu hóa chỉ ảnh hưởng đúng `fileId`. Scan Gate theo dõi các lượt quét đang còn thời hạn và bỏ trạng thái theo dõi khi hết hạn. Hai ca hồi quy kiểm tra việc vô hiệu hóa trong lúc xác minh lần cuối. Tệp khác bị vô hiệu hóa thì lượt tải đang xét tiếp tục. Chính tệp đang tải bị vô hiệu hóa thì lượt tải trả `503`. Xem `apps/api/src/security/security-scan-gate.service.ts` và `apps/api/src/security/security-scan-gate.spec.ts`.

Nhánh `codex/security-v1-ci`, commit `5737f1985531e59841f9337ec0eede63a1f7d942`. [GitHub Actions](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46761236029) hoàn tất lúc **05:36:30 giờ Việt Nam**, **3/3 job**, tổng **2 phút 37 giây runner Linux** theo timestamps.

| Phần | Kết quả |
|---|---|
| [Backend T1–T3](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46761236029/job/143050068980) | Build và lint đạt. T2 **69/69**. T3 **75/75**, trong đó `security-scan-gate.spec.ts` **24/24**. |
| [LITE_REAL](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46761236029/job/143050068813) | Smoke chữ ký và **1/1** ca Nest HTTP quét bằng ClamAV thật trên fixture đạt. |
| [FULL](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46761236029/job/143050068375) | Smoke scanner tham chiếu đạt. |

Staging E2E và T5 vẫn chờ runtime Linux Staging có Backend và scanner. Điểm mã nguồn áp dụng cho ba hạng mục trên.

---

## Báo cáo hồi quy và chấm lại Backend ngày 02/12/2026

**79/80 điểm mã nguồn (98,75%)** trong ba hạng mục đã chốt, tăng từ 74/80. Phạm vi này không tính vận hành Backend/scanner, T5 hoặc kết quả kiểm thử vào điểm mã nguồn. Commit xác minh là `057f921f1ac0e5fa3be7970e398b7c54b5feaa8a` trên `codex/security-v1-ci`.

| Hạng mục | Điểm | Kết quả rà source |
|---|---:|---|
| ClamAV Lite, Scan Cache, Queue, Timeout và Rate Limit | **29/30** | Lượt quét mới đã xác minh có thể cấp tệp khi ghi cache lỗi, sau khi kiểm tra lại quyền, exact version, DB fence và runtime. Ghi audit `CACHE_WRITE_FAILED`. Cache không chấp nhận stale hoặc tự cấp quyền. Còn một điểm vì lượt tải đang dùng receipt ngoài cache có thể trả 503 nếu nhận một tín hiệu vô hiệu hóa cục bộ của tệp khác trong cùng khoảng kiểm tra. |
| Quyền, Storage, hash/version và cleanup | **25/25** | Kết quả từ chối dứt điểm của upload ghi trạng thái pending và job cleanup đúng phiên bản trong cùng transaction. INFECTED được ghi thêm block. Test kiểm tra replay, version đổi, lease, bản đang READY và bản homework hiện hành. |
| Tích hợp upload/download | **25/25** | Luồng tải có quyền có thể đối chiếu định danh ứng viên của revision học tập lịch sử khi đủ bằng chứng sẵn có. Lần cấp tệp phải kiểm tra bytes khớp SHA-256, quét và tái kiểm tra quyền/version. Object muộn, danh tính khác, file sai hash và bản thiếu bằng chứng vẫn bị chặn. Dữ liệu bài nộp lịch sử giữ nguyên. |

### Kết quả thực thi

| Phần | Kết quả trên `057f921` |
|---|---|
| [Backend T1–T3](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46759986854/job/143045733703) | Build và lint đạt. T2 **69/69** gồm các ca Nest HTTP và migration PGlite. T3 **74/74** gồm scanner, cache, queue và orchestration. |
| [LITE_REAL](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46759986854/job/143045734045) | Scanner thật và chữ ký test đạt. Ca Nest HTTP **1/1** kiểm tra PDF/cache HIT, WebAssembly khi lỗi ghi cache, 429 khi hết quota, tải đúng bytes sau khi quota hồi lại. DB và Storage của ca HTTP là fixture. |
| [FULL](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46759986854/job/143045734425) | Scanner tham chiếu thật đạt smoke sạch/EICAR với 3.628.220 chữ ký đã nạp. |
| Supabase Staging PostgreSQL | Bản cuối của `20261202090600` và `20261202090700` qua `--check` trong transaction rollback. Kiểm tra phạm vi mặc định tắt, khả năng chặn giao thức cũ và quyền RPC backend-only. Cả hai migration chưa được áp dụng trong lượt này. |

Tiến trình CI hoàn tất lúc **05:29:36 giờ Việt Nam**, **3/3 job, 144/144 ca**, tổng thời lượng runner theo timestamps **2 phút 33 giây**. Ở [lượt đầu](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46759333432), ca HTTP gặp 429 do phát yêu cầu lần thứ ba trước khi quota hồi lại. Đã sửa assertion và thời điểm thử lại theo rate limit hiện có. Tổng hai lượt của đợt này **4 phút 46 giây**. Các ca Security V1 được chạy trên GitHub Actions. E2E kết nối Storage/DB Staging qua Backend và T5 vẫn cần Linux runtime Staging.

---

## Nhật ký trước đợt hồi quy cuối

Các mục bên dưới lưu kết quả trước đợt hồi quy `057f921`. Nhánh làm việc gốc là `rebuildallsrouce`, bản nền `9b27ef06c2b6cf1bd44f1b5d5af5acb84913c8f0`. Kết quả CI chính thức hiện tại nằm ở đầu báo cáo.

Trạng thái nghiệm thu **PARTIAL**. Bản đính chính `1cbffa0` đã qua CI. E2E và T5 còn chờ runtime Staging chạy Backend cùng clamd. Các phép đo laptop dưới đây là bằng chứng lịch sử. Security Spec hiện hành đặt tiêu chí phát hành theo các gate bắt buộc.

## Ba hạng mục Backend sau `1cbffa0`

- **Scan Cache.** `CACHE_STALE` được audit riêng với `CACHE_MISS`. Cache hết TTL hoặc đổi phiên bản, chính sách, chữ ký hay scanner không phát bytes dựa trên kết quả cũ. Backend quét lại theo cùng admission, timeout và rate limit. Cache giữ dấu STALE tối đa 60 giây trong dung lượng đang cấu hình.
- **Từ chối và cleanup.** Kết quả `UNSCANNABLE` hoặc `LIMIT_EXCEEDED` cuối cùng từ daemon, có bằng chứng đúng object/version/runtime, trả mã lỗi riêng. Upload mới đi qua thao tác discard và queue cleanup hiện có theo đúng Storage version. Bản READY đang dùng được giữ lại và lượt tải bị chặn. Lỗi scanner, timeout, lỗi đọc hoặc quyền thay đổi giữ phản hồi có thể thử lại và không ghi CLEAN.
- **Tích hợp nghiệp vụ.** Migration `20261202090500` bổ sung phê duyệt DB theo workflow `lesson-attachment-v1`. Khi đã phê duyệt, Backend yêu cầu cấu hình môi trường và Storage khớp trước khi ghi tệp. RPC kiểm tra phiên bản giao thức mới, đồng thời giữ quyền và khóa tải Tutor theo nghiệp vụ. Tệp READY đã tồn tại cần đúng hash/version và kết quả quét hiện hành trước khi phát. Fixture vẫn chỉ áp dụng cho các tài khoản đã đánh dấu. Phạm vi định dạng theo chính sách tệp đính kèm hiện có.
- **Xác minh Staging.** Chế độ `--check` chạy đúng migration trong một transaction và rollback. Đã xác minh mặc định tắt, workflow được phê duyệt, ưu tiên fixture, từ chối giao thức cũ và chấp nhận giao thức mới. `--apply` và `--verify` ghi nhận đủ 6 migration tại `gxplhjprdiomwdrmjwge`, với **0 phê duyệt workflow**. Mã và ca hồi quy mới đang ở worktree. Bằng chứng CI của `1cbffa0` chỉ áp dụng cho SHA đó.

Khi có runtime Staging, dùng `--run-approved` với lesson thuộc đúng cặp tài khoản test và chưa được đánh dấu fixture. Chế độ này kiểm tra phê duyệt đã có, không tự ghi phê duyệt. Kích hoạt cần quyết định của operator trên đúng project. Nếu scanner dừng sau kích hoạt, giữ bản ghi phê duyệt để API tiếp tục chặn tải. Tệp lịch sử thiếu định danh bất biến vẫn bị chặn tải đến khi đối soát được identity. E2E và T5 của bản hiện tại chưa chạy vì thiếu runtime.

## Đính chính phạm vi định dạng và CLEAN

- Luồng tài liệu học tập dùng chính sách tệp đính kèm hiện có. Backend xác minh quyền, Storage private, ID và phiên bản object, kích thước và SHA-256 trước Scan Gate. FilePolicy của luồng này quyết định `SCAN_REQUIRED` trên đúng bytes được nghiệp vụ chấp nhận. Các luồng có catalog và decoder riêng tiếp tục dùng chính sách của chính chúng.
- PDF và OOXML trong các phép đo lịch sử là dữ liệu thử. Gate học tập đã bỏ ràng buộc bắt tệp phải khớp bộ nhận dạng fixture. Backend lưu và phát tệp gốc dưới dạng attachment, với `nosniff`, và không chạy hoặc biên dịch nội dung người dùng.
- `CLEAN` nghĩa là lần quét đã hoàn tất và không phát hiện mã độc trong phạm vi bộ chữ ký đã nạp. Kết quả gắn với đúng file/hash/version, scanner profile và generation. Kết quả không hoàn tất, quá giới hạn hoặc lỗi scanner tiếp tục chặn phát tệp; chỉ phát hiện mã độc mới đi theo nhánh cách ly và cleanup của Scan Gate.
- Kiểm tra đọc-only trên Supabase Staging lúc 03:57:50 ngày 02/12/2026 (UTC+7) xác nhận bucket học tập private, giới hạn 6 MiB và `allowed_mime_types=NULL`. Cả 5 migration Security V1 hiện diện. Scope gồm 1 buổi và 2 tài khoản fixture. Client không gọi được RPC scope và runtime không ghi được marker trực tiếp. Đây là xác nhận DB/Storage, chưa phải lượt chạy Backend mới với ClamAV.
- Fixture hồi quy cho bản sửa dùng đề PDF, script JavaScript chỉ gồm chú thích và một module WebAssembly rỗng, qua cùng đường upload hoặc download private và cache. Kết quả HTTP Staging của bản sửa đang **BLOCKED** vì cấu hình hiện có chỉ xác định Supabase Staging, chưa có kết nối tới runtime Linux Staging chạy Backend và ClamAV cùng nhau.

## Đối chiếu nguồn chuẩn

| Nguồn | Phạm vi sử dụng | Revision đọc từ Drive |
|---|---|---|
| [Security Spec](https://docs.google.com/document/d/1VTlnDO_VdpvKZc_IQ_RnoFznE0gP9GSGYLUK8vxVg4o/edit) | Bản 01/12/2026, mục 2–8B, chính sách hiện hành | `AHj4eMRihGNT8JaDRWWgsWuoraMIh0M_VYqKWU77ioNGGdevEHfb69skTpFyU_tAka3pPd8BcaY-IvKotyM0tHZvk5gXNPPi0CzysJqYbfY` |
| [API Spec](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) | §4.6 và §4.16 | `AHj4eMSAS055mU26OWPDTMhXxWGrEO22nJnMb-rOZ6DXptf8SxrQaHh9rJ_nUrn31p3q4EoB8SorKK7mdfoKMdTn7_F32An2SHHs8N_7kQw` |
| [Lifecycle Control](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit) | F.4, tài liệu và bài làm | `AHj4eMQ4XYiu64tjMHj-kCkr8wYAPGf3EiSokmfVsTl5quuVJXKiziK-H659KTBiGWlxcN-jkoLTLyVlRBy6TPXj8y1DPxG6OTQnQSGW05M` |
| [Quy chuẩn](https://docs.google.com/document/d/1wVDGNHJPbthTDcFYHnnGGGnffo8Y1ZjVtBvRtxaCbgo/edit) | v1.0, đối chiếu, kiểm thử và báo cáo | `AHj4eMQC498By2W1ZwoUxDZvnbcI9HrrY6GVcXmCKoRQa0arxlIiixIgQF_vEwhST-r8mLehY_3DxC1WgzGSDZe7jH9L5iJ32SO2Tv4ijfc` |

## Gate 0 trên laptop thật

Intel Core i7-7600U, 2 nhân/4 luồng, Windows thấy 8.036 MiB. Ubuntu 26.04.1 LTS, WSL2 kernel 6.18.58.1, systemd 259, cgroup v2; WSL thấy khoảng 3.838 MiB. CLI `preflight`, `install`, `update`, `start`, `smoke`, `stop` trong [runbook](README.md). Dịch vụ đã dừng sau smoke.

| Hạng mục | Kết quả |
|---|---|
| Engine | ClamAV 1.4.7 amd64 LTS. SHA-256 gói và `.sig` khớp release. GPG trả `Good signature`, đối chiếu fingerprint Talos `5BADCA2665EF59DCF8A23D8B707F0DB480836771`. Cài vào thư mục riêng trong WSL. [Release của Cisco Talos](https://github.com/Cisco-Talos/clamav/releases/expanded_assets/clamav-1.4.7) |
| Bộ chữ ký Lite | `daily.cvd` 28198 (355.836 theo header) và `bytecode.cvd` 339 (80 theo header). Cả hai `Verification OK.` trong `sigtool`. Active directory chỉ có hai CVD. `clamd` báo thực nạp **341.235** chữ ký, một phép đo khác với tổng số liệt kê trong header CVD. |
| Cập nhật đầu tiên | FreshClam kết thúc thành công lúc 00:31:09. Systemd đo 35,656 giây, đỉnh 673,4 MiB, swap 0. Log trong WSL tại `/var/lib/tnm-clamav-gate0/update.rYMAfVFL/freshclam.log`. |
| Daemon | Invocation `b8264d10eb6d4feea8a23092a51f21ef`, probe PASS, startup 9.572 ms, RSS khoảng 641 MiB và cgroup peak 675.307.520 byte (644,0 MiB). Swap 0. Xác minh non-root, Unix socket `0660`, namespace không có IP socket, `cpu.max=100000 100000`, `memory.high=1073741824`, `memory.max=1610612736`, `cpu.weight=50`, `pids.max=64`, tmpfs 536.870.912 byte `nodev,nosuid,noexec`. |
| Smoke INSTREAM | **PASS**. `PING` trả `PONG`; văn bản tổng hợp sạch trả `stream: OK`; EICAR vô hại trả `stream: Eicar-Test-Signature FOUND`. Đây là quét thật qua fixture Python và Unix socket. Adapter TypeScript hiện có bằng chứng protocol riêng bằng fake transport. |
| Backend và scanner tải đại diện | **NOT RUN**. Windows có mẫu 998 MiB trước khởi động, 363/581 MiB qua hai lần thử dừng khi xác minh tmpfs thất bại, rồi 1.704/2.242 MiB khi smoke thành công. Đây là các mẫu rời. Chưa đo 30 phút đồng thời với API, chưa có P95 tài liệu hoặc tải Staging. |

SHA-256 của snapshot Lite thực tế:

```text
99f7eebcd7830f0e99d305e8bd32031ad2a8bf042a09a308a9fff95c0ff4ee44  daily.cvd
6d4aa01f219e988060fc419f495d07f27e0cdf1a2cccc065971da922c76f7ffb  bytecode.cvd
```

Lượt FreshClam đầu lỗi vì `/etc/resolv.conf` trỏ vào phần `/mnt` bị ẩn. Đã cấp quyền đọc riêng cho resolver trong namespace updater và xác minh cập nhật lại thành công. Qua hai lần đầu, kiểm tra tmpfs phát hiện mount `/tmp` của WSL không đạt quota 512 MiB. Scanner chuyển sang tmpfs riêng dưới `/run`, đo dung lượng thực bên trong namespace. Startup log riêng cho phép lấy số chữ ký daemon thực nạp.

### Coverage và rủi ro còn lại

Smoke chỉ chứng minh đường phát hiện EICAR và xử lý văn bản tổng hợp vô hại. Chưa có dữ liệu hợp lệ để chấm coverage theo nhóm Trojan, downloader/dropper, ransomware/infostealer, Office, PDF, malware trong container hay kích thước nén. Bỏ `main` giảm phạm vi chữ ký so với FULL. Số chữ ký không đo tỷ lệ nhận diện. FULL, đối chiếu coverage định dạng, corpus đại diện và Profile B chưa nghiệm thu. [Nguồn và định dạng chữ ký](https://docs.clamav.net/manual/Signatures.html)

## Truy vết gate trong lượt kiểm tra ban đầu

| Gate | Trạng thái | Source, bằng chứng và khoảng trống |
|---|---|---|
| 0, 1 | **PARTIAL**, preflight và smoke thật PASS | `gate0.sh`, `gate0.py`, `clamd.conf`, `freshclam.conf`. Có bằng chứng hardware, pin, signature, Unix socket, cgroup và smoke. Thiếu workload Backend đại diện, CPU idle theo cửa sổ và đánh giá coverage. |
| 2 | **PARTIAL** | `apps/api/src/security/scanner/`. Hợp đồng và INSTREAM, kiểm tra đúng SHA-256/size/version và snapshot trước/sau, test fake và MOCK fixture. Chưa nối nguồn chứng thực generation thật vào NestJS, chưa chạy `TEST_SIGNATURES` thật hoặc gọi daemon thật qua adapter TypeScript. |
| 3 | **PARTIAL** | `apps/api/src/security/policy/`. Contract phân loại dùng quyết định server. PDF và OOXML không macro còn là ứng viên kiểm thử, cần validator đủ bảo đảm và phê duyệt whitelist. Chưa xác minh toàn bộ năm lớp theo API §4.16. |
| 4 | **NOT RUN** | `apps/api/src/lessons/lesson-materials.service.ts`, `supabase/migrations/20261201100000_homework_submission_lifecycle.sql`. Backend hiện có private upload, kiểm tra hash và mốc Storage, nhưng chưa gọi Upload Scan Gate. Cần buộc CLEAN trước READY, kết quả gắn immutable version, và cleanup bền cho quyết định từ chối. |
| 5 | **PARTIAL**, Download Scan Gate chưa nối | `apps/api/src/security/cache/` là logic metadata nội bộ, chưa có nguồn trạng thái/Supabase tin cậy. Tại RPC tải bài, kiểm tra membership và khóa bài phải commit trước I/O. Hiện truy vấn catalog Storage bên trong RPC được thực hiện trước khi ghi dấu khóa. Cần xử lý để lỗi đối tượng Storage không làm mất dấu của một yêu cầu tải hợp lệ. |
| 6 | **PARTIAL** | `apps/api/src/security/admission/` có giới hạn 1+8 cho một coordinator, per-user, timeout, retry và giữ slot nếu chưa chứng minh đã dừng. Backend chưa gọi coordinator. Chưa có giám sát daemon và theo dõi trạng thái cấp hệ thống khi nhiều tiến trình API. |
| 7 | **PARTIAL** | Script thử có update one-shot, kiểm tra manifest và freshness, probe và stop. Còn health mỗi 5 giây, đóng admission/cache, điều phối drain/restart và xác nhận generation trong runtime API. Cấu hình mirror chưa cưỡng chế đích mạng ở tầng hệ điều hành. |
| 8 | **PARTIAL** | `.github/workflows/security-module.yml`, `ci-real.sh`, `ci-real.py`. Hai profile chạy công việc tách biệt khi có dispatch. Chưa dispatch, chưa kiểm tra quota repo và chưa nối kiểm tra build, unit, protocol hoặc tích hợp API vào workflow. |
| 9 | **PARTIAL** | T1–T3 cục bộ có bằng chứng theo từng phần. T4 chỉ có smoke thật ở Lite qua fixture host, chưa đạt T4 API/CI. T5 laptop đủ 30 phút và Staging **NOT RUN**. |

Các trạng thái trong bảng trên ghi lại đợt kiểm chứng đầu tiên. Các thay đổi tích hợp và lần chạy tiếp theo được ghi ở mục bên dưới.

## Kết quả T1–T5 trong lượt kiểm tra ban đầu

| Phần | Lệnh hoặc kiểm tra | Kết quả |
|---|---|---|
| T1 build production source | Trong `apps/api`, `node --max-old-space-size=768 node_modules/typescript/bin/tsc -p tsconfig.build.json --incremental false --outDir <thư-mục-tạm>` | **PASS**. Exit `0`, có `main.js`, không ghi đè `dist`. |
| T1 lint phạm vi sửa | `oxlint --type-aware src/security`; `bash -n` hai script shell; Python AST trên hai script Python | **PASS**. Typecheck toàn ứng dụng có cả file test gặp `TS2769` tại `apps/api/src/tutor-rewards/tutor-rewards-policy.migration.spec.ts:60`, thuộc worktree Tutor Rewards có trước. |
| T1/T2 hồi quy | `npm.cmd test -- --maxWorkers 1 src/lessons/lesson-materials.spec.ts src/lessons/homework-submission-lifecycle.migration.spec.ts test/private-files.http.spec.ts` | **36 PASS**, 0 fail, 0 skip lúc 00:40:25, Windows local. Có service doubles và DB test cục bộ. |
| T2/T3 logic mới | `npm.cmd test -- --maxWorkers 1 src/security` | **65 PASS**, 0 fail, 0 skip lúc 00:42:46, Windows local. Scanner 31, FilePolicy 16, admission 9, cache 9. Hai ca mock 100/1.000 yêu cầu kiểm tra đúng 9 vé được tiếp nhận, còn lại `503` với `Retry-After: 5`. Fixture nội bộ, chưa qua route API hoặc Supabase Staging. |
| T4 engine thật | `gate0.sh start` và `gate0.sh smoke` trong WSL2 | **PASS ở smoke Lite**. T4 đầy đủ **PARTIAL**. FULL, đường TypeScript đến daemon và kiểm thử API/Supabase còn **NOT RUN**. Workflow GitHub Actions chỉ kiểm tra tĩnh. |
| T5 | API và scanner 30 phút trên laptop, corpus đại diện, tải Staging | **NOT RUN**. Chưa có P95, cache TTFB hoặc bằng chứng phản hồi API dưới tải. |

## QA độc lập trong lượt kiểm tra ban đầu

QA đã đối chiếu source và điều kiện vận hành. Các kết quả cục bộ có giá trị theo đúng lớp đã kiểm thử. Trọng số chấm gồm tuân thủ 20%, bảo mật 30%, nghiệp vụ 15%, tài nguyên 15%, kiểm thử 15%, vận hành 5%. Chưa đủ bằng chứng để chấm điểm tổng hay đạt mốc 9,5/10.

1. Duyệt danh mục và ngoại lệ cho định dạng học tập, bao gồm cách xử lý tài liệu lịch sử chưa có định danh phiên bản đủ mạnh. Chốt TTL production riêng. API §4.16 và Security §3A mô tả 24 giờ là giá trị đề xuất.
2. Hoàn thiện supervisor và luồng Upload/Download trong fixture cách ly. Nối quyền, slot và kết quả scan với cùng hash/Storage version ngay tại quyết định commit/delivery. Soát lại RLS, audit, trạng thái thu hồi, migration và ERD nếu cần lưu trạng thái mới.
3. Chạy T1–T4 trên mã tích hợp với LITE_REAL và FULL. Chạy T5 trên runtime Staging tương đương production với API và bộ dữ liệu kiểm thử đại diện.

## Lượt tích hợp Backend và Staging ngày 02/12/2026

| Hạng mục | Bằng chứng hiện tại |
|---|---|
| Scope | Chỉ lesson/account fixture đã đánh dấu trong DB và khớp cấu hình Backend. `20261202090200` từ chối lối RPC cũ đối với các thao tác trên bytes của fixture. Catalog gồm tập con PDF/OOXML thụ động và chỉ dùng cho kiểm thử cách ly. Các endpoint file vẫn giữ kiểm tra quyền nghiệp vụ. |
| Upload và download | `LessonMaterialsService` nối cùng một `SecurityScanGateService` ở tài liệu Tutor, bài nộp, thay file và download. Upload xác minh immutable Storage version rồi mới ghi `READY`. Download đối chiếu quyền và version sau đọc, ghi khóa Tutor trước I/O, kiểm tra lại scanner/cache ngay trước trả bytes. Từ chối dứt điểm đưa đúng object vào hàng dọn hiện có. |
| Cache và chữ ký | Cache metadata trong tiến trình dùng 24h cho fixture. Phát hiện bị nhiễm dùng fence bền vững trong Supabase. Daemon chuyên dụng, giữ lease độc quyền bằng `flock`, heartbeat 5 giây, hash manifest/config, PID và socket. Kiểm tra thật WSL xác nhận Node UID 1000 giữ lease, `PONG`, heartbeat tiến và manifest không đổi. |
| T1 | TypeScript build `--noEmit` và lint các file liên quan exit `0`. Oxlint có hai cảnh báo biểu thức kiểm tra ký tự điều khiển trong logic filename hiện hành. |
| T2/T3 | 37 ca hồi quy routes/service/migration local PASS. 34 ca FilePolicy và parser thực trong tiến trình cách ly PASS sau sửa PDF. 6 ca orchestration PASS trong lượt đầu của test mới. Các test dùng dữ liệu vô hại và chưa thay thế T4. |
| Staging migrations | Đã áp dụng chính xác `20261202090000`, `20261202090100`, `20261202090200` trong transaction tại project `gxplhjprdiomwdrmjwge`. `--verify` đối chiếu nội dung migration history, quyền thực thi RPC và cấm truy cập ghi trực tiếp của runtime. Các lần ghi được thực hiện riêng khỏi migration Tutor Rewards. |
| T4 adapter thật | 01:44, Node Linux 24.23.0 chạy adapter TypeScript với Unix socket có lease. ClamAV Lite chính thức 1.4.7 trả `CLEAN` cho fixture nội bộ và `INFECTED` cho EICAR. Manifest `aea4b02d61e8f402ced8e6cffac8b6ccee0d27a613d6177ec0ae2985affd8880`. |
| T4 HTTP với scanner thật | 01:47:02, `SECURITY_CLAMD_REAL=1` và Vitest threads chạy `test/security-v1-real-scan.spec.ts` trên Ubuntu WSL2. **1 PASS, 0 FAIL, 0 SKIP**. Nest controller, service, gate và ClamAV Lite đều thật. DB và Storage là fixture cục bộ. Kiểm tra quét lượt tải đầu, cache ở lần tải sau và HTTP 400 cho văn bản ngoài policy. |
| Staging HTTP | Lượt 01:50 xác nhận đề `d3c49646-1157-4080-987d-a1136852c424`, bài nộp `22bf1669-04f0-4042-b868-512ef1e27dc8` thuộc lesson `2a2997cc-f637-4646-9077-31abcf0dc1b3`. Qua API loopback WSL và Supabase Staging, cả hai upload được ghi nhận, download trả đúng bytes, `submittedAt` trước deadline và không sau `readyAt`, khóa Tutor lưu bền vững, file ngoài policy nhận 400. Harness lần đầu không giữ audit scanner. Lượt xác minh 01:59 qua `--verify-and-serve` **PASS** cho bài nộp hiện có. Hai HTTP download trả cùng 1.319 bytes và SHA-256 `9e6077e495fbb566b2714b281178530d51c91a1dee7949bbae1baaaec33afd38` khớp DB. Audit xác nhận `CACHE_MISS`, `CLEAN`, `CACHE_HIT` cùng `scanId` `50843c64-7bb3-4104-9d41-55bf64f42479`, ClamAV 1.4.7, đúng manifest Lite. Replay không đổi mốc khóa của Tutor. |
| Benchmark laptop | Lần đầu 01:50:45 dừng tại baseline ở khoảng 845 MiB RAM Windows. Lần hai bắt đầu 01:59:38, baseline 1.137 MiB. Đo **3 vòng / 12 lượt quét** trước khi RAM Windows xuống **900,49 MiB**, dưới 1 GiB. ClamAV cgroup peak **662,75 MiB**, swap 0, OOM 0. Lượt quét chậm nhất trong mẫu thu được là **744,06 ms**. Kết quả **FAIL ngưỡng RAM Windows**, chưa đủ 30 phút để tính P95 nghiệm thu. |
| QA độc lập | 01:42:55, Vitest Windows, 4 suite, **50 PASS, 0 FAIL, 0 SKIP**. QA chạy trực tiếp `lesson-materials.spec.ts`, `homework-submission-lifecycle.migration.spec.ts`, `private-files.http.spec.ts` và `security-scan-gate.spec.ts`. Thời gian 92,92 giây. Phạm vi là HTTP fixture, SQL PGlite và orchestration test doubles. |
| Supervisor | `tools/clamav/supervise.sh --self-test` đạt biên chờ 10 giây, 3 recovery/5 phút và 2 giờ check chữ ký. Logic scheduler đã kiểm thử cục bộ. Phiên phục hồi tự động và phiên cập nhật có Backend đang hoạt động vẫn cần bằng chứng runtime. |
| GitHub Actions | GitHub xác nhận Actions bật và tài khoản có quyền repo. Workflow Security chưa được đẩy lên nhánh chạy CI. Quyền CLI hiện tại chưa cho đọc gói phút còn lại. Giới hạn thời gian khi chạy cả hai profile tối đa 67 phút runner Linux. |

ERD tại [HW_01_07_ERD.md](../../docs/api/HW_01_07_ERD.md) đã bổ sung quan hệ fixture, block và trạng thái từ chối trước READY. Các thay đổi source ở worktree `rebuildallsrouce` trên commit nền `9b27ef06c2b6cf1bd44f1b5d5af5acb84913c8f0`.

Log trích xuất đã lọc trong workspace: [Staging HTTP](../../artifacts/security-v1-20261202/staging-http-first.jsonl), [audit Staging](../../artifacts/security-v1-20261202/staging-scan-audit.jsonl), [benchmark lần đầu](../../artifacts/security-v1-20261202/laptop-benchmark-first.jsonl), [benchmark lần hai](../../artifacts/security-v1-20261202/laptop-benchmark-retry.jsonl). Không dùng các bản ghi này như kết quả CI hoặc coverage chữ ký.

### Điều kiện nghiệm thu phát hành

- Bằng chứng CI theo đúng SHA và profile. Kết quả của commit `682b168` được ghi ở mục bên dưới.
- T5 chạy trên runtime Staging tương đương production với Backend, ClamAV, Supabase DB và Storage. Kết quả cần đo cache TTFB, tải hỗn hợp và phục hồi hoặc cập nhật scanner dưới tải theo Security Spec.
- Quyết định kích hoạt cho người dùng thật dựa trên profile, phạm vi chữ ký, TTL và các gate bắt buộc đã được nghiệm thu. Danh mục định dạng theo nghiệp vụ và các quyết định đã duyệt. Dữ liệu thử không đặt danh mục phát hành.

## Kiểm tra lại Download Scan Gate và phục hồi scanner

| Hạng mục | Kết quả sau sửa |
|---|---|
| Download Scan Gate | Cache MISS dùng lại buffer đã xác minh SHA-256 và đã quét. Cache HIT chỉ giữ metadata và đọc Storage riêng tư một lần trong cùng ngân sách 5 giây. Trước khi trả nội dung, Backend kiểm tra lại quyền, phiên bản bất biến, DB fence, scanner instance và TTL của đúng `scanId`. |
| QA độc lập | **63 PASS, 0 FAIL, 0 SKIP** trên Windows lúc 02:11:17 ngày 02/12/2026, 40,88 giây. Lệnh trong `apps/api` là `npm.cmd test -- --maxWorkers 1 src/lessons/lesson-materials.spec.ts src/lessons/homework-submission-lifecycle.migration.spec.ts test/private-files.http.spec.ts src/security/security-scan-gate.spec.ts src/security/cache/clean-scan-cache.spec.ts`. Ca mới xác nhận receipt HIT hết TTL trong lúc I/O trả 503. API qua test fixture, DB PGlite và test doubles. |
| T4 HTTP với bản sửa | **1 PASS, 0 FAIL, 0 SKIP**, TypeScript build Ubuntu WSL2 đạt. `test/security-v1-real-scan.spec.ts` gọi ClamAV Lite thật và xác nhận một lần đọc Storage trên cache MISS và HIT bằng Storage fixture. [Log kiểm thử](../../artifacts/security-v1-20261202/lite-real-http-final.jsonl) |
| Recovery trên API local và Staging | **PASS** lúc 02:13 ngày 02/12/2026. Từ cùng bài nộp Staging nêu trên, `--verify-recovery` thấy `CACHE_MISS → CLEAN → CACHE_HIT`. Khi dừng ClamAV local, GET trả 503, health của API vẫn 200. `supervise.sh` tự khởi động daemon có invocation mới, và yêu cầu tải quét lại với `scanId` mới trước khi trả đúng 1.319 bytes. Replay giữ mốc khóa tải của Tutor. Không thay đổi đồng hồ hoặc hệ thống Supabase. [Log HTTP và supervisor](../../artifacts/security-v1-20261202/staging-supervisor-recovery.jsonl) |
| Cleanup Staging | File fixture `6fbde18e-6063-41b3-b5be-c281e2616338` bị từ chối trước READY, có hàng cleanup gắn đúng object/version. Storage đã vắng file bị từ chối và vẫn còn hai file READY. Lần đọc 02:14 thấy `completed_at=NULL`. Sau khi đồng bộ migration `20261202090300`, worker thật claim đúng một job và ghi ACK lúc 02:17:59, gọi lại giữ nguyên timestamps. Đây là ca retry và ACK của object đã vắng. Kiểm thử SQL cục bộ bổ sung kiểm tra cách ly job khác. [Log cleanup](../../artifacts/security-v1-20261202/staging-cleanup.jsonl) |
| Sweep định kỳ | Migration `20261202090400` áp dụng và xác minh trên Staging. Lượt đọc sau đó xác nhận ACK của fixture giữ nguyên, object bị từ chối vẫn vắng và hai object READY còn trong Storage. QA độc lập chạy `npm.cmd test -- --maxWorkers 1 src/lessons/homework-submission-lifecycle.migration.spec.ts --reporter=verbose` lúc 02:21:18, **13 PASS, 0 FAIL, 0 SKIP**. Kiểm tra cả hai đường claim từ chối job còn tham chiếu READY hoặc phiên bản Storage đã đổi và giữ quy trình bài nộp trễ, download lock, sửa hoặc xóa bài. |
| T5 laptop, lần ba | API loopback đã kết nối Staging, scanner thật và tiến trình Backend giữ lease. Từ 02:23:01 đến 02:23:57 chạy **4 vòng / 16 lượt quét**. Kết quả **FAIL ngưỡng RAM Windows** ở **1.018,01 MiB**. Scanner peak **667,00 MiB**, swap 0, OOM 0. Thiếu cửa sổ 30 phút, không chấm P95 từ mẫu ngắn này. [Log tài nguyên](../../artifacts/security-v1-20261202/laptop-benchmark-third.jsonl) |
| T1–T3 hồi quy sau hai migration cleanup | **137 PASS, 0 FAIL, 0 SKIP** trong 9 suite trên Ubuntu WSL2, chạy lúc 02:29:22 trong 39,48 giây. Từ `apps/api`, chạy `node node_modules/vitest/vitest.mjs run --pool threads --maxWorkers 1 --reporter=dot src/security src/lessons/lesson-materials.spec.ts src/lessons/homework-submission-lifecycle.migration.spec.ts test/private-files.http.spec.ts`. Lượt Windows sandbox ghi 134 PASS và 3 FAIL ở nhánh tạo tiến trình parser. Chạy riêng validator với Windows Job Object hoạt động đạt **18/18** lúc 02:28:05. |
| Cập nhật chữ ký cùng Backend | **PASS** lúc 02:31. `gate0.sh refresh` chạy sau mốc hai giờ của lần kiểm tra chính thức trước. Cisco Talos xác nhận bản daily 28198 vẫn mới nhất tại thời điểm đo. Hai archive qua xác minh chữ ký, hash manifest giữ nguyên, thời điểm check tiến và daemon có invocation mới. API health trả `200` ở ba lần đo khi scanner dừng trong quá trình cập nhật. Updater peak **20,4 MiB**, swap 0. Vì lần này không có bản chữ ký mới, kết quả đo phản ánh một lượt kiểm tra chữ ký đã cập nhật và chưa đo tải khi tải xuống hoặc thay manifest. [Log lượt cập nhật](../../artifacts/security-v1-20261202/lite-signature-refresh.jsonl) |

Recovery đã kiểm tra lượt tải sau khi khởi động lại với chữ ký đã xác minh. Còn cần T5 đủ tải và một lượt thay manifest khi có phiên bản chữ ký mới.

## GitHub Actions trên nhánh Security V1

Ngày 02/12/2026, giờ Việt Nam, commit `682b16825a5c5b4ca9341c1e8927e388e1d603f1` được push lên `codex/security-v1-ci` từ checkout riêng. Commit có 55 file Security V1, gồm mã, cấu hình, migration, các ca hồi quy và log fixture đã lọc. Gitleaks kiểm tra index và không phát hiện bí mật. Kết quả dưới đây thuộc attempt 1 của [workflow 46732160574](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46732160574).

| Job | Kết quả | Runner |
|---|---|---:|
| [Backend T1–T3](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46732160574/job/142946180448) | **PASS**. Build và lint sạch. T2 78/78 và T3 59/59, tổng 137 ca. | 73 giây |
| [LITE_REAL](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46732160574/job/142946180203) | **PASS**. ClamAV 1.4.7 với daily/bytecode chính thức, EICAR và fixture sạch đúng kỳ vọng, chữ ký mẫu PASS. Nest HTTP với ClamAV thật và DB/Storage fixture đạt 1/1. | 56 giây |
| [FULL](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46732160574/job/142946180545) | **PASS** ở scanner reference với main/daily/bytecode và 3.628.220 chữ ký đã nạp. Bước HTTP thuộc job Lite và được đánh dấu SKIP ở FULL theo thiết kế. | 28 giây |

Tổng thời lượng job từ timestamp GitHub là **2 phút 37 giây**, trong giới hạn 67 phút runner Linux. Bản source cùng SHA được đóng gói bằng `git archive`. Build WSL2 đạt sau khi generate Prisma client bằng config của repository.

### Lịch sử phép đo laptop

Từ 02:59:59 đến 03:02:13 ngày 02/12/2026, RAM Windows khả dụng dao động từ **900,73 đến 1.547,56 MiB** khi scanner đã dừng. Lượt đo trước đó dừng sau 16 lượt quét do RAM khả dụng rơi dưới 1.024 MiB. Từ đính chính này, T5 tiếp tục trên runtime Staging tương đương production.

## Nghiệm thu CI của bản đính chính `1cbffa0`

Commit `1cbffa0d820dd7871242ccf87a1e06ca72821208` đã được push lên `codex/security-v1-ci`. [Lượt chạy 46746242101](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46746242101) hoàn tất lúc 04:13:52 ngày 02/12/2026, giờ Việt Nam.

| Job | Kết quả | Thời lượng |
|---|---|---:|
| [Backend T1–T3](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46746242101/job/142996666697) | **PASS**. Build và lint sạch, T2 60/60, T3 59/59. | 62 giây |
| [LITE_REAL](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46746242101/job/142996666080) | **PASS**. ClamAV 1.4.7 phát hiện EICAR và trả `CLEAN` cho fixture vô hại. Chữ ký mẫu đạt. Ca HTTP PDF và WebAssembly với ClamAV thật đạt 1/1, dùng fixture DB và Storage của CI. | 56 giây |
| [FULL](https://github.com/doquockhanh12/TutuorNearMe/actions/runs/46746242101/job/142996666955) | **PASS**. Scanner tham chiếu nạp 3.628.220 chữ ký chính thức và quét đúng hai fixture. Ca HTTP thuộc job Lite. | 30 giây |

Tổng thời lượng thực là 2 phút 28 giây. Hai lượt CI trên nhánh dùng 5 phút 05 giây theo thời điểm bắt đầu và hoàn tất của từng job. Lượt này được đặt trần 62 phút để giữ ngân sách đã duyệt.

Nguồn đóng gói ở `tmp/security-v1-1cbffa0-staging-source.tar.gz`, tạo trực tiếp từ SHA của commit. SHA-256 `c7e149b77e132e378bf85fb3d567ecb7323feec8fc7e00755caba0829af5251a`. Supabase Staging xác minh đủ năm migration đúng với commit và quyền RPC mong đợi ở chế độ chỉ đọc.

**E2E và T5 Staging vẫn BLOCKED.** GitHub chưa có deployment hoặc runner Staging đã cấu hình. Lệnh kiểm kê EC2 theo nhãn dự án và môi trường dừng vì phiên AWS `default` đã hết hạn. Cần một máy Linux Staging hiện hữu có quyền chạy Backend và ClamAV, hoặc khôi phục kết nối AWS đến máy đó. Lượt này chỉ chạy CI và đọc Supabase Staging.
