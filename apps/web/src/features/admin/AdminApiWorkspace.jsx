import { useEffect, useRef, useState } from 'react';
import FinanceDisputesPanel from './FinanceDisputesPanel.jsx';
import AdminIdentityReviewPage from './AdminIdentityReviewPage.jsx';
import AdminShell from './AdminShell.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { apiClient } from '../../api/client.js';

const screens = {
  dashboard: { title: 'Tổng quan', path: 'dashboard', icon: 'chart_analytics' },
  users: { title: 'Người dùng', path: 'users', icon: 'learner_profile', columns: ['full_name', 'role', 'status', 'identity_verification_status'], statuses: ['active', 'suspended', 'disabled', 'deactivated'], search: true },
  tutors: { title: 'Gia sư', path: 'tutors', icon: 'tutor_profile', columns: ['name', 'university', 'moderation_status', 'identity_verification_status'], statuses: ['pending', 'approved', 'rejected'], search: true },
  reports: { title: 'Báo cáo & sự cố', path: 'reports', icon: 'report_issue', columns: ['code', 'category', 'priority', 'status', 'created_at'], statuses: ['new', 'in_progress', 'resolved', 'dismissed'], search: true },
  finance: { title: 'Tài chính', path: 'finance', icon: 'earnings_wallet' },
  classes: { title: 'Lớp học', path: 'classes', icon: 'my_classes', columns: ['title', 'status', 'moderation_status', 'created_at'] },
  reviews: { title: 'Đánh giá', path: 'reviews', icon: 'completion_review', columns: ['rating', 'comment', 'moderation_status', 'created_at'] },
  appeals: { title: 'Kháng cáo', path: 'appeals', icon: 'user_appeal', columns: ['reason', 'status', 'created_at'] },
  logs: { title: 'Nhật ký', path: 'audit', icon: 'checklist', columns: ['action', 'reason', 'created_at'] },
  subjects: { title: 'Môn học', icon: 'graduation_books', blocked: 'Danh mục dùng API Catalog hiện hữu. Thay đổi danh mục quản trị chưa có contract được duyệt.' },
  settings: { title: 'Cài đặt', icon: 'profile_settings', blocked: 'Thay đổi chính sách vận hành cần contract quản trị được duyệt. Không có thay đổi nào được gửi lên máy chủ.' },
};

const labels = {
  name: 'Họ tên', full_name: 'Họ tên', role: 'Vai trò', status: 'Trạng thái', identity_verification_status: 'Danh tính',
  university: 'Trường', moderation_status: 'Xét duyệt', document_type: 'Loại giấy tờ', verification_status: 'Xác minh', uploaded_at: 'Ngày gửi',
  code: 'Mã hồ sơ', category: 'Loại', priority: 'Ưu tiên', created_at: 'Ngày tạo', transaction_type: 'Loại giao dịch', currency: 'Tiền tệ',
  posted_at: 'Ngày ghi sổ', total_amount_minor: 'Giá trị', amount_minor: 'Số tiền', requested_at: 'Ngày yêu cầu', title: 'Tiêu đề', rating: 'Điểm', comment: 'Nội dung', reason: 'Lý do',
  learners: 'Học viên', tutors: 'Gia sư', active: 'Đang hoạt động', suspended: 'Tạm khóa', pending_tutors: 'Gia sư chờ duyệt', pending_identity: 'Giấy tờ chờ xử lý',
  open_reports: 'Báo cáo đang mở', requests: 'Yêu cầu học', classes: 'Lớp học', lessons: 'Buổi học',
};

const values = {
  learner: 'Học viên/Phụ huynh', tutor: 'Gia sư', active: 'Hoạt động', suspended: 'Tạm khóa', disabled: 'Vô hiệu hóa', deactivated: 'Ngừng hoạt động',
  pending: 'Chờ xử lý', approved: 'Đã duyệt', rejected: 'Từ chối', verified: 'Đã xác minh', unverified: 'Chưa xác minh', superseded: 'Đã thay thế',
  new: 'Mới', in_progress: 'Đang xử lý', resolved: 'Đã giải quyết', dismissed: 'Đã đóng', posted: 'Đã ghi sổ', voided: 'Đã hủy',
  user_available: 'Số dư khả dụng', escrow_liability: 'Nghĩa vụ escrow', payout_pending: 'Chờ chi trả', platform_revenue: 'Doanh thu nền tảng', payment_clearing: 'Đối ứng thanh toán',
};

