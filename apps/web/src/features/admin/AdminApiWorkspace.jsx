import FinanceDisputesPanel from './FinanceDisputesPanel.jsx';
import AdminIdentityReviewPage from './AdminIdentityReviewPage.jsx';
import { useEffect,useRef,useState } from 'react';
import AdminShell from './AdminShell.jsx';
import Button from '../../components/Button.jsx';
import { apiClient } from '../../api/client.js';

const screens={
  dashboard:{title:'Tổng quan',path:'dashboard'},
  users:{title:'Người dùng',path:'users',columns:['full_name','role','status','identity_verification_status'],statuses:['active','suspended','disabled','deactivated'],search:true},
  tutors:{title:'Gia sư',path:'tutors',columns:['name','university','moderation_status','identity_verification_status'],statuses:['pending','approved','rejected'],search:true},
  reports:{title:'Báo cáo & sự cố',path:'reports',columns:['code','category','priority','status','created_at'],statuses:['new','in_progress','resolved','dismissed'],search:true},
  finance:{title:'Tài chính',path:'finance'},
  classes:{title:'Lớp học',path:'classes',columns:['title','status','moderation_status','created_at']},
  reviews:{title:'Đánh giá',path:'reviews',columns:['rating','comment','moderation_status','created_at']},
  appeals:{title:'Kháng cáo',path:'appeals',columns:['reason','status','created_at']},
  logs:{title:'Nhật ký',path:'audit',columns:['action','reason','created_at']},
  subjects:{title:'Môn học',blocked:'Danh mục dùng API Catalog hiện hữu. Thay đổi danh mục quản trị chưa có contract được duyệt.'},
  settings:{title:'Cài đặt',blocked:'Thay đổi chính sách vận hành cần contract quản trị được duyệt. Không có thay đổi nào được gửi lên máy chủ.'},
};
const labels={name:'Họ tên',full_name:'Họ tên',role:'Vai trò',status:'Trạng thái',identity_verification_status:'Danh tính',
  university:'Trường',moderation_status:'Xét duyệt',document_type:'Loại giấy tờ',verification_status:'Xác minh',uploaded_at:'Ngày gửi',
  code:'Mã hồ sơ',category:'Loại',priority:'Ưu tiên',created_at:'Ngày tạo',transaction_type:'Loại giao dịch',currency:'Tiền tệ',
  posted_at:'Ngày ghi sổ',total_amount_minor:'Giá trị',amount_minor:'Số tiền',requested_at:'Ngày yêu cầu',title:'Tiêu đề',rating:'Điểm',comment:'Nội dung',reason:'Lý do',
  learners:'Học viên',tutors:'Gia sư',active:'Đang hoạt động',suspended:'Tạm khóa',pending_tutors:'Gia sư chờ duyệt',pending_identity:'Giấy tờ chờ xử lý',
  open_reports:'Báo cáo đang mở',requests:'Yêu cầu học',classes:'Lớp học',lessons:'Buổi học',
  ownerUserId:'Chủ ví',amountMinor:'Số tiền',providerStatus:'Trạng thái payOS',reviewCode:'Lý do đối soát',
  pendingReceipts:'Biên nhận chờ xử lý',ledgerTransactionId:'Mã bút toán',orderCode:'Mã lệnh payOS',
  createdAt:'Ngày tạo',paidAt:'Ngày ghi có',checkoutUrl:'Liên kết thanh toán',provider:'Nhà cung cấp'};
const values={learner:'Học viên/Phụ huynh',tutor:'Gia sư',active:'Hoạt động',suspended:'Tạm khóa',disabled:'Vô hiệu hóa',deactivated:'Ngừng hoạt động',
  pending:'Chờ xử lý',created:'Đang tạo',succeeded:'Đã ghi có',failed:'Thất bại',expired:'Hết hạn',refunded:'Đã hoàn tiền',
  PENDING:'Chờ thanh toán',PROCESSING:'Đang xử lý',UNDERPAID:'Chưa thanh toán đủ',PAID:'Đã thanh toán',
  EXPIRED:'Hết hạn',CANCELLED:'Đã hủy',FAILED:'Thất bại',PAYMENT_AMOUNT_MISMATCH:'Chênh lệch số tiền',PAYMENT_AWAITING_CONFIRMATION:'Chờ xác nhận số tiền',
  approved:'Đã duyệt',rejected:'Từ chối',verified:'Đã xác minh',unverified:'Chưa xác minh',superseded:'Đã thay thế',
  new:'Mới',in_progress:'Đang xử lý',resolved:'Đã giải quyết',dismissed:'Đã đóng',posted:'Đã ghi sổ',voided:'Đã hủy',
  user_available:'Số dư khả dụng',escrow_liability:'Nghĩa vụ escrow',payout_pending:'Chờ chi trả',platform_revenue:'Doanh thu nền tảng',payment_clearing:'Đối ứng thanh toán'};
