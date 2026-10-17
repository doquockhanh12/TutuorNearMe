# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: timetable-regressions.spec.js >> SCHED-004 expanding 06:00 slot renders 06:00, collapse button, and 06:05 without overlap matching 07:00 layout
- Location: tests\e2e\timetable-regressions.spec.js:42:1

# Error details

```
Test timeout of 60000ms exceeded.
```

```
Error: locator.click: Test timeout of 60000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Mở chi tiết 06:00' })
    - locator resolved to <button type="button" aria-expanded="false" aria-label="Mở chi tiết 06:00">…</button>
  - attempting click action
    2 × waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
    - retrying click action
    - waiting 20ms
    2 × waiting for element to be visible, enabled and stable
      - element is not stable
    - retrying click action
      - waiting 100ms
    2 × waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
    - retrying click action
      - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-main">…</div> from <div class="weekly-timeline-axis-band">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-band">…</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  3 × retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  2 × retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-band">…</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  2 × retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-main is-first">…</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <p>Lịch rảnh dùng chung cho mọi lớp. Bạn chọn giờ bắ…</p> from <div class="teaching-timetable__legend">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div>…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <main class="tutor-stitch-container">…</main> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-main">…</div> from <div class="weekly-timeline-axis-band">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-main">…</div> from <div class="weekly-timeline-axis-band">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-main is-first">…</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <main class="tutor-stitch-container">…</main> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-main">…</div> from <div class="weekly-timeline-axis-band">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-band">…</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <h1>Thời Khóa Biểu Giảng Dạy</h1> from <div class="tutor-stitch-page-head">…</div> subtree intercepts pointer events
  2 × retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <path d="M12 5v14"></path> from <div class="weekly-timeline-axis-band">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-band">…</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <p>Lịch rảnh dùng chung cho mọi lớp. Bạn chọn giờ bắ…</p> from <div class="teaching-timetable__legend">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-band">…</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-main">…</div> from <div class="weekly-timeline-axis-band">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <p>Lịch rảnh dùng chung cho mọi lớp. Bạn chọn giờ bắ…</p> from <div class="teaching-timetable__legend">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <span class="tutor-stitch-brand__tag">Cổng Gia Sư</span> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <section class="teaching-timetable" aria-label="Thời khóa biểu lịch dạy và lịch rảnh">…</section> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-main">…</div> from <div class="weekly-timeline-axis-band">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <strong>Tuần: 5/10/2026 – 11/10/2026</strong> from <div class="teaching-timetable__toolbar">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <path d="M12 5v14"></path> from <div class="weekly-timeline-axis-band">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  2 × retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-band">…</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <main class="tutor-stitch-container">…</main> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-main">…</div> from <div class="weekly-timeline-axis-band">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <main class="tutor-stitch-container">…</main> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-main">…</div> from <div class="weekly-timeline-axis-band">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <svg width="14" height="14" fill="none" stroke-width="2" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-plus" xmlns="http://www.w3.org/2000/svg">…</svg> from <div class="weekly-timeline-axis-band">…</div> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  2 × retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-axis-main is-first">…</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - performing click action
    - <div class="weekly-timeline-axis-main is-first">…</div> intercepts pointer events
  2 × retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
    - retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="tutor-stitch-header__inner">…</div> from <header role="banner" class="tutor-stitch-header">…</header> subtree intercepts pointer events
    - retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
    - retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <div class="weekly-timeline-corner">Giờ</div> intercepts pointer events
  - retrying click action
    - waiting 500ms

```

# Page snapshot

