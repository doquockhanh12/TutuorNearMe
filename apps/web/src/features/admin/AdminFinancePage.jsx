import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Search, ShieldCheck } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import AdminShell from './AdminShell.jsx';
import AdminApiWorkspace from './AdminApiWorkspace.jsx';
import { isApiMode } from '../../api/mode.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { selectEscrowFinancials, selectFinancialDisputes, issueCategoryLabels } from '../domain/useAdminDomain.js';
import { RANK_META, createDefaultCharityFundPool, summarizeCharityFundPool } from '../tutor/tutorRewardsModel.js';
import { formatRecordCount } from './AdminTutorsPage.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

const TABS = ['Tranh chấp tiền', 'Ký quỹ Escrow', 'Nạp / rút tự phục vụ', 'Sổ cái dòng tiền', 'Xét thưởng & Quỹ'];
const REWARDS_RECONCILE_STORAGE_KEY = 'tnm_admin_rewards_reconcile_v1';
const cell = { padding: '0.85rem 0.95rem', verticalAlign: 'top' };
const money = value => Number(value || 0).toLocaleString('vi-VN') + ' đ';
const dateText = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('vi-VN') : 'Chưa rõ';
const financialStatus = status => status === 'resolved' ? 'Đã giải quyết'
  : status === 'dismissed' || status === 'rejected' ? 'Đã đóng'
    : status === 'in_progress' ? 'Đang xác minh' : 'Mới tiếp nhận';
const getOwnerName = (domain, accountId) =>
  domain.users?.find(u => u.id === accountId)?.fullName || accountId || 'Chưa rõ tài khoản';

function loadRewardsOverrides() {
  const empty = { cycleOverrides: {}, charityOverrides: {} };
  if (typeof localStorage === 'undefined') return empty;
  try {
    const raw = localStorage.getItem(REWARDS_RECONCILE_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    return {
      cycleOverrides: parsed?.cycleOverrides && typeof parsed.cycleOverrides === 'object' ? parsed.cycleOverrides : {},
      charityOverrides: parsed?.charityOverrides && typeof parsed.charityOverrides === 'object' ? parsed.charityOverrides : {},
    };
  } catch {
    return empty;
  }
}

function persistRewardsOverrides(next) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(REWARDS_RECONCILE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage quota */
  }
}