const text=value=>value==null?'Chưa có':Object.hasOwn(values,value)?values[value]:String(value);
const money=value=>{try{return `${BigInt(value).toLocaleString('vi-VN')} VND`;}catch{return 'Chưa xác định';}};
const errorText=r=>`${r.status===403?'Tài khoản không có quyền thực hiện thao tác này.':r.status===409?'Hồ sơ đã thay đổi. Hãy tải lại trước khi tiếp tục.':r.status===400||r.status===422?'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.':r.status===401?'Phiên đăng nhập không còn hiệu lực.':r.code==='KYC_PROVIDER_EVIDENCE_REQUIRED'?'Chưa đủ cơ sở xác minh danh tính từ nhà cung cấp.':'Dịch vụ quản trị chưa sẵn sàng. Vui lòng thử lại hoặc liên hệ hỗ trợ.'}${r.requestId?` Mã yêu cầu: ${r.requestId}`:''}`;

export default function AdminApiWorkspace({kind}) {
  return kind === 'identity' ? <AdminIdentityReviewPage /> : <AdminApiWorkspaceContent kind={kind} />;
}
function AdminApiWorkspaceContent({kind}){
  const screen=screens[kind];const [tab,setTab]=useState('summary'),[page,setPage]=useState(1),[search,setSearch]=useState(''),[filter,setFilter]=useState('');
  const [query,setQuery]=useState(''),[result,setResult]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[version,setVersion]=useState(0);
  const [detail,setDetail]=useState(null),[history,setHistory]=useState(null),[decision,setDecision]=useState(null),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
  const operation=useRef(null),detailRequest=useRef(0);
  const finance=kind==='finance';const path=finance&&tab!=='summary'?`finance/${tab}`:screen.path;
  const statuses=finance?(tab==='payments'?['created','pending','succeeded','failed','expired','refunded']:tab==='transactions'?['pending','posted','voided']:tab==='escrows'?['pending_funding','held','partially_settled','settled','refunded','cancelled']:tab==='payouts'?['pending','approved','processing','paid','rejected','failed']:null):screen.statuses;
  const columns=finance?(tab==='payments'?['ownerUserId','amountMinor','status','providerStatus','reviewCode','pendingReceipts','ledgerTransactionId']:tab==='transactions'?['transaction_type','currency','status','posted_at']:tab==='escrows'?['status','currency','total_amount_minor','created_at']:['status','currency','amount_minor','requested_at']):screen.columns;
  useEffect(()=>{
    if(screen.blocked)return;let active=true;detailRequest.current++;setLoading(true);setError('');setResult(null);setDetail(null);setHistory(null);setDecision(null);
    const params=kind==='dashboard'||finance&&tab==='summary'?'':`?${new URLSearchParams({page,limit:20,...(query?{search:query}:{}),...(filter?{status:filter}:{})})}`;
    apiClient(`/api/admin/${path}${params}`).then(r=>{if(!active)return;if(r.ok)setResult(r.data);else setError(errorText(r));setLoading(false);});
    return()=>{active=false;};
  },[path,page,query,filter,version,kind]);
  const open=async row=>{if(finance&&tab==='payments'){setDetail(row);return;}const request=++detailRequest.current;setError('');setDetail(null);setHistory(null);const r=await apiClient(`/api/admin/${path}/${row.id}`);if(request!==detailRequest.current)return;if(r.ok)setDetail(r.data);else setError(errorText(r));};
  const showHistory=async(nextPage=1)=>{const request=detailRequest.current;const suffix=finance?'entries':'history';const base=finance&&tab==='payments'?'finance/transactions':path;const id=finance&&tab==='payments'?detail.ledgerTransactionId:detail.id;if(!id){setError('Lệnh nạp chưa có bút toán ghi sổ.');return;}const r=await apiClient(`/api/admin/${base}/${id}/${suffix}?page=${nextPage}&limit=20`);if(request!==detailRequest.current)return;if(r.ok)setHistory(r.data);else setError(errorText(r));};
  const choose=(row,status,scope=kind)=>{setDecision({row,status,scope});setReason('');operation.current=null;};
  const submit=async e=>{
    e.preventDefault();if(busy||reason.trim().length<10)return;setBusy(true);setError('');
    const scope=decision.scope;
    const payload={reason:reason.trim(),...(['users','tutors'].includes(scope)?{status:decision.status}:scope==='reports'?{status:decision.status,expectedStatus:decision.row.status}:{})};
    const key=JSON.stringify([scope,decision.row.id,payload]);if(operation.current?.key!==key)operation.current={key,id:crypto.randomUUID()};
    const suffix=scope==='tutors'?'moderation':'status';
    const r=await apiClient(`/api/admin/${scope}/${decision.row.id}/${suffix}`,{method:'PATCH',body:{...payload,operationId:operation.current.id}});
    if(r.ok){setDecision(null);operation.current=null;setVersion(v=>v+1);}else setError(errorText(r));setBusy(false);
  };
  return <AdminShell title={screen.title}><div className={finance?'admin-finance-api':undefined}><div className="admin-page-head"><h1>{screen.title}</h1><p>Dữ liệu được cung cấp bởi máy chủ. Thao tác chỉ hoàn tất sau khi máy chủ xác nhận.</p></div>
    {finance&&<FinanceDisputesPanel onResolved={()=>setVersion(v=>v+1)}/>}
    {screen.blocked?<p role="status">{screen.blocked}</p>:<>
      {finance&&<div className="admin-section__filter">{[['summary','Tổng quan'],['payments','Nạp payOS'],['transactions','Giao dịch'],['escrows','Escrow'],['payouts','Chi trả']].map(([key,label])=><Button key={key} onClick={()=>{setTab(key);setPage(1);setFilter('');}}>{label}</Button>)}<p>payOS chỉ ghi có sau xác minh phía máy chủ. Trang quản trị không có chức năng tự cộng số dư hay duyệt từng lệnh nạp.</p></div>}
      {(screen.search||statuses)&&<form className="admin-section__filter" onSubmit={e=>{e.preventDefault();setQuery(search.trim());setPage(1);}}>
        {screen.search&&<label>Tìm kiếm <input value={search} maxLength={100} onChange={e=>setSearch(e.target.value)}/></label>}
        {statuses&&<label>Trạng thái <select value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}><option value="">Tất cả</option>{statuses.map(s=><option key={s} value={s}>{text(s)}</option>)}</select></label>}
        {screen.search&&<Button type="submit">Tìm kiếm</Button>}
      </form>}
      {error&&<p className="auth-message auth-message--error" role="alert">{error}</p>}
      <Button disabled={loading} onClick={()=>setVersion(v=>v+1)}>Tải lại</Button>
      {loading&&<p role="status">Đang tải dữ liệu…</p>}
      {result&&kind==='dashboard'&&<><div className="admin-section__filter">{Object.entries(result.counts).map(([key,value])=><div key={key}><strong>{labels[key]||key}</strong><p>{value}</p></div>)}</div><h2>Đăng ký theo tháng</h2><table className="admin-table"><thead><tr><th>Tháng</th><th>Học viên</th><th>Gia sư</th></tr></thead><tbody>{result.months.map(m=><tr key={m.month}><td>{m.month}</td><td>{m.learners}</td><td>{m.tutors}</td></tr>)}</tbody></table></>}
      {result&&finance&&tab==='summary'&&<><h2>Số dư theo sổ cái đã ghi nhận</h2>{result.balances.map(b=><p key={`${b.account_type}:${b.currency}`}>{text(b.account_type)} ({b.currency}): {b.currency==='VND'?money(b.balance_minor):b.balance_minor}</p>)}{result.balances.length===0&&<p>Chưa có tài khoản tài chính.</p>}<p>Giao dịch ghi sổ mất cân bằng: {result.reconciliation.unbalanced_posted}. Giao dịch thiếu bút toán đối ứng: {result.reconciliation.empty_posted}.</p></>}
      {result?.data&&<><div className="admin-table-scroll" tabIndex="0"><table className="admin-table"><thead><tr><th>Mã hồ sơ</th>{columns.map(c=><th key={c}>{labels[c]||c}</th>)}<th>Thao tác</th></tr></thead><tbody>{result.data.map(row=>{const account=row.users_tutor_profiles_user_idTousers;const view={...row,name:account?.display_name||account?.full_name,identity_verification_status:row.identity_verification_status||account?.identity_verification_status};return <tr key={row.id}><td>{row.id}</td>{columns.map(c=><td key={c}>{(c.endsWith('_minor')||c==='amountMinor')&&row.currency==='VND'?money(view[c]):text(view[c])}</td>)}<td>
        {['users','tutors','reports'].includes(kind)||finance&&['transactions','payments'].includes(tab)?<Button onClick={()=>open(row)}>Xem</Button>:null}
        {kind==='users'&&['active','suspended'].includes(row.status)&&<Button onClick={()=>choose(row,row.status==='active'?'suspended':'active')}>{row.status==='active'?'Tạm khóa':'Mở khóa'}</Button>}
        {kind==='tutors'&&row.moderation_status==='pending'&&<><Button disabled={account?.status!=='active'||account?.identity_verification_status!=='verified'} onClick={()=>choose(row,'approved')}>Phê duyệt</Button><Button onClick={()=>choose(row,'rejected')}>Từ chối</Button></>}
        {kind==='tutors'&&['active','suspended'].includes(account?.status)&&<Button onClick={()=>choose({id:row.user_id},account.status==='active'?'suspended':'active','users')}>{account.status==='active'?'Tạm khóa tài khoản':'Mở khóa tài khoản'}</Button>}
        {kind==='reports'&&['new','in_progress'].includes(row.status)&&<>{row.status==='new'&&<Button onClick={()=>choose(row,'in_progress')}>Nhận xử lý</Button>}<Button onClick={()=>choose(row,'resolved')}>Giải quyết</Button><Button onClick={()=>choose(row,'dismissed')}>Đóng báo cáo</Button></>}
      </td></tr>;})}</tbody></table></div>{!result.data.length&&<p>Không có hồ sơ phù hợp.</p>}<div className="admin-section__filter"><Button disabled={page===1||loading} onClick={()=>setPage(p=>p-1)}>Trang trước</Button><span>Trang {result.meta.page}</span><Button disabled={!result.meta.hasMore||loading} onClick={()=>setPage(p=>p+1)}>Trang sau</Button></div></>}
      {detail&&<section className="admin-section"><h2>Chi tiết hồ sơ</h2><dl>{Object.entries(detail).filter(([,v])=>v==null||typeof v!=='object').map(([key,value])=><div key={key}><dt>{labels[key]||key}</dt><dd>{text(value)}</dd></div>)}</dl>{(['users','tutors','reports'].includes(kind)||finance)&&<Button onClick={()=>showHistory()}>{finance?'Xem bút toán':'Xem lịch sử thay đổi'}</Button>}<Button onClick={()=>{detailRequest.current++;setDetail(null);setHistory(null);}}>Đóng chi tiết</Button>{history&&<><h3>{finance?'Bút toán':'Lịch sử thay đổi'}</h3>{history.data.map(h=><p key={h.id}>{finance?`${h.financial_account_id} (${h.financial_accounts.currency}): ${h.amount_minor}`:`${h.created_at}: ${h.action} — ${h.reason||'Không có lý do'}`}</p>)}{!history.data.length&&<p>Chưa có bản ghi.</p>}<Button disabled={history.meta.page===1} onClick={()=>showHistory(history.meta.page-1)}>Trang trước</Button><span>Trang {history.meta.page}</span><Button disabled={!history.meta.hasMore} onClick={()=>showHistory(history.meta.page+1)}>Trang sau</Button></>}</section>}
      {decision&&<section className="admin-section" aria-labelledby="admin-decision-title"><h2 id="admin-decision-title">Xác nhận thao tác: {text(decision.status)}</h2><form onSubmit={submit}><label>Lý do (10–500 ký tự)<textarea required minLength={10} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label><Button type="submit" disabled={busy||reason.trim().length<10}>{busy?'Đang xử lý…':'Xác nhận'}</Button><Button type="button" disabled={busy} onClick={()=>setDecision(null)}>Hủy</Button></form></section>}
    </>}
  </div></AdminShell>;
}