```yaml
- generic [ref=e2]:
  - generic [ref=e3]:
    - banner [ref=e4]:
      - generic [ref=e5]:
        - generic [ref=e6]:
          - link "TutorNearMe Cổng Gia Sư" [ref=e7] [cursor=pointer]:
            - /url: /tutor/dashboard
            - generic [ref=e12]:
              - generic [ref=e13]: TutorNearMe
              - generic [ref=e14]: Cổng Gia Sư
          - navigation "Điều hướng chính cổng gia sư" [ref=e15]:
            - link "Bàn làm việc" [ref=e16] [cursor=pointer]:
              - /url: /tutor/dashboard
            - link "Tìm lớp mới" [ref=e18] [cursor=pointer]:
              - /url: /tutor/find-students
            - link "Lớp dạy" [ref=e20] [cursor=pointer]:
              - /url: /tutor/classes
            - link "Thời khóa biểu" [ref=e22] [cursor=pointer]:
              - /url: /tutor/timetable
            - link "Ví thu nhập" [ref=e24] [cursor=pointer]:
              - /url: /tutor/wallet
            - link "Tin nhắn" [ref=e26] [cursor=pointer]:
              - /url: /messages
        - generic [ref=e28]:
          - button "Chuyển sang Học viên" [ref=e29] [cursor=pointer]
          - button "Thông báo" [ref=e35] [cursor=pointer]:
            - generic [ref=e39]: "1"
          - link "Ảnh đại diện của Trần Gia Bảo giabao" [ref=e40] [cursor=pointer]:
            - /url: /tutor/profile
            - img "Ảnh đại diện của Trần Gia Bảo" [ref=e42]:
              - generic [aria-hidden] [ref=e43]: GB
            - generic [ref=e44]: giabao
          - button "Đăng xuất" [ref=e45] [cursor=pointer]
    - main [ref=e49]:
      - navigation "Đường dẫn trang" [ref=e50]:
        - link "Bàn làm việc" [ref=e51] [cursor=pointer]:
          - /url: /tutor/dashboard
        - generic [ref=e57]: Thời Khóa Biểu Giảng Dạy
      - generic [ref=e59]:
        - heading "Thời Khóa Biểu Giảng Dạy" [level=1] [ref=e60]
        - paragraph [ref=e61]: Quản lý buổi dạy và lịch rảnh chung cho mọi lớp. Dữ liệu hiện được lưu trong bản demo.
      - region "Thời khóa biểu lịch dạy và lịch rảnh" [ref=e62]:
        - generic [ref=e63]:
          - generic [ref=e64]:
            - button "Tuần trước" [ref=e65] [cursor=pointer]
            - strong [ref=e68]: "Tuần: 5/10/2026 – 11/10/2026"
            - button "Tuần sau" [ref=e69] [cursor=pointer]
          - generic [ref=e72]:
            - generic [ref=e73]: 5 buổi dạy · 4 khung rảnh
            - button "Mở lịch rảnh" [ref=e76] [cursor=pointer]
        - generic [ref=e78]:
          - generic [ref=e79]: Chưa mở lịch
          - generic [ref=e81]: Lịch rảnh
          - generic [ref=e83]: Lịch dạy
          - paragraph [ref=e85]: Lịch rảnh dùng chung cho mọi lớp. Bạn chọn giờ bắt đầu và kết thúc; không tự chia hoặc ghép khung giờ.
        - region "Lịch dạy và lịch rảnh của gia sư, cuộn ngang và dọc để xem đầy đủ" [ref=e86]:
          - generic [ref=e87]:
            - generic [ref=e88]: Giờ
            - generic [ref=e89]:
              - strong [ref=e90]: Thứ 2
              - text: 05-10
              - button "Thêm lịch rảnh Thứ 2" [ref=e91] [cursor=pointer]
            - generic [ref=e93]:
              - strong [ref=e94]: Thứ 3
              - text: 06-10
              - button "Thêm lịch rảnh Thứ 3" [ref=e95] [cursor=pointer]
            - generic [ref=e97]:
              - strong [ref=e98]: Thứ 4
              - text: 07-10
              - button "Thêm lịch rảnh Thứ 4" [ref=e99] [cursor=pointer]
            - generic [ref=e101]:
              - strong [ref=e102]: Thứ 5
              - text: 08-10
              - button "Thêm lịch rảnh Thứ 5" [ref=e103] [cursor=pointer]
            - generic [ref=e105]:
              - strong [ref=e106]: Thứ 6
              - text: 09-10
              - button "Thêm lịch rảnh Thứ 6" [ref=e107] [cursor=pointer]
            - generic [ref=e109]:
              - strong [ref=e110]: Thứ 7
              - text: 10-10
              - button "Thêm lịch rảnh Thứ 7" [ref=e111] [cursor=pointer]
            - generic [ref=e113]:
              - strong [ref=e114]: CN
              - text: 11-10
              - button "Thêm lịch rảnh CN" [ref=e115] [cursor=pointer]
            - generic [ref=e117]:
              - generic [ref=e119]:
                - generic [ref=e120]: 06:00
                - button "Mở chi tiết 06:00" [ref=e121] [cursor=pointer]
              - generic [ref=e124]:
                - generic [ref=e125]: 07:00
                - button "Mở chi tiết 07:00" [ref=e126] [cursor=pointer]
              - generic [ref=e129]:
                - generic [ref=e130]: 08:00
                - button "Mở chi tiết 08:00" [ref=e131] [cursor=pointer]
              - generic [ref=e134]:
                - generic [ref=e135]: 09:00
                - button "Mở chi tiết 09:00" [ref=e136] [cursor=pointer]
              - generic [ref=e139]:
                - generic [ref=e140]: 10:00
                - button "Mở chi tiết 10:00" [ref=e141] [cursor=pointer]
              - generic [ref=e144]:
                - generic [ref=e145]: 11:00
                - button "Mở chi tiết 11:00" [ref=e146] [cursor=pointer]
              - generic [ref=e149]:
                - generic [ref=e150]: 12:00
                - button "Mở chi tiết 12:00" [ref=e151] [cursor=pointer]
              - generic [ref=e154]:
                - generic [ref=e155]: 13:00
                - button "Mở chi tiết 13:00" [ref=e156] [cursor=pointer]
              - generic [ref=e159]:
                - generic [ref=e160]: 14:00
                - button "Mở chi tiết 14:00" [ref=e161] [cursor=pointer]
              - generic [ref=e164]:
                - generic [ref=e165]: 15:00
                - button "Mở chi tiết 15:00" [ref=e166] [cursor=pointer]
              - generic [ref=e169]:
                - generic [ref=e170]: 16:00
                - button "Mở chi tiết 16:00" [ref=e171] [cursor=pointer]
              - generic [ref=e174]:
                - generic [ref=e175]: 17:00
                - button "Mở chi tiết 17:00" [ref=e176] [cursor=pointer]
              - generic [ref=e179]:
                - generic [ref=e180]: 18:00
                - button "Mở chi tiết 18:00" [ref=e181] [cursor=pointer]
              - generic [ref=e184]:
                - generic [ref=e185]: 19:00
                - button "Mở chi tiết 19:00" [ref=e186] [cursor=pointer]
              - generic [ref=e189]:
                - generic [ref=e190]: 20:00
                - button "Mở chi tiết 20:00" [ref=e191] [cursor=pointer]
              - generic [ref=e194]:
                - generic [ref=e195]: 21:00
                - button "Mở chi tiết 21:00" [ref=e196] [cursor=pointer]
              - generic [ref=e199]:
                - generic [ref=e200]: 22:00
                - button "Mở chi tiết 22:00" [ref=e201] [cursor=pointer]
              - generic [ref=e204]:
                - generic [ref=e205]: 23:00
                - button "Mở chi tiết 23:00" [ref=e206] [cursor=pointer]
              - generic [ref=e208]: 24:00
            - generic [ref=e210]:
              - button "Toán N.M.A 2026-10-06 07:00–07:45" [ref=e212] [cursor=pointer]:
                - generic [ref=e213]: 07:00
                - strong [ref=e215]: Toán
                - generic [ref=e216]: 07:45
              - generic [ref=e217]:
                - button "Lịch rảnh 2026-10-06 18:00–21:00" [ref=e218]:
                  - generic [ref=e219]: 18:00
                  - strong [ref=e221]: Lịch rảnh
                  - generic [ref=e222]: 21:00
                - button "Xóa lịch rảnh 2026-10-06 18:00" [ref=e223] [cursor=pointer]
            - button "Toán L.A 2026-10-07 14:30–15:15" [ref=e229] [cursor=pointer]:
              - generic [ref=e230]: 14:30
              - strong [ref=e232]: Toán
              - generic [ref=e233]: 15:15
            - generic [ref=e234]:
              - button "Tiếng Anh P.K 2026-10-08 08:30–09:15" [ref=e236] [cursor=pointer]:
                - generic [ref=e237]: 08:30
                - strong [ref=e239]: Tiếng Anh
                - generic [ref=e240]: 09:15
              - generic [ref=e241]:
                - button "Lịch rảnh 2026-10-08 18:00–21:00" [ref=e242]:
                  - generic [ref=e243]: 18:00
                  - strong [ref=e245]: Lịch rảnh
                  - generic [ref=e246]: 21:00
                - button "Xóa lịch rảnh 2026-10-08 18:00" [ref=e247] [cursor=pointer]
            - generic [ref=e251]:
              - button "Vật lý H.N 2026-10-09 13:00–13:45" [ref=e253] [cursor=pointer]:
                - generic [ref=e254]: 13:00
                - strong [ref=e256]: Vật lý
                - generic [ref=e257]: 13:45
              - generic [ref=e258]:
                - button "Lịch rảnh 2026-10-09 18:00–21:00" [ref=e259]:
                  - generic [ref=e260]: 18:00
                  - strong [ref=e262]: Lịch rảnh
                  - generic [ref=e263]: 21:00
                - button "Xóa lịch rảnh 2026-10-09 18:00" [ref=e264] [cursor=pointer]
            - generic [ref=e268]:
              - generic [ref=e269]:
                - button "Lịch rảnh 2026-10-10 09:00–12:00" [ref=e270]:
                  - generic [ref=e271]: 09:00
                  - strong [ref=e273]: Lịch rảnh
                  - generic [ref=e274]: 12:00
                - button "Xóa lịch rảnh 2026-10-10 09:00" [ref=e275] [cursor=pointer]
              - button "Tiếng Anh M.K 2026-10-10 16:45–17:30" [ref=e280] [cursor=pointer]:
                - generic [ref=e281]: 16:45
                - strong [ref=e283]: Tiếng Anh
                - generic [ref=e284]: 17:30
        - group [ref=e286]:
          - generic "An toàn buổi dạy · Bản demo" [ref=e287] [cursor=pointer]
          - region "Khiên an toàn gia sư" [ref=e291]:
            - generic [ref=e293]:
              - heading "Khiên An Toàn Gia Sư (Tutor Safety Shield)" [level=2] [ref=e294]
              - paragraph [ref=e298]: Ghi nhận Check-in/out và cảnh báo trong bản demo. Giữ SOS 3 giây; không gửi GPS, SMS hoặc gọi tự động.
            - generic [ref=e299]:
              - article [ref=e300]:
                - generic [ref=e301]:
                  - generic [ref=e302]: Toán · N.M.A
                  - generic [ref=e303]:
                    - generic [ref=e304]: Thứ 3, 06/10 (07:00 – 07:45)
                    - generic [ref=e308]: Địa điểm minh họa
                - generic [ref=e312]:
                  - button "Bắt đầu di chuyển" [ref=e313] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e316] [cursor=pointer]
                  - button "Check-out ra về" [ref=e320] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e323] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e330] [cursor=pointer]
              - article [ref=e336]:
                - generic [ref=e337]:
                  - generic [ref=e338]: Tiếng Anh · P.K
                  - generic [ref=e339]:
                    - generic [ref=e340]: Thứ 5, 08/10 (08:30 – 09:15)
                    - generic [ref=e344]: Địa điểm minh họa
                - generic [ref=e348]:
                  - button "Bắt đầu di chuyển" [ref=e349] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e352] [cursor=pointer]
                  - button "Check-out ra về" [ref=e356] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e359] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e366] [cursor=pointer]
              - article [ref=e372]:
                - generic [ref=e373]:
                  - generic [ref=e374]: Toán · L.A
                  - generic [ref=e375]:
                    - generic [ref=e376]: Thứ 4, 07/10 (14:30 – 15:15)
                    - generic [ref=e380]: Địa điểm minh họa
                - generic [ref=e384]:
                  - button "Bắt đầu di chuyển" [ref=e385] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e388] [cursor=pointer]
                  - button "Check-out ra về" [ref=e392] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e395] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e402] [cursor=pointer]
              - article [ref=e408]:
                - generic [ref=e409]:
                  - generic [ref=e410]: Tiếng Anh · M.K
                  - generic [ref=e411]:
                    - generic [ref=e412]: Thứ 7, 10/10 (16:45 – 17:30)
                    - generic [ref=e416]: Địa điểm minh họa
                - generic [ref=e420]:
                  - button "Bắt đầu di chuyển" [ref=e421] [cursor=pointer]
                  - button "Check-in an toàn" [ref=e424] [cursor=pointer]
                  - button "Check-out ra về" [ref=e428] [cursor=pointer]
                  - button "Chia sẻ buổi dạy" [ref=e431] [cursor=pointer]
                  - button "SOS KHẨN CẤP" [ref=e438] [cursor=pointer]
        - paragraph [ref=e444]: Timeline hiển thị 06:00–24:00; lịch rảnh và buổi học dùng ngày cùng giờ bắt đầu và kết thúc. Dữ liệu được mô phỏng trong prototype.
    - contentinfo [ref=e445]:
      - generic [ref=e446]:
        - link "TutorNearMe" [ref=e447] [cursor=pointer]:
          - /url: /tutor/dashboard
        - paragraph [ref=e448]: Nền tảng kết nối học viên và gia sư.
      - navigation "Liên kết hỗ trợ gia sư" [ref=e449]:
        - link "Trợ giúp & an toàn" [ref=e450] [cursor=pointer]:
          - /url: /help
        - link "Hồ sơ gia sư" [ref=e451] [cursor=pointer]:
          - /url: /tutor/profile
        - link "Yêu cầu học" [ref=e452] [cursor=pointer]:
          - /url: /tutor/requests
        - link "Thu nhập" [ref=e453] [cursor=pointer]:
          - /url: /tutor/income
      - generic [ref=e454]: Bản demo giao diện · Dữ liệu lưu trên trình duyệt
  - complementary "Widget nhắn tin nhanh" [ref=e455]:
    - button "Mở cửa sổ trò chuyện" [ref=e456] [cursor=pointer]
```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | import { login, resetDemo } from './demoHelpers.js';
  3  | 
  4  | test.beforeEach(async ({ page }) => resetDemo(page));
  5  | 
  6  | test('SCHED-001 explicit start/end slots cancel and persist independently of profile duration', async ({ page }) => {
  7  |   await login(page, 'giabao', '/tutor/timetable');
  8  |   await expect(page.getByLabel('Thời lượng mỗi buổi')).toHaveCount(0);
  9  |   await page.getByRole('button', { name: 'Thêm lịch rảnh Thứ 2', exact: true }).click();
  10 |   const dialog = page.getByRole('dialog', { name: 'Thêm lịch rảnh' });
  11 |   await dialog.getByLabel('Giờ bắt đầu theo định dạng 24 giờ').fill('08:00');
  12 |   await dialog.getByLabel('Giờ kết thúc theo định dạng 24 giờ').fill('07:00');
  13 |   await dialog.getByRole('button', { name: 'Thêm vào lịch nháp' }).click();
  14 |   await expect(dialog.getByRole('alert')).toContainText('kết thúc sau giờ bắt đầu');
  15 |   await dialog.getByLabel('Giờ kết thúc theo định dạng 24 giờ').fill('09:17');
  16 |   await dialog.getByRole('button', { name: 'Thêm vào lịch nháp' }).click();
  17 |   await expect(page.getByRole('button', { name: /Lịch rảnh 2026-10-05 08:00–09:17/ })).toBeVisible();
  18 |   await page.getByRole('button', { name: 'Hủy thay đổi' }).click();
  19 |   await expect(page.getByRole('button', { name: /Lịch rảnh 2026-10-05 08:00–09:17/ })).toHaveCount(0);
  20 |   await page.getByRole('button', { name: 'Thêm lịch rảnh Thứ 2', exact: true }).click();
  21 |   await page.getByLabel('Giờ bắt đầu theo định dạng 24 giờ').fill('08:00');
  22 |   await page.getByLabel('Giờ kết thúc theo định dạng 24 giờ').fill('09:17');
  23 |   await page.getByRole('button', { name: 'Thêm vào lịch nháp' }).click();
  24 |   await page.getByRole('button', { name: 'Lưu lịch', exact: true }).click();
  25 |   await expect(page.getByRole('status').filter({ hasText: 'Đã lưu lịch rảnh' })).toBeVisible();
  26 |   await page.reload();
  27 |   await expect(page.getByRole('button', { name: /Lịch rảnh 2026-10-05 08:00–09:17/ })).toBeVisible();
  28 | });
  29 | 
  30 | test('SCHED-002 conflict with a booked lesson is rejected while retaining the draft dialog', async ({ page }) => {
  31 |   await login(page, 'giabao', '/tutor/timetable');
  32 |   await page.getByRole('button', { name: 'Thêm lịch rảnh Thứ 3', exact: true }).click();
  33 |   await page.getByLabel('Giờ bắt đầu theo định dạng 24 giờ').fill('07:00');
  34 |   await page.getByLabel('Giờ kết thúc theo định dạng 24 giờ').fill('07:45');
  35 |   await page.getByRole('button', { name: 'Thêm vào lịch nháp' }).click();
  36 |   await expect(page.getByRole('dialog', { name: 'Thêm lịch rảnh' })).toBeVisible();
  37 |   await expect(page.getByRole('alert')).toContainText('trùng lịch');
  38 |   await page.keyboard.press('Escape');
  39 |   await expect(page.getByRole('dialog')).toHaveCount(0);
  40 | });
  41 | 
  42 | test('SCHED-004 expanding 06:00 slot renders 06:00, collapse button, and 06:05 without overlap matching 07:00 layout', async ({ page }) => {
  43 |   await login(page, 'giabao', '/tutor/timetable');
  44 |   const scrollRegion = page.locator('.weekly-timeline-scroll');
  45 |   await scrollRegion.scrollIntoViewIfNeeded();
  46 | 
  47 |   const expandBtn = page.getByRole('button', { name: 'Mở chi tiết 06:00' });
  48 |   await expect(expandBtn).toBeVisible();
> 49 |   await expandBtn.click();
     |                   ^ Error: locator.click: Test timeout of 60000ms exceeded.
  50 | 
  51 |   const box600 = await page.locator('.weekly-timeline-axis-main span').first().boundingBox();
  52 |   const boxBtn = await page.locator('.weekly-timeline-axis-main button').first().boundingBox();
  53 |   const box605 = await page.locator('.weekly-timeline-minor-label').first().boundingBox();
  54 | 
  55 |   // Text 06:00 is on the left of collapse button [-] (identical to 07:00 [-])
  56 |   expect(box600.x + box600.width).toBeLessThan(boxBtn.x + 5);
  57 |   // Vertical gap between button bottom and 06:05 top is non-negative (no overlap)
  58 |   expect(box605.y - (boxBtn.y + boxBtn.height)).toBeGreaterThanOrEqual(0);
  59 | 
  60 |   // Scroll down and verify corner stays clean
  61 |   await scrollRegion.evaluate((el) => { el.scrollTop = 100; });
  62 |   await page.waitForTimeout(200);
  63 |   await expect(page.locator('.weekly-timeline.is-scrolled')).toBeVisible();
  64 | 
  65 |   // Scroll back to top and collapse
  66 |   await scrollRegion.evaluate((el) => { el.scrollTop = 0; });
  67 |   await page.waitForTimeout(200);
  68 |   const collapseBtn = page.getByRole('button', { name: 'Thu gọn 06:00' });
  69 |   await expect(collapseBtn).toBeVisible();
  70 |   await collapseBtn.click();
  71 |   await expect(expandBtn).toBeVisible();
  72 | });
  73 | 
```