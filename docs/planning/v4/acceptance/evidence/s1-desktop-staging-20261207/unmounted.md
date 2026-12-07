# Endpoint đăng ký cũ đã gỡ

Run `s1-desktop-2026-12-07T111421Z-unmounted` dùng Nest và PostgreSQL cô lập với fixture phiên onboarding còn hiệu lực trên ứng viên `desktop-staging-a53dda39913faac62957`. Kiểm lần lượt POST `/api/auth/register/learner`, POST `/api/auth/register/tutor` và GET `/api/auth/register/csrf`. Cả ba trả 404. Kiểm tra mã nguồn Website và JavaScript của cùng bản dựng không tìm thấy caller đến ba endpoint này.

```text
T-API-214-UNMOUNTED has no mounted legacy registration handler 919ms
T-API-215-UNMOUNTED has no mounted legacy registration handler 861ms
T-API-303-UNMOUNTED has no mounted legacy registration handler 820ms
Test Files  1 passed (1)
     Tests  3 passed | 11 skipped (14)
```

Lệnh `node node_modules/vitest/vitest.mjs run test/v4/s1-signup.v4.spec.ts --reporter=verbose --testTimeout=15000 -t UNMOUNTED` chọn đúng ba ca trên. Các ca ngoài bộ lọc giữ nguyên trạng thái checklist.
