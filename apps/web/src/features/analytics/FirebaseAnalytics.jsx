import { useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { allowed, firebaseConfig, publicScreen, savePreference, stagingEventsEnabled, subscribe } from './measurement.js';

const config = firebaseConfig(import.meta.env);

export function AnalyticsPreference() {
  const enabled = useSyncExternalStore(subscribe, allowed);
  const [failed, setFailed] = useState(false);
  if (!config) return null;
  return (
    <section className="lgc-banner is-info" aria-label="Cookie phân tích">
      <label className="lgc-banner__message lgc-banner__checkbox">
        <input type="checkbox" checked={enabled} aria-describedby="analytics-description"
          onChange={event => setFailed(!savePreference(event.target.checked))} />
        <span>Cho phép dùng cookie phân tích trên trình duyệt này</span>
      </label>
      <p id="analytics-description" className="lgc-banner__detail">
        {stagingEventsEnabled()
          ? 'Bản kiểm thử thống kê lượt xem và số lần đăng ký, đăng nhập, tìm gia sư, đăng lớp, ứng tuyển và chốt lớp. Các sự kiện chỉ gửi tên thao tác về hệ thống phân tích thử nghiệm.'
          : 'TutorNearMe dùng Google Analytics cho Firebase để thống kê lượt xem trang chủ, trang giới thiệu và trợ giúp.'}
        Bạn có thể tắt tùy chọn này bất cứ lúc nào mà vẫn sử dụng đầy đủ dịch vụ.
      </p>
      {failed && <p role="alert">Không lưu được lựa chọn. Vui lòng kiểm tra cài đặt lưu trữ của trình duyệt.</p>}
    </section>
  );
}

export function FirebaseAnalytics() {
  const screen = publicScreen(useLocation());
  const enabled = useSyncExternalStore(subscribe, allowed);
  if (!config || !enabled || !screen) return null;
  // Keep automatic SDK listeners away from the app's forms, history and URL.
  // Navigating away or withdrawing consent destroys the entire SDK context.
  return <iframe key={screen} hidden title="Thống kê lượt xem" referrerPolicy="no-referrer"
    data-screen={screen} data-firebase={JSON.stringify(config)}
    src="/analytics-frame.html" />;
}