const text = value => value == null ? 'Chưa có' : Object.hasOwn(values, value) ? values[value] : String(value);

const money = value => {
  try {
    return `${BigInt(value).toLocaleString('vi-VN')} VND`;
  } catch {
    return 'Chưa xác định';
  }
};

const errorText = r => `${r.status === 403 ? 'Tài khoản không có quyền thực hiện thao tác này.' : r.status === 409 ? 'Hồ sơ đã thay đổi. Hãy tải lại trước khi tiếp tục.' : r.status === 400 || r.status === 422 ? 'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.' : r.status === 401 ? 'Phiên đăng nhập không còn hiệu lực.' : r.code === 'KYC_PROVIDER_EVIDENCE_REQUIRED' ? 'Chưa đủ cơ sở xác minh danh tính từ nhà cung cấp.' : 'Dịch vụ quản trị chưa sẵn sàng. Vui lòng thử lại hoặc liên hệ hỗ trợ.'}${r.requestId ? ` Mã yêu cầu: ${r.requestId}` : ''}`;

export default function AdminApiWorkspace({ kind, embedded = false }) {
  return kind === 'identity' ? <AdminIdentityReviewPage /> : <AdminApiWorkspaceContent kind={kind} embedded={embedded} />;
}

function AdminApiWorkspaceContent({ kind, embedded = false }) {
  const screen = screens[kind];
  const [tab, setTab] = useState('summary');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);
  const [detail, setDetail] = useState(null);
  const [history, setHistory] = useState(null);
  const [decision, setDecision] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef(null);
  const detailRequest = useRef(0);

  const finance = kind === 'finance';
  const path = finance && tab !== 'summary' ? `finance/${tab}` : screen.path;
  const statuses = finance ? (tab === 'transactions' ? ['pending', 'posted', 'voided'] : tab === 'escrows' ? ['pending_funding', 'held', 'partially_settled', 'settled', 'refunded', 'cancelled'] : tab === 'payouts' ? ['pending', 'approved', 'processing', 'paid', 'rejected', 'failed'] : null) : screen.statuses;
  const columns = finance ? (tab === 'transactions' ? ['transaction_type', 'currency', 'status', 'posted_at'] : tab === 'escrows' ? ['status', 'currency', 'total_amount_minor', 'created_at'] : ['status', 'currency', 'amount_minor', 'requested_at']) : screen.columns;

  useEffect(() => {
    if (screen.blocked) return;
    let active = true;
    detailRequest.current++;
    setLoading(true);
    setError('');
    setResult(null);
    setDetail(null);
    setHistory(null);
    setDecision(null);
    const params = kind === 'dashboard' || (finance && tab === 'summary') ? '' : `?${new URLSearchParams({ page, limit: 20, ...(query ? { search: query } : {}), ...(filter ? { status: filter } : {}) })}`;
    apiClient(`/api/admin/${path}${params}`).then(r => {
      if (!active) return;
      if (r.ok) setResult(r.data);
      else setError(errorText(r));
      setLoading(false);
    });
    return () => { active = false; };
  }, [path, page, query, filter, version, kind]);

  const open = async (row) => {
    const request = ++detailRequest.current;
    setError('');
    setDetail(null);
    setHistory(null);
    const r = await apiClient(`/api/admin/${path}/${row.id}`);
    if (request !== detailRequest.current) return;
    if (r.ok) setDetail(r.data);
    else setError(errorText(r));
  };

  const showHistory = async (nextPage = 1) => {
    const request = detailRequest.current;
    const suffix = finance ? 'entries' : 'history';
    const r = await apiClient(`/api/admin/${path}/${detail.id}/${suffix}?page=${nextPage}&limit=20`);
    if (request !== detailRequest.current) return;
    if (r.ok) setHistory(r.data);
    else setError(errorText(r));
  };

  const choose = (row, status, scope = kind) => {
    setDecision({ row, status, scope });
    setReason('');
    operation.current = null;
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy || reason.trim().length < 10) return;
    setBusy(true);
    setError('');
    const scope = decision.scope;
    const payload = {
      reason: reason.trim(),
      ...(['users', 'tutors'].includes(scope) ? { status: decision.status } : scope === 'reports' ? { status: decision.status, expectedStatus: decision.row.status } : {})
    };
    const key = JSON.stringify([scope, decision.row.id, payload]);
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() };
    const suffix = scope === 'tutors' ? 'moderation' : 'status';
    const r = await apiClient(`/api/admin/${scope}/${decision.row.id}/${suffix}`, {
      method: 'PATCH',
      body: { ...payload, operationId: operation.current.id }
    });
    if (r.ok) {
      setDecision(null);
      operation.current = null;
      setVersion(v => v + 1);
    } else {
      setError(errorText(r));
    }
    setBusy(false);
  };

  const content = (
    <div className={finance ? 'admin-finance-api' : undefined}>
      {!embedded && (
        <div className="admin-page-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            {screen.icon && (
              <div className="admin-header-icon-box" style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--brand-tint, #FFF2EE)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <TNMIcon name={screen.icon} size={32} />
              </div>
            )}
            <div>
              <h1>{screen.title}</h1>
              <p>Dữ liệu được cung cấp bởi máy chủ. Thao tác chỉ hoàn tất sau khi máy chủ xác nhận.</p>
            </div>
          </div>
        </div>
      )}

      {finance && <FinanceDisputesPanel onResolved={() => setVersion(v => v + 1)} />}

      {screen.blocked ? (
        <p role="status">{screen.blocked}</p>
      ) : (
        <>
          {finance && (
            <div className="admin-section__filter" style={{ flexWrap: 'wrap', gap: '8px', padding: '12px 16px' }}>
              {[['summary', 'Tổng quan'], ['transactions', 'Giao dịch'], ['escrows', 'Escrow'], ['payouts', 'Chi trả']].map(([key, label]) => (
                <Button key={key} variant={tab === key ? 'primary' : 'secondary'} size="sm" onClick={() => { setTab(key); setPage(1); setFilter(''); }}>
                  {label}
                </Button>
              ))}
              <p style={{ margin: 0, alignSelf: 'center', color: '#64748B', fontSize: '0.85rem' }}>
                Nạp tiền PayOS (khi bật), ký quỹ escrow và phân xử tranh chấp đã hoạt động qua máy chủ; chi trả ngân hàng tự động bên ngoài chưa mở.
              </p>
            </div>
          )}

            {(screen.search || statuses) && (
              <form className="admin-section__filter" onSubmit={e => { e.preventDefault(); setQuery(search.trim()); setPage(1); }}>
                {screen.search && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    Tìm kiếm <input className="admin-input" value={search} maxLength={100} onChange={e => setSearch(e.target.value)} />
                  </label>
                )}
                {statuses && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    Trạng thái
                    <select className="admin-select" value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }}>
                      <option value="">Tất cả</option>
                      {statuses.map(s => <option key={s} value={s}>{text(s)}</option>)}
                    </select>
                  </label>
                )}
                {screen.search && <Button type="submit" size="sm">Tìm kiếm</Button>}
              </form>
            )}

            {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
            <div style={{ marginBlock: '8px' }}>
              <Button disabled={loading} size="sm" variant="secondary" onClick={() => setVersion(v => v + 1)}>Tải lại</Button>
            </div>
            {loading && <p role="status">Đang tải dữ liệu…</p>}

            {result && kind === 'dashboard' && (
              <>
                <div className="admin-summary" style={{ marginBlock: '16px' }}>
                  {Object.entries(result.counts).map(([key, value]) => (
                    <div key={key} className="stat-item">
                      <div className="stat-item__top">
                        <span className="stat-item__label">{labels[key] || key}</span>
                      </div>
                      <strong>{value}</strong>
                    </div>
                  ))}
                </div>
                <h2>Đăng ký theo tháng</h2>
                <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Đăng ký theo tháng">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Tháng</th>
                        <th>Học viên</th>
                        <th>Gia sư</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.months.map(m => (
                        <tr key={m.month}>
                          <td>{m.month}</td>
                          <td>{m.learners}</td>
                          <td>{m.tutors}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {result && finance && tab === 'summary' && (
              <div style={{ marginBlock: '16px', background: '#FFF', padding: '1.25rem', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
                <h2 style={{ fontSize: '1.1rem', marginBottom: '12px' }}>Số dư theo sổ cái đã ghi nhận</h2>
                {result.balances.map(b => (
                  <p key={`${b.account_type}:${b.currency}`} style={{ margin: '6px 0', fontSize: '0.9rem' }}>
                    <strong>{text(b.account_type)} ({b.currency}):</strong> {b.currency === 'VND' ? money(b.balance_minor) : b.balance_minor}
                  </p>
                ))}
                {result.balances.length === 0 && <p style={{ color: '#64748B' }}>Chưa có tài khoản tài chính.</p>}
                <p style={{ marginTop: '12px', color: '#64748B', fontSize: '0.85rem' }}>
                  Giao dịch ghi sổ mất cân bằng: {result.reconciliation.unbalanced_posted}. Giao dịch thiếu bút toán đối ứng: {result.reconciliation.empty_posted}.
                </p>
              </div>
            )}

            {result?.data && (
              <>
                <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng dữ liệu API">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Mã hồ sơ</th>
                        {columns.map(c => <th key={c}>{labels[c] || c}</th>)}
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.data.map(row => {
                        const account = row.users_tutor_profiles_user_idTousers;
                        const view = { ...row, name: account?.display_name || account?.full_name, identity_verification_status: row.identity_verification_status || account?.identity_verification_status };
                        return (
                          <tr key={row.id}>
                            <td><strong>{row.id}</strong></td>
                            {columns.map(c => <td key={c}>{c.endsWith('_minor') && row.currency === 'VND' ? money(view[c]) : text(view[c])}</td>)}
                            <td>
                              <div className="admin-row-actions">
                                {(['users', 'tutors', 'reports'].includes(kind) || (finance && tab === 'transactions')) && (
                                  <Button size="sm" variant="secondary" onClick={() => open(row)}>Xem</Button>
                                )}
                                {kind === 'users' && ['active', 'suspended'].includes(row.status) && (
                                  <Button size="sm" variant={row.status === 'active' ? 'danger' : 'primary'} onClick={() => choose(row, row.status === 'active' ? 'suspended' : 'active')}>
                                    {row.status === 'active' ? 'Tạm khóa' : 'Mở khóa'}
                                  </Button>
                                )}
                                {kind === 'tutors' && row.moderation_status === 'pending' && (
                                  <>
                                    <Button size="sm" variant="primary" disabled={account?.status !== 'active' || account?.identity_verification_status !== 'verified'} onClick={() => choose(row, 'approved')}>
                                      Phê duyệt
                                    </Button>
                                    <Button size="sm" variant="danger" onClick={() => choose(row, 'rejected')}>Từ chối</Button>
                                  </>
                                )}
                                {kind === 'tutors' && ['active', 'suspended'].includes(account?.status) && (
                                  <Button size="sm" variant="secondary" onClick={() => choose({ id: row.user_id }, account.status === 'active' ? 'suspended' : 'active', 'users')}>
                                    {account.status === 'active' ? 'Tạm khóa tài khoản' : 'Mở khóa tài khoản'}
                                  </Button>
                                )}
                                {kind === 'reports' && ['new', 'in_progress'].includes(row.status) && (
                                  <>
                                    {row.status === 'new' && <Button size="sm" onClick={() => choose(row, 'in_progress')}>Nhận xử lý</Button>}
                                    <Button size="sm" variant="primary" onClick={() => choose(row, 'resolved')}>Giải quyết</Button>
                                    <Button size="sm" variant="secondary" onClick={() => choose(row, 'dismissed')}>Đóng báo cáo</Button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {!result.data.length && (
                  <div className="admin-empty-wrap admin-table__empty" style={{ textAlign: 'center', padding: '2rem' }}>
                    <TNMIcon name="empty_search" size={48} />
                    <p style={{ marginTop: '0.75rem', color: '#64748B' }}>Không có hồ sơ phù hợp.</p>
                  </div>
                )}
                <div className="admin-section__filter" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px' }}>
                  <Button size="sm" variant="secondary" disabled={page === 1 || loading} onClick={() => setPage(p => p - 1)}>Trang trước</Button>
                  <span style={{ fontSize: '0.875rem', color: '#64748B', fontWeight: 600 }}>Trang {result.meta.page}</span>
                  <Button size="sm" variant="secondary" disabled={!result.meta.hasMore || loading} onClick={() => setPage(p => p + 1)}>Trang sau</Button>
                </div>
              </>
            )}

            {detail && (
              <section className="admin-section" style={{ marginBlock: '18px', padding: '18px' }}>
                <h2 style={{ fontSize: '1.1rem', marginBottom: '14px' }}>Chi tiết hồ sơ</h2>
                <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '16px' }}>
                  {Object.entries(detail).filter(([, v]) => v == null || typeof v !== 'object').map(([key, value]) => (
                    <div key={key} style={{ padding: '8px 12px', background: '#F8FAFC', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
                      <dt style={{ fontSize: '0.75rem', color: '#64748B', fontWeight: 600 }}>{labels[key] || key}</dt>
                      <dd style={{ margin: '4px 0 0', fontWeight: 600, fontSize: '0.9rem', color: '#0F172A' }}>{text(value)}</dd>
                    </div>
                  ))}
                </dl>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {((['users', 'tutors', 'reports'].includes(kind)) || (finance && tab === 'transactions')) && (
                    <Button size="sm" variant="secondary" onClick={() => showHistory()}>{finance ? 'Xem bút toán' : 'Xem lịch sử thay đổi'}</Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => { detailRequest.current++; setDetail(null); setHistory(null); }}>Đóng chi tiết</Button>
                </div>
                {history && (
                  <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid #E2E8F0' }}>
                    <h3>{finance ? 'Bút toán' : 'Lịch sử thay đổi'}</h3>
                    {history.data.map(h => (
                      <p key={h.id} style={{ fontSize: '0.85rem', color: '#334155', margin: '4px 0' }}>
                        {finance ? `${h.financial_account_id} (${h.financial_accounts.currency}): ${h.amount_minor}` : `${h.created_at}: ${h.action} — ${h.reason || 'Không có lý do'}`}
                      </p>
                    ))}
                    {!history.data.length && <p style={{ color: '#64748B' }}>Chưa có bản ghi.</p>}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '10px' }}>
                      <Button size="sm" variant="secondary" disabled={history.meta.page === 1} onClick={() => showHistory(history.meta.page - 1)}>Trang trước</Button>
                      <span style={{ fontSize: '0.85rem', color: '#64748B' }}>Trang {history.meta.page}</span>
                      <Button size="sm" variant="secondary" disabled={!history.meta.hasMore} onClick={() => showHistory(history.meta.page + 1)}>Trang sau</Button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {decision && (
              <section className="admin-section" aria-labelledby="admin-decision-title" style={{ marginBlock: '18px', padding: '18px' }}>
                <h2 id="admin-decision-title">Xác nhận thao tác: {text(decision.status)}</h2>
                <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '600px' }}>
                  <label className="admin-form-field">
                    Lý do (10–500 ký tự)
                    <textarea
                      className="admin-textarea"
                      rows={4}
                      required
                      minLength={10}
                      maxLength={500}
                      value={reason}
                      onChange={e => setReason(e.target.value)}
                    />
                  </label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Button type="submit" disabled={busy || reason.trim().length < 10}>{busy ? 'Đang xử lý…' : 'Xác nhận'}</Button>
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => setDecision(null)}>Hủy</Button>
                  </div>
                </form>
              </section>
            )}
          </>
        )}
    </div>
  );

  return embedded ? content : <AdminShell title={screen.title}>{content}</AdminShell>;
}
