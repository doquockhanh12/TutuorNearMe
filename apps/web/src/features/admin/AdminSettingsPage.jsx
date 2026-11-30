import { useEffect, useState } from 'react';
import { DollarSign, RefreshCw, Save, ShieldAlert } from 'lucide-react';
import { apiClient } from '../../api/client.js';
import { isApiMode } from '../../api/mode.js';

const endpoint = '/api/super-admin/settings';

function settingsFrom(response) {
  const settings = response.data;
  if (!response.ok || !Number.isInteger(settings?.platformFeeBps) ||
      settings.platformFeeBps < 0 || settings.platformFeeBps > 10000 ||
      typeof settings.revision !== 'string' || !settings.revision) return null;
  return settings;
}

export function AdminSettingsContent() {
  const [settings, setSettings] = useState(null);
  const [fee, setFee] = useState('');
  const [reason, setReason] = useState('');
  const [loadVersion, setLoadVersion] = useState(0);
  const [loading, setLoading] = useState(isApiMode);
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!isApiMode()) return;
    const request = new AbortController();
    apiClient(endpoint, { signal: request.signal }).then(response => {
      if (request.signal.aborted) return;
      const value = settingsFrom(response);
      setSettings(value);
      setLoading(false);
      if (!value) {
        setError('Không thể tải cấu hình hệ thống. Hãy thử lại.');
        return;
      }
      setFee(String(value.platformFeeBps / 100));
      setStale(false);
    });
    return () => request.abort();
  }, [loadVersion]);

  function reload() {
    setLoading(true);
    setError('');
    setNotice('');
    setLoadVersion(value => value + 1);
  }

  async function submit(event) {
    event.preventDefault();
    if (!settings || loading || saving || stale) return;
    const decimal = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(fee.trim());
    const platformFeeBps = decimal ? Number(decimal[1]) * 100 + Number((decimal[2] ?? '').padEnd(2, '0')) : NaN;
    const explanation = reason.trim();
    setNotice('');
    if (!Number.isInteger(platformFeeBps) || platformFeeBps > 10000 || explanation.length < 10 || explanation.length > 500) {
      setError('Nhập phí từ 0 đến 100% với tối đa hai chữ số thập phân và lý do từ 10 đến 500 ký tự.');
      return;
    }

    setSaving(true);
    setError('');
    const response = await apiClient(endpoint, {
      method: 'PATCH',
      body: { platformFeeBps, revision: settings.revision, reason: explanation },
    });
    setSaving(false);
    const value = settingsFrom(response);
    if (!value) {
      if (response.status === 409) {
        setStale(true);
        setError('Cấu hình đã thay đổi. Hãy tải lại cấu hình trước khi lưu.');
      } else {
        setError('Chưa xác nhận được thay đổi. Hãy tải lại cấu hình để kiểm tra giá trị hiện tại.');
      }
      return;
    }
    setSettings(value);
    setFee(String(value.platformFeeBps / 100));
    setReason('');
    setNotice('Đã lưu cấu hình');
  }

  return <>
    <div className="sa-panel-heading">
      <div>
        <h2 id="settings-heading"><DollarSign size={20} aria-hidden="true" /> Phí nền tảng tiêu chuẩn</h2>
        <p>Biểu phí mới áp dụng khi chốt điều kiện thương mại mới. Lớp đã chốt giữ mức phí trong hợp đồng.</p>
      </div>
      {isApiMode() && <button type="button" className="sa-refresh" onClick={reload} disabled={loading || saving}>
        <RefreshCw size={17} aria-hidden="true" /> Tải lại cấu hình
      </button>}
    </div>
    {!isApiMode() && <p role="status">Cần kết nối API để đọc hoặc cập nhật cấu hình.</p>}
    {loading && <p role="status">Đang tải cấu hình…</p>}
    {error && <p className="sa-alert sa-alert--error" role="alert">{error}</p>}
    {notice && <p className="sa-alert sa-alert--success" role="status">{notice}</p>}
    {settings && <form className="sa-register" onSubmit={submit}>
      <p className="sa-setting-current">Mức phí hiện tại <strong>{(settings.platformFeeBps / 100).toLocaleString('vi-VN')}%</strong></p>
      <div className="sa-register-grid">
        <label>Phí nền tảng (%)
          <input type="number" min="0" max="100" step="0.01" required disabled={loading || saving}
            value={fee} onChange={event => setFee(event.target.value)} />
        </label>
        <label>Lý do thay đổi
          <textarea rows={2} minLength={10} maxLength={500} required disabled={loading || saving}
            value={reason} onChange={event => setReason(event.target.value)} />
        </label>
      </div>
      <div className="sa-register-footer">
        <button className="sa-primary" type="submit" disabled={loading || saving || stale}>
          <Save size={17} aria-hidden="true" /> {saving ? 'Đang lưu…' : 'Lưu cấu hình'}
        </button>
      </div>
    </form>}
    <section className="sa-policy" aria-labelledby="account-safety-heading">
      <div className="sa-panel-heading"><div>
        <h2 id="account-safety-heading"><ShieldAlert size={20} aria-hidden="true" /> Cảnh cáo và an toàn tài khoản</h2>
        <p>Chính sách hiện hành chỉ cho xem tại đây. Thay đổi ngưỡng cần được phê duyệt.</p>
      </div></div>
      <ul>
        <li>Đi trễ của Tutor. Cảnh cáo khi có ít nhất 3 buổi vi phạm trong 5 ngày cùng lớp. Thêm cảnh cáo cuối lớp nếu số buổi trễ vượt 30% số buổi đủ điều kiện đánh giá.</li>
        <li>Vi phạm vắng mặt. Cảnh cáo ở lần 3. Quyết định khóa xét khi có từ 5 buổi báo muộn không được đồng ý hoặc vắng không báo trước đã xác minh trong cùng lớp.</li>
        <li>Hủy ngang. Cảnh cáo ở lần 5 và quyết định khóa ở lần 6 trong cửa sổ một tháng, sau khi xét miễn trừ.</li>
      </ul>
    </section>
  </>;
}
