import { useEffect,useRef,useState } from 'react';
import { apiClient } from '../../api/client.js';
import { financialError } from '../../api/payments.js';
import LessonCompletionPanel from '../wallet/LessonCompletionPanel.jsx';
import Button from '../../components/Button.jsx';
import './finance-disputes.css';
export default function FinanceDisputesPanel({onResolved}){
 const [rows,setRows]=useState(null),[page,setPage]=useState(1),[status,setStatus]=useState('open'),[selected,setSelected]=useState(null),[error,setError]=useState(''),[reason,setReason]=useState(''),[outcome,setOutcome]=useState('refund'),[busy,setBusy]=useState(false),[version,setVersion]=useState(0);
 const operation=useRef(null),inFlight=useRef(false);
 useEffect(()=>{let active=true;setRows(null);apiClient(`/api/admin/finance/disputes?${new URLSearchParams({page,limit:20,...(status?{status}:{})})}`).then(r=>{if(active){if(r.ok)setRows(r.data);else setError(financialError(r));}});return()=>{active=false;};},[page,status,version]);
 const resolve=async e=>{e.preventDefault();if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');
  const key=JSON.stringify([selected.id,outcome,reason]);if(operation.current?.key!==key)operation.current={key,id:crypto.randomUUID()};
  try{const r=await apiClient(`/api/admin/finance/disputes/${selected.id}/resolve`,{method:'POST',body:{operationId:operation.current.id,outcome,reason}});if(!r.ok)setError(financialError(r));else{operation.current=null;setSelected(null);setVersion(v=>v+1);onResolved?.();}}finally{inFlight.current=false;setBusy(false);}
 };
 return <section className="admin-section"><h2>Tranh chấp học phí</h2><p>Chỉ giải ngân toàn phần hoặc hoàn toàn phần sau khi xem báo cáo và minh chứng. Không có xử lý tự động khi Learner im lặng.</p>
  {error&&<p role="alert">{error}</p>}<label>Trạng thái<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">Tất cả</option><option value="open">Đang chờ</option><option value="release">Đã giải ngân</option><option value="refund">Đã hoàn</option></select></label>
  {!rows?<p role="status">Đang tải tranh chấp…</p>:<>{rows.data.map(d=><article key={d.id}><p>{d.id} · {d.reason} · {d.status}</p><Button onClick={()=>{setSelected(d);setReason('');}}>Xem bằng chứng và xử lý</Button></article>)}{!rows.data.length&&<p>Chưa có tranh chấp phù hợp.</p>}<Button disabled={page===1} onClick={()=>setPage(p=>p-1)}>Trang trước</Button><span>Trang {page}</span><Button disabled={!rows.meta.hasMore} onClick={()=>setPage(p=>p+1)}>Trang sau</Button></>}
  {selected&&<><LessonCompletionPanel key={selected.id+version} lessonId={selected.lesson_id} role="admin" adminDisputeId={selected.id}/>{selected.status==='open'&&<form onSubmit={resolve}><label>Kết quả<select value={outcome} onChange={e=>setOutcome(e.target.value)}><option value="refund">Hoàn lại Learner toàn phần</option><option value="release">Giải ngân Tutor toàn phần</option></select></label><label>Lý do quyết định<textarea required minLength={10} maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></label><Button type="submit" disabled={busy||reason.trim().length<10}>Xác nhận quyết định tài chính</Button></form>}<Button onClick={()=>setSelected(null)}>Đóng tranh chấp</Button></>}
 </section>;
}
