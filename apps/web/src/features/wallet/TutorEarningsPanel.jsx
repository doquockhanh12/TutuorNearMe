import { useEffect,useState } from 'react';
import { apiClient } from '../../api/client.js';
import { financialError,financialMoney } from '../../api/payments.js';
import Button from '../../components/Button.jsx';
export default function TutorEarningsPanel(){
 const [data,setData]=useState(null),[page,setPage]=useState(1),[error,setError]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[range,setRange]=useState({}),[version,setVersion]=useState(0);
 useEffect(()=>{let active=true;setData(null);apiClient(`/api/wallet/me/earnings?${new URLSearchParams({page,limit:20,...range})}`).then(r=>{if(active){if(r.ok)setData(r.data);else setError(financialError(r));}});return()=>{active=false;};},[page,range,version]);
 return <div className="tutor-income"><h2>Thu nhập từ buổi học đã xác nhận và quyết toán</h2><p>Tiền nạp, tiền fixture và settlement cũ chưa có xác nhận không được tính vào thu nhập đủ điều kiện rút.</p>{error&&<p role="alert">{error}</p>}
  {!data?<p role="status">Đang tải thu nhập từ ledger…</p>:<><div className="income-summary">{[['settledEarningsMinor','Đã quyết toán hợp lệ'],['withdrawableEarningsMinor','Đủ điều kiện rút'],['awaitingConfirmationMinor','Chờ xác nhận'],['disputedMinor','Khóa do tranh chấp'],['payoutPendingMinor','Đang chờ chi'],['paidEarningsMinor','Đã rút']].map(([key,label])=><section key={key}><h3>{label}</h3><strong>{financialMoney(data[key])}</strong></section>)}</div>
   <form onSubmit={e=>{e.preventDefault();setPage(1);setRange({...(from?{from:new Date(`${from}T00:00:00`).toISOString()}:{}),...(to?{to:new Date(`${to}T23:59:59`).toISOString()}:{})});}}><label>Từ ngày quyết toán<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Đến ngày quyết toán<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><Button type="submit">Lọc thu nhập</Button></form>
   <div className="income-table-wrap"><table className="income-table"><thead><tr><th>Buổi học</th><th>Quyết toán</th><th>Thu nhập</th><th>Xác nhận</th></tr></thead><tbody>{data.data.map(row=><tr key={row.id}><td style={{overflowWrap:'anywhere'}}>{row.subject||row.lesson_id}<br/>{new Date(row.lesson_starts_at).toLocaleString('vi-VN')}</td><td>{new Date(row.created_at).toLocaleString('vi-VN')}</td><td>{financialMoney(row.amount_minor)}</td><td>{row.confirmation_status==='resolved_release'?'Admin phân xử':'Learner xác nhận'}</td></tr>)}</tbody></table></div>{!data.data.length&&<p>Chưa có thu nhập đủ điều kiện trong khoảng này.</p>}
   <Button disabled={page===1} onClick={()=>setPage(p=>p-1)}>Trang trước</Button><span>Trang {page}</span><Button disabled={!data.meta.hasMore} onClick={()=>setPage(p=>p+1)}>Trang sau</Button>
  </>}<Button onClick={()=>setVersion(v=>v+1)}>Tải lại thu nhập</Button>
 </div>;
}
