import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Landmark, Search, ShieldCheck, Wallet } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import AdminShell from './AdminShell.jsx';
import AdminApiWorkspace from './AdminApiWorkspace.jsx';
import { isApiMode } from '../../api/mode.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { selectEscrowFinancials, selectFinancialDisputes, issueCategoryLabels } from '../domain/useAdminDomain.js';
import { formatRecordCount } from './AdminTutorsPage.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

const TABS = ['Tranh chấp tiền', 'Ký quỹ Escrow', 'Nạp / rút tự phục vụ', 'Sổ cái dòng tiền'];
const card = { background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, padding: '1.25rem' };
const cell = { padding: '0.85rem 0.95rem', verticalAlign: 'top' };
const money = value => Number(value || 0).toLocaleString('vi-VN') + ' đ';
const dateText = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('vi-VN') : 'Chưa rõ';
const financialStatus = status => status === 'resolved' ? 'Đã giải quyết'
  : status === 'dismissed' || status === 'rejected' ? 'Đã đóng'
    : status === 'in_progress' ? 'Đang xác minh' : 'Mới tiếp nhận';
const getOwnerName = (domain, accountId) =>
  domain.users?.find(u => u.id === accountId)?.fullName || accountId || 'Chưa rõ tài khoản';

export default function AdminFinancePage() { return isApiMode() ? <AdminApiWorkspace kind="finance" /> : <AdminFinancePageDemo />; }
function AdminFinancePageDemo() {
  const domain = useDemoDomain();
  const { escrowTransactions = [], wallets = {}, payoutRequests = [] } = domain;
  const [activeTab, setActiveTab] = useState('Tranh chấp tiền');
  const [search, setSearch] = useState('');

  const financials = useMemo(() => selectEscrowFinancials({ escrowTransactions }), [escrowTransactions]);
  const disputes = useMemo(() => selectFinancialDisputes(domain), [domain.issues]);
  const openDisputes = disputes.filter(issue => !['resolved', 'dismissed', 'rejected'].includes(issue.status));
  const ledger = useMemo(() => Object.entries(wallets).flatMap(([accountId, wallet]) =>
    (wallet.ledger || []).map(tx => ({ ...tx, accountId })))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))), [wallets]);
  const transfers = useMemo(() => {
    const entries = ledger.filter(tx => tx.type?.startsWith('deposit_') ||
      tx.type === 'wallet_withdrawal' || tx.type === 'payout_hold');
    const coveredPayouts = new Set(entries.map(tx => tx.refId).filter(Boolean));
    const olderRecords = payoutRequests.filter(p => !coveredPayouts.has(p.id))
      .map(p => ({ id: p.id, refId: p.id, type: 'wallet_withdrawal',
        amount: -Number(p.amount || 0), accountId: p.accountId || p.tutorId,
        status: p.status, createdAt: p.processedAt || p.requestedAt,
        description: 'Lịch sử rút DEMO cũ; không chứng minh việc chuyển tiền ngân hàng.' }));
    return [...entries, ...olderRecords].sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }, [ledger, payoutRequests]);
  const matchesSearch = row => !search.trim() || Object.values(row)
    .filter(value => typeof value === 'string' || typeof value === 'number')
    .join(' ').toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi'));
  const shownDisputes = disputes.filter(matchesSearch);
  const shownEscrow = escrowTransactions.filter(matchesSearch);
  const shownTransfers = transfers.filter(matchesSearch);
  const shownLedger = ledger.filter(matchesSearch);

  return (
    <AdminShell title="Tài chính & tranh chấp Escrow">
      <div className="admin-page-container">
        <div className="admin-page-header">
          <div className="admin-page-head__title-group">
            <div className="admin-page-head__avatar-badge">
              <TNMIcon name="escrow_held" size={42} />
            </div>
            <div>
              <h1 className="admin-page-title">Tài chính & tranh chấp Escrow</h1>
              <p className="admin-page-subtitle">
                Người dùng chủ động nạp và rút số dư khả dụng, không cần Admin phê duyệt từng giao dịch.
                Admin chỉ can thiệp với tranh chấp, khiếu nại hoặc nghi vấn tài chính cần xác minh.
              </p>
            </div>
          </div>
        </div>

        <div style={{ ...card, background: '#EFF6FF', marginBottom: 18, display: 'flex', gap: 12 }}>
          <ShieldCheck size={23} color="#1D4ED8" aria-hidden="true"/>
          <div>
            <strong style={{ color: '#1E3A8A' }}>Phân quyền tài chính</strong>
            <p style={{ margin: '6px 0 0', color: '#334155', lineHeight: 1.6 }}>
              Nạp/rút tiền từ ví là thao tác tự phục vụ. Tiền đang giữ trong Escrow không được rút;
              hoàn ký quỹ và giải ngân vẫn theo quy tắc của từng buổi học.
              Bản DEMO chỉ điều chỉnh số dư giả lập, không thực hiện giao dịch ngân hàng thật.
            </p>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 20 }}>
          <section style={card}>
            <div style={{ display: 'flex', gap: 10, color: '#64748B', alignItems: 'center' }}>
              <TNMIcon name="escrow_held" size={28} />
              <span>Escrow đang giữ</span>
            </div>
            <strong style={{ fontSize: '1.5rem', display: 'block', marginTop: 8 }}>{money(financials.held)}</strong>
          </section>
          <section style={card}>
            <div style={{ display: 'flex', gap: 10, color: '#64748B', alignItems: 'center' }}>
              <TNMIcon name="earnings_wallet" size={28} />
              <span>Phí nền tảng đã ghi nhận</span>
            </div>
            <strong style={{ fontSize: '1.5rem', display: 'block', marginTop: 8 }}>{money(financials.revenue)}</strong>
          </section>
          <section style={card}>
            <div style={{ display: 'flex', gap: 10, color: '#64748B', alignItems: 'center' }}>
              <TNMIcon name="finance_dispute" size={28} />
              <span>Tranh chấp tiền cần xử lý</span>
            </div>
            <strong style={{ fontSize: '1.5rem', display: 'block', marginTop: 8 }}>{openDisputes.length} vụ việc</strong>
          </section>
        </div>

        <div style={{ ...card, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 14, justifyContent: 'space-between', marginBottom: 18 }}>
          <div className="admin-tabs" role="tablist" aria-label="Các mục tài chính">
            {TABS.map(tab => (
              <button
                type="button"
                key={tab}
                role="tab"
                aria-selected={activeTab === tab}
                className={'admin-tab-btn ' + (activeTab === tab ? 'is-active' : '')}
                onClick={() => setActiveTab(tab)}
                style={{ marginRight: 6, marginBottom: 5 }}
              >
                {tab}{tab === 'Tranh chấp tiền' && openDisputes.length > 0 ? ' (' + openDisputes.length + ')' : ''}
              </button>
            ))}
          </div>
          <div style={{ position: 'relative', minWidth: 245 }}>
            <Search size={16} style={{ position: 'absolute', top: 12, left: 12, color: '#64748B' }}/>
            <input
              type="search"
              aria-label="Tìm kiếm dữ liệu tài chính"
              value={search}
              placeholder="Mã giao dịch, tài khoản, mô tả..."
              onChange={event => setSearch(event.target.value)}
              style={{ width: '100%', padding: '0.65rem 0.65rem 0.65rem 2.3rem', borderRadius: 8, border: '1px solid #CBD5E1' }}
            />
          </div>
        </div>

        {activeTab === 'Tranh chấp tiền' && (
          <section>
            <p style={{ color: '#475569', lineHeight: 1.6 }}>
              Chỉ những hồ sơ tranh chấp học phí, tiền cọc, hoàn tiền hoặc nạp/rút cần đối chiếu mới được chuyển cho Admin.
              Thao tác kết luận và lưu bằng chứng được thực hiện tại <Link to="/admin/issues">Báo cáo & sự cố</Link>.
            </p>
            <p style={{ color: '#64748B' }}>{formatRecordCount(shownDisputes.length, disputes.length)}</p>
            <div className="admin-table-scroll" style={{ ...card, overflowX: 'auto', padding: 0 }} tabIndex="0" role="region" aria-label="Bảng tranh chấp tiền">
              <table className="admin-table" style={{ width: '100%', minWidth: 650 }}>
                <thead>
                  <tr>
                    <th style={cell}>Mã vụ việc</th>
                    <th style={cell}>Loại tranh chấp</th>
                    <th style={cell}>Mô tả</th>
                    <th style={cell}>Trạng thái</th>
                    <th style={cell}>Xử lý</th>
                  </tr>
                </thead>
                <tbody>
                  {shownDisputes.map(issue => (
                    <tr key={issue.id}>
                      <td style={cell}><strong>{issue.id}</strong><div style={{ color: '#64748B' }}>{dateText(issue.createdAt)}</div></td>
                      <td style={cell}>{issueCategoryLabels[issue.category] || 'Tranh chấp tài chính'}</td>
                      <td style={cell}>{issue.description || issue.title || 'Cần đối chiếu giao dịch'}</td>
                      <td style={cell}><Badge tone={issue.status === 'resolved' ? 'success' : ['dismissed', 'rejected'].includes(issue.status) ? 'neutral' : 'warning'}>{financialStatus(issue.status)}</Badge></td>
                      <td style={cell}><Link to={'/admin/issues?issue=' + encodeURIComponent(issue.id)}>
                        {['resolved', 'dismissed', 'rejected'].includes(issue.status) ? 'Xem kết quả' : 'Xem & xử lý tranh chấp'}</Link></td>
                    </tr>
                  ))}
                  {!shownDisputes.length && (
                    <tr>
                      <td colSpan={5} style={{ ...cell, padding: 30, textAlign: 'center', color: '#64748B' }}>
                        <div className="admin-empty-wrap">
                          <TNMIcon name="empty_wallet" size={48} />
                          <p>Không có tranh chấp tiền phù hợp.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeTab === 'Ký quỹ Escrow' && (
          <section>
            <p style={{ color: '#64748B' }}>{formatRecordCount(shownEscrow.length, escrowTransactions.length)}</p>
            <div className="admin-table-scroll" style={{ ...card, overflowX: 'auto', padding: 0 }} tabIndex="0" role="region" aria-label="Bảng ký quỹ Escrow">
              <table className="admin-table" style={{ width: '100%', minWidth: 720 }}>
                <thead>
                  <tr>
                    <th style={cell}>Mã Escrow</th>
                    <th style={cell}>Lớp / môn</th>
                    <th style={cell}>Học viên</th>
                    <th style={cell}>Gia sư</th>
                    <th style={cell}>Số tiền</th>
                    <th style={cell}>Trạng thái</th>
                    <th style={cell}>Thời gian</th>
                  </tr>
                </thead>
                <tbody>
                  {shownEscrow.map(e => (
                    <tr key={e.id}>
                      <td style={cell}><strong>{e.id}</strong></td>
                      <td style={cell}>{e.subject || 'Buổi học'}</td>
                      <td style={cell}>{getOwnerName(domain, e.learnerId)}</td>
                      <td style={cell}>{getOwnerName(domain, e.tutorId)}</td>
                      <td style={cell}>{money(e.amount)}</td>
                      <td style={cell}><Badge tone={e.status === 'held' ? 'warning' : 'success'}>{
                        e.status === 'held' ? 'Đang giữ' : e.status === 'disbursed' ? 'Đã giải ngân' :
                        e.status === 'partially_refunded' ? 'Hoàn một phần' : 'Đã hoàn'
                      }</Badge></td>
                      <td style={cell}>{dateText(e.heldAt)}</td>
                    </tr>
                  ))}
                  {!shownEscrow.length && (
                    <tr>
                      <td colSpan={7} style={{ ...cell, padding: 30, textAlign: 'center' }}>
                        <div className="admin-empty-wrap">
                          <TNMIcon name="empty_wallet" size={48} />
                          <p>Chưa có giao dịch Escrow phù hợp.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeTab === 'Nạp / rút tự phục vụ' && (
          <section>
            <p style={{ color: '#475569' }}>Nhật ký đọc-only: Admin không duyệt, từ chối hoặc tạo giao dịch nạp/rút thay người dùng.</p>
            <p style={{ color: '#64748B' }}>{formatRecordCount(shownTransfers.length, transfers.length)}</p>
            <div className="admin-table-scroll" style={{ ...card, overflowX: 'auto', padding: 0 }} tabIndex="0" role="region" aria-label="Bảng nạp rút">
              <table className="admin-table" style={{ width: '100%', minWidth: 670 }}>
                <thead>
                  <tr>
                    <th style={cell}>Thời gian</th>
                    <th style={cell}>Người dùng</th>
                    <th style={cell}>Thao tác</th>
                    <th style={cell}>Số tiền</th>
                    <th style={cell}>Trạng thái</th>
                    <th style={cell}>Mã giao dịch</th>
                  </tr>
                </thead>
                <tbody>
                  {shownTransfers.map(tx => (
                    <tr key={tx.id}>
                      <td style={cell}>{dateText(tx.createdAt)}</td>
                      <td style={cell}>{getOwnerName(domain, tx.accountId)}</td>
                      <td style={cell}>{tx.type.startsWith('deposit_')
                        ? <span><ArrowDownLeft size={15} style={{ display: 'inline' }}/> Nạp</span>
                        : <span><ArrowUpRight size={15} style={{ display: 'inline' }}/> Rút</span>}</td>
                      <td style={cell}><strong>{money(tx.amount)}</strong></td>
                      <td style={cell}>
                        <Badge tone={tx.status === 'completed' ? 'success' : 'neutral'}>
                          {tx.status === 'completed' ? 'Đã ghi nhận (DEMO)' : 'Dữ liệu DEMO cũ'}</Badge></td>
                      <td style={cell}><code>{tx.id}</code></td>
                    </tr>
                  ))}
                  {!shownTransfers.length && (
                    <tr>
                      <td colSpan={6} style={{ ...cell, padding: 30, textAlign: 'center' }}>
                        <div className="admin-empty-wrap">
                          <TNMIcon name="empty_wallet" size={48} />
                          <p>Không có giao dịch nạp/rút phù hợp.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeTab === 'Sổ cái dòng tiền' && (
          <section>
            <p style={{ color: '#64748B' }}>{formatRecordCount(shownLedger.length, ledger.length)}</p>
            <div className="admin-table-scroll" style={{ ...card, overflowX: 'auto', padding: 0 }} tabIndex="0" role="region" aria-label="Bảng sổ cái">
              <table className="admin-table" style={{ width: '100%', minWidth: 670 }}>
                <thead>
                  <tr>
                    <th style={cell}>Thời gian</th>
                    <th style={cell}>Tài khoản</th>
                    <th style={cell}>Loại giao dịch</th>
                    <th style={cell}>Biến động</th>
                    <th style={cell}>Số dư sau GD</th>
                  </tr>
                </thead>
                <tbody>
                  {shownLedger.map(entry => (
                    <tr key={entry.id || `${entry.accountId}-${entry.createdAt}`}>
                      <td style={cell}>{dateText(entry.createdAt)}</td>
                      <td style={cell}>{getOwnerName(domain, entry.accountId)}</td>
                      <td style={cell}><code>{entry.type}</code></td>
                      <td style={cell}><strong>{money(entry.amount)}</strong></td>
                      <td style={cell}>{entry.balanceAfter != null ? money(entry.balanceAfter) : '—'}</td>
                    </tr>
                  ))}
                  {!shownLedger.length && (
                    <tr>
                      <td colSpan={5} style={{ ...cell, padding: 30, textAlign: 'center' }}>
                        <div className="admin-empty-wrap">
                          <TNMIcon name="empty_wallet" size={48} />
                          <p>Chưa có dữ liệu sổ cái dòng tiền.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </AdminShell>
  );
}