export default function AdminFinancePage() { return isApiMode() ? <AdminApiWorkspace kind="finance" /> : <AdminFinancePageDemo />; }
function AdminFinancePageDemo() {
  let authUser = null;
  try {
    authUser = useDemoAuth()?.user || null;
  } catch {
    authUser = null;
  }
  const canReconcileRewards = ['admin', 'super_admin'].includes(String(authUser?.role || '').toLowerCase());

  const domain = useDemoDomain();
  const {
    escrowTransactions = [],
    wallets = {},
    payoutRequests = [],
    tutorRewardPools = {},
    charityFundPool = null,
    profiles = [],
    logAudit,
  } = domain;
  const [activeTab, setActiveTab] = useState('Tranh chấp tiền');
  const [search, setSearch] = useState('');
  const [reconcileState, setReconcileState] = useState(loadRewardsOverrides);
  const [rewardFeedback, setRewardFeedback] = useState('');
  const [rewardError, setRewardError] = useState('');

  const updateReconcileState = (updater) => {
    setReconcileState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      persistRewardsOverrides(next);
      return next;
    });
  };

  const mergedCharityPool = useMemo(() => {
    const basePool = charityFundPool && Array.isArray(charityFundPool.entries)
      ? charityFundPool
      : createDefaultCharityFundPool();
    const overrides = reconcileState.charityOverrides || {};
    return {
      ...basePool,
      entries: (basePool.entries || []).map((entry) =>
        overrides[entry.id] ? { ...entry, ...overrides[entry.id] } : entry
      ),
    };
  }, [charityFundPool, reconcileState.charityOverrides]);

  const financials = useMemo(() => selectEscrowFinancials({ escrowTransactions }), [escrowTransactions]);
  const disputes = useMemo(() => selectFinancialDisputes(domain), [domain.issues]);
  const openDisputes = disputes.filter(issue => !['resolved', 'dismissed', 'rejected'].includes(issue.status));
  const charitySummary = useMemo(() => summarizeCharityFundPool(mergedCharityPool), [mergedCharityPool]);
  const rewardPoolRows = useMemo(() => {
    const cycleOverrides = reconcileState.cycleOverrides || {};
    return Object.values(tutorRewardPools || {}).flatMap((pool) => {
      const profile = profiles.find((p) => p.id === pool.tutorId);
      const tutorName = profile?.name || getOwnerName(domain, pool.accountId) || pool.tutorId;
      const rankLabel = RANK_META[pool.rankCode]?.label || pool.rankCode || 'Chưa rõ';
      const cycles = Array.isArray(pool.cycles) && pool.cycles.length
        ? pool.cycles
        : [{ id: `${pool.tutorId}-accumulating`, status: 'accumulating', eligiblePlatformFeeMinor: 0 }];
      return cycles.map((rawCycle) => {
        const key = `${pool.tutorId}:${rawCycle.id}`;
        const cycle = cycleOverrides[key] ? { ...rawCycle, ...cycleOverrides[key] } : rawCycle;
        const F = Number(cycle.eligiblePlatformFeeMinor || 0);
        const T = cycle.rewardAmountMinor != null ? Number(cycle.rewardAmountMinor) : null;
        const D = cycle.charityContributionMinor != null ? Number(cycle.charityContributionMinor) : null;
        const P = cycle.platformRetainedMinor != null ? Number(cycle.platformRetainedMinor) : null;
        const balanced = T != null && D != null && P != null ? T + D + P === F : null;
        return {
          id: key,
          tutorName,
          tutorId: pool.tutorId,
          rankLabel,
          cycleId: cycle.id,
          status: cycle.status,
          F,
          T,
          D,
          P,
          balanced,
          ratePercent: cycle.drawRecord?.ratePercentDisplay || (cycle.rewardRateBps != null ? `${(cycle.rewardRateBps / 100).toFixed(2)}%` : 'Chưa quay'),
          reviewDate: cycle.reviewDate,
          paidAt: cycle.paidAt,
        };
      });
    });
  }, [tutorRewardPools, profiles, domain, reconcileState.cycleOverrides]);

  const handleReconcileCycle = (row, nextStatus) => {
    if (!canReconcileRewards) return;
    setRewardError('');
    setRewardFeedback('');
    if (row.T == null || row.D == null || row.P == null || row.T + row.D + row.P !== row.F) {
      setRewardError(`Không thể chốt đối soát chu kỳ ${row.cycleId}: chưa có đủ số liệu cân đối T + D + P = F.`);
      return;
    }
    const nowIso = new Date().toISOString();
    updateReconcileState((prev) => ({
      ...prev,
      cycleOverrides: {
        ...prev.cycleOverrides,
        [row.id]: {
          status: nextStatus,
          ...(nextStatus === 'paid' ? { paidAt: nowIso } : {}),
        },
      },
    }));
    logAudit?.({
      actorId: authUser?.id || 'admin',
      actorName: authUser?.fullName || 'Quản trị viên',
      role: authUser?.role || 'admin',
      action: nextStatus === 'paid' ? 'PAY_TUTOR_REWARD' : 'RECONCILE_TUTOR_REWARD',
      targetType: 'reward_cycle',
      targetId: row.cycleId,
      details: `${nextStatus === 'paid' ? 'Xác nhận chi trả' : 'Chốt đối soát'} chu kỳ ${row.cycleId} (T + D + P = F = ${row.F}).`,
    });
    setRewardFeedback(
      nextStatus === 'paid'
        ? `Đã xác nhận chi trả chu kỳ ${row.cycleId} cho gia sư ${row.tutorName}.`
        : `Đã chốt đối soát chu kỳ ${row.cycleId} (cân đối T + D + P = F).`
    );
  };

  const handleConfirmCharityTransfer = (entry) => {
    if (!canReconcileRewards) return;
    setRewardError('');
    setRewardFeedback('');
    const transferredAt = new Date().toISOString();
    updateReconcileState((prev) => ({
      ...prev,
      charityOverrides: {
        ...prev.charityOverrides,
        [entry.id]: {
          status: 'transferred',
          transferredAt,
        },
      },
    }));
    logAudit?.({
      actorId: authUser?.id || 'admin',
      actorName: authUser?.fullName || 'Quản trị viên',
      role: authUser?.role || 'admin',
      action: 'TRANSFER_CHARITY_FUND',
      targetType: 'charity_entry',
      targetId: entry.id,
      details: `Xác nhận chuyển giao khoản ${entry.id} (${entry.amountMinor} đ) tới đối tác tiếp nhận.`,
    });
    setRewardFeedback(`Đã xác nhận chuyển giao khoản ${entry.id} tới đối tác tiếp nhận.`);
  };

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
        description: 'Lịch sử rút tiền hệ thống.' }));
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
  const shownRewardPools = rewardPoolRows.filter(matchesSearch);
  const shownCharityEntries = (charitySummary.entries || []).filter(matchesSearch);

  return (
    <AdminShell title="Tài chính & tranh chấp Escrow">
      <div className="admin-page-container admin-finance-page">
        <div className="admin-page-header">
          <div className="admin-page-head__title-group">
            <div className="admin-page-head__avatar-badge">
              <TNMIcon name="escrow_held" size={30} />
            </div>
            <div>
              <span className="eyebrow">DÒNG TIỀN &amp; KÝ QUỸ</span>
              <h1 className="admin-page-title">Tài chính &amp; tranh chấp Escrow</h1>
              <p className="admin-page-subtitle">
                Người dùng chủ động nạp và rút số dư khả dụng, không cần Admin phê duyệt từng giao dịch.
                Admin chỉ can thiệp với tranh chấp, khiếu nại hoặc nghi vấn tài chính cần xác minh.
              </p>
            </div>
          </div>
        </div>

        <div className="admin-card admin-controls-card">
          <div className="admin-tabs" role="tablist" aria-label="Các mục tài chính">
            {TABS.map(tab => (
              <button
                type="button"
                key={tab}
                role="tab"
                aria-selected={activeTab === tab}
                className={'admin-tab-btn ' + (activeTab === tab ? 'is-active' : '')}
                onClick={() => setActiveTab(tab)}
              >
                {tab}{tab === 'Tranh chấp tiền' && openDisputes.length > 0 ? ' (' + openDisputes.length + ')' : ''}
              </button>
            ))}
          </div>
          <label className="admin-filter-bar__search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Tìm kiếm dữ liệu tài chính"
              value={search}
              placeholder="Mã giao dịch, tài khoản, mô tả..."
              onChange={event => setSearch(event.target.value)}
            />
          </label>
        </div>

        <div className="admin-info-callout">
          <ShieldCheck size={22} aria-hidden="true" />
          <div>
            <strong>Phân quyền tài chính</strong>
            <p>
              Nạp/rút tiền từ ví là thao tác tự phục vụ. Tiền đang giữ trong Escrow không được rút;
              hoàn ký quỹ và giải ngân tuân theo quy tắc của từng buổi học.
            </p>
          </div>
        </div>

        <div className="admin-kpi-row">
          <section className="admin-card">
            <div style={{ display: 'flex', gap: 10, color: 'var(--color-text-secondary)', alignItems: 'center' }}>
              <TNMIcon name="escrow_held" size={28} />
              <span>Escrow đang giữ</span>
            </div>
            <strong style={{ fontSize: '1.5rem', display: 'block', marginTop: 8 }}>{money(financials.held)}</strong>
          </section>
          <section className="admin-card">
            <div style={{ display: 'flex', gap: 10, color: 'var(--color-text-secondary)', alignItems: 'center' }}>
              <TNMIcon name="earnings_wallet" size={28} />
              <span>Phí nền tảng đã ghi nhận</span>
            </div>
            <strong style={{ fontSize: '1.5rem', display: 'block', marginTop: 8 }}>{money(financials.revenue)}</strong>
          </section>
          <section className="admin-card">
            <div style={{ display: 'flex', gap: 10, color: 'var(--color-text-secondary)', alignItems: 'center' }}>
              <TNMIcon name="finance_dispute" size={28} />
              <span>Tranh chấp tiền cần xử lý</span>
            </div>
            <strong style={{ fontSize: '1.5rem', display: 'block', marginTop: 8 }}>{openDisputes.length} vụ việc</strong>
          </section>
        </div>

        {activeTab === 'Tranh chấp tiền' && (
          <section>
            <p className="admin-record-counter" style={{ lineHeight: 1.6 }}>
              Chỉ những hồ sơ tranh chấp học phí, tiền cọc, hoàn tiền hoặc nạp/rút cần đối chiếu mới được chuyển cho Admin.
              Thao tác kết luận và lưu bằng chứng được thực hiện tại <Link to="/admin/issues">Báo cáo & sự cố</Link>.
            </p>
            <p className="admin-record-counter">{formatRecordCount(shownDisputes.length, disputes.length)}</p>
            <div className="admin-table-section admin-table-scroll" tabIndex="0" role="region" aria-label="Bảng tranh chấp tiền">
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
                      <td style={cell}><strong>{issue.id}</strong><div style={{ color: 'var(--color-text-muted)' }}>{dateText(issue.createdAt)}</div></td>
                      <td style={cell}>{issueCategoryLabels[issue.category] || 'Tranh chấp tài chính'}</td>
                      <td style={cell}>{issue.description || issue.title || 'Cần đối chiếu giao dịch'}</td>
                      <td style={cell}><Badge tone={issue.status === 'resolved' ? 'success' : ['dismissed', 'rejected'].includes(issue.status) ? 'neutral' : 'warning'}>{financialStatus(issue.status)}</Badge></td>
                      <td style={cell}><Link className="admin-link-more" to={'/admin/issues?issue=' + encodeURIComponent(issue.id)}>
                        {['resolved', 'dismissed', 'rejected'].includes(issue.status) ? 'Xem kết quả' : 'Xem & xử lý tranh chấp'}</Link></td>
                    </tr>
                  ))}
                  {!shownDisputes.length && (
                    <tr>
                      <td colSpan={5} style={{ ...cell, padding: 30, textAlign: 'center', color: 'var(--color-text-muted)' }}>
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
            <p className="admin-record-counter">{formatRecordCount(shownEscrow.length, escrowTransactions.length)}</p>
            <div className="admin-table-section admin-table-scroll" tabIndex="0" role="region" aria-label="Bảng ký quỹ Escrow">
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
            <p className="admin-record-counter">Nhật ký chỉ đọc: Admin không duyệt, từ chối hoặc tạo giao dịch nạp/rút thay người dùng.</p>
            <p className="admin-record-counter">{formatRecordCount(shownTransfers.length, transfers.length)}</p>
            <div className="admin-table-section admin-table-scroll" tabIndex="0" role="region" aria-label="Bảng nạp rút">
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
                          {tx.status === 'completed' ? 'Đã ghi nhận' : 'Bản ghi lưu trữ'}</Badge></td>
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
            <p className="admin-record-counter">{formatRecordCount(shownLedger.length, ledger.length)}</p>
            <div className="admin-table-section admin-table-scroll" tabIndex="0" role="region" aria-label="Bảng sổ cái">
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

        {activeTab === 'Xét thưởng & Quỹ' && (
          <section aria-label="Đối soát Xét thưởng Gia sư và Quỹ Trẻ Em">
            {rewardFeedback && (
              <div className="admin-feedback-banner admin-feedback-banner--success" role="status">
                <CheckCircle2 size={18} />
                <span>{rewardFeedback}</span>
              </div>
            )}
            {rewardError && (
              <p className="auth-message auth-message--error" role="alert" style={{ marginBottom: 14 }}>
                {rewardError}
              </p>
            )}
            {!canReconcileRewards && (
              <p className="admin-api-muted" role="status" style={{ marginBottom: 12 }}>
                Tài khoản hiện tại chỉ có quyền tra cứu; thao tác chốt đối soát và xác nhận chuyển giao quỹ dành cho Quản trị viên.
              </p>
            )}

            <div className="admin-kpi-row" style={{ marginBottom: 16 }}>
              <section className="admin-card">
                <span className="admin-api-detail-label">Tổng quỹ đã phân bổ</span>
                <strong style={{ fontSize: '1.35rem', display: 'block', marginTop: 6 }}>
                  {money(charitySummary.totalAllocatedMinor)}
                </strong>
                <span className="admin-api-muted" style={{ fontSize: '0.82rem' }}>
                  Mục tiêu mốc: {money(charitySummary.targetMilestoneMinor)} ({charitySummary.fillPercent}%)
                </span>
              </section>
              <section className="admin-card">
                <span className="admin-api-detail-label">Đã chuyển giao đối tác</span>
                <strong style={{ fontSize: '1.35rem', display: 'block', marginTop: 6 }}>
                  {money(charitySummary.totalTransferredMinor)}
                </strong>
                <span className="admin-api-muted" style={{ fontSize: '0.82rem' }}>
                  Chờ chuyển giao định kỳ: {money(charitySummary.pendingTransferMinor)}
                </span>
              </section>
              <section className="admin-card">
                <span className="admin-api-detail-label">Chu kỳ xét thưởng đang theo dõi</span>
                <strong style={{ fontSize: '1.35rem', display: 'block', marginTop: 6 }}>
                  {rewardPoolRows.length} chu kỳ
                </strong>
                <Link className="admin-link-more" to="/policies?tab=rewards">
                  Xem thể lệ &amp; Quỹ công khai
                </Link>
              </section>
            </div>

            <p className="admin-record-counter">{formatRecordCount(shownRewardPools.length, rewardPoolRows.length)}</p>
            <div className="admin-table-section admin-table-scroll" tabIndex="0" role="region" aria-label="Bảng đối soát chu kỳ xét thưởng">
              <table className="admin-table admin-table--api" style={{ width: '100%', minWidth: 920 }}>
                <thead>
                  <tr>
                    <th style={cell}>Gia sư / Hạng</th>
                    <th style={cell}>Chu kỳ</th>
                    <th style={cell}>Phí đủ ĐK (F)</th>
                    <th style={cell}>Thưởng (T)</th>
                    <th style={cell}>Quỹ Trẻ Em (D)</th>
                    <th style={cell}>Nền tảng giữ (P)</th>
                    <th style={cell}>Đối soát T + D + P = F</th>
                    <th style={cell}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {shownRewardPools.map((row) => (
                    <tr key={row.id}>
                      <td style={cell}>
                        <strong>{row.tutorName}</strong>
                        <div className="admin-api-muted" style={{ fontSize: '0.8rem' }}>{row.rankLabel}</div>
                      </td>
                      <td style={cell}>
                        <code>{row.cycleId}</code>
                        <div className="admin-api-muted" style={{ fontSize: '0.8rem' }}>Tỷ lệ: {row.ratePercent}</div>
                      </td>
                      <td style={cell}><strong>{money(row.F)}</strong></td>
                      <td style={cell}>{row.T != null ? money(row.T) : '—'}</td>
                      <td style={cell}>{row.D != null ? money(row.D) : '—'}</td>
                      <td style={cell}>{row.P != null ? money(row.P) : '—'}</td>
                      <td style={cell}>
                        <div style={{ display: 'grid', gap: 4 }}>
                          <Badge tone={row.status === 'paid' || row.status === 'claimed' ? 'success' : row.status === 'revoked' ? 'danger' : 'info'}>
                            {row.status === 'eligible' ? 'Đủ điều kiện chờ nhận'
                              : row.status === 'claimed' ? 'Đã chốt phân bổ'
                                : row.status === 'paid' ? 'Đã chi trả'
                                  : row.status === 'revoked' ? 'Đã thu hồi'
                                    : 'Đang tích lũy'}
                          </Badge>
                          {row.balanced !== null && (
                            <Badge tone={row.balanced ? 'success' : 'danger'}>
                              {row.balanced ? 'Cân đối T + D + P = F' : 'Lệch đối soát'}
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td style={cell} className="admin-table__actions-cell">
                        <div className="admin-row-actions admin-row-actions--text">
                          {row.status === 'eligible' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={!canReconcileRewards}
                              onClick={() => handleReconcileCycle(row, 'claimed')}
                            >
                              Chốt đối soát
                            </Button>
                          )}
                          {['eligible', 'claimed'].includes(row.status) && (
                            <Button
                              type="button"
                              size="sm"
                              variant="primary"
                              disabled={!canReconcileRewards}
                              onClick={() => handleReconcileCycle(row, 'paid')}
                            >
                              Xác nhận chi trả
                            </Button>
                          )}
                          {row.status === 'paid' && (
                            <span className="admin-api-muted">Đã quyết toán</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!shownRewardPools.length && (
                    <tr>
                      <td colSpan={8} style={{ ...cell, padding: 30, textAlign: 'center' }}>
                        <div className="admin-empty-wrap">
                          <TNMIcon name="empty_wallet" size={48} />
                          <p className="admin-empty-text">Chưa có chu kỳ xét thưởng phù hợp.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <h2 style={{ fontSize: '1.05rem', marginTop: 22, marginBottom: 8 }}>
              Sổ phân bổ {charitySummary.fundName} ({shownCharityEntries.length} khoản)
            </h2>
            <div className="admin-table-section admin-table-scroll" tabIndex="0" role="region" aria-label="Bảng phân bổ quỹ trẻ em">
              <table className="admin-table admin-table--api" style={{ width: '100%', minWidth: 820 }}>
                <thead>
                  <tr>
                    <th style={cell}>Mã phân bổ</th>
                    <th style={cell}>Nguồn chu kỳ</th>
                    <th style={cell}>Mục đích</th>
                    <th style={cell}>Số tiền trích (D)</th>
                    <th style={cell}>Trạng thái</th>
                    <th style={cell}>Ngày ghi nhận</th>
                    <th style={cell}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {shownCharityEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td style={cell}><code>{entry.id}</code></td>
                      <td style={cell}>{entry.tutorRef || entry.cycleId}</td>
                      <td style={cell}>{entry.purpose}</td>
                      <td style={cell}><strong>{money(entry.amountMinor)}</strong></td>
                      <td style={cell}>
                        <Badge tone={entry.status === 'transferred' ? 'success' : 'warning'}>
                          {entry.status === 'transferred' ? 'Đã chuyển giao' : 'Chờ chuyển giao'}
                        </Badge>
                      </td>
                      <td style={cell}>{dateText(entry.transferredAt || entry.allocatedAt)}</td>
                      <td style={cell} className="admin-table__actions-cell">
                        <div className="admin-row-actions admin-row-actions--text">
                          {entry.status !== 'transferred' ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="primary"
                              disabled={!canReconcileRewards}
                              onClick={() => handleConfirmCharityTransfer(entry)}
                            >
                              Xác nhận chuyển giao đối tác
                            </Button>
                          ) : (
                            <span className="admin-api-muted">Đã hoàn tất</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </AdminShell>
  );
}
