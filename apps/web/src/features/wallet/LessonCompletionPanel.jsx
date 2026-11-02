import { useEffect,useRef,useState } from 'react';
import { apiClient } from '../../api/client.js';
import { financialError,financialMoney } from '../../api/payments.js';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import AttendanceCapture from './AttendanceCapture.jsx';
import LessonAdjudicationPanel from './LessonAdjudicationPanel.jsx';
const labels={scheduled:'Chờ Tutor nộp minh chứng',awaiting_learner_confirmation:'Chờ Learner xác nhận',completion_confirmed:'Đã xác nhận hoàn thành',disputed:'Đang tranh chấp · Chờ Admin xem xét',resolved_release:'Admin đã giải ngân',resolved_refund:'Admin đã hoàn tiền'};
export default function LessonCompletionPanel({lessonId,role='learner',adminDisputeId}){
 const {refresh}=useDemoDomain();
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[version,setVersion]=useState(0);
 const [report,setReport]=useState(''),[assessment,setAssessment]=useState(''),[rating,setRating]=useState(''),[confirmed,setConfirmed]=useState(false),[images,setImages]=useState({});
 const operation=useRef(null),inFlight=useRef(false),uploadState=useRef(null);
 const base=`/api/lessons/${lessonId}`;
 useEffect(()=>{let current=true;setData(null);setError('');apiClient(adminDisputeId?`/api/admin/finance/disputes/${adminDisputeId}`:`${base}/completion`).then(r=>{if(current){if(r.ok)setData(r.data);else setError(financialError(r));}});return()=>{current=false;};},[base,adminDisputeId,version]);
 const mutate=async(action,payload)=>{
  if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');
  const key=JSON.stringify([action,payload]);if(operation.current?.key!==key)operation.current={key,id:crypto.randomUUID()};
  try{const r=await apiClient(`${base}/${action}`,{method:'POST',body:{...payload,operationId:operation.current.id}});if(!r.ok)setError(financialError(r));else{operation.current=null;setVersion(v=>v+1);if(role!=='admin')await refresh?.();}}finally{setBusy(false);inFlight.current=false;}
 };
 const upload=async file=>{
  if(!file||inFlight.current)return;inFlight.current=true;setBusy(true);setError('');
  try{
   if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5242880)throw new Error('Chọn ảnh PNG/JPEG/WebP tối đa 5 MiB.');
   // Decode/re-encode strips EXIF and normalizes photos to the backend's bounded PNG format.
   const bitmap=await createImageBitmap(file);const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
   const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob||blob.size>5242880)throw new Error('Ảnh sau xử lý vượt 5 MiB. Hãy chọn ảnh nhỏ hơn.');
   const key=`${file.name}:${file.size}:${file.lastModified}`;
   if(uploadState.current?.key!==key)uploadState.current={key,operationId:crypto.randomUUID(),attachOperationId:crypto.randomUUID(),id:null};
   if(!uploadState.current.id){const r=await apiClient(`${base}/evidence/upload-intent`,{method:'POST',body:{operationId:uploadState.current.operationId}});if(!r.ok){setError(financialError(r));return;}uploadState.current.id=r.data.evidenceId;}
   const id=uploadState.current.id,form=new FormData();form.append('file',blob,'evidence.png');
   const r=await apiClient(`${base}/evidence/${id}/content`,{method:'POST',body:form});if(!r.ok){setError(financialError(r));return;}
   if(role==='learner'){
    const linked=await apiClient(`${base}/disputes/evidence`,{method:'POST',body:{operationId:uploadState.current.attachOperationId,evidenceId:id}});
    if(!linked.ok){setError(financialError(linked));return;}
   }
   uploadState.current=null;setVersion(v=>v+1);
  }catch(e){setError(e instanceof DOMException?'Không thể đọc ảnh. Hãy chọn ảnh PNG/JPEG/WebP hợp lệ, tối đa 5 MiB và thử lại.':e instanceof Error?e.message:'Không thể đọc ảnh.');}finally{inFlight.current=false;setBusy(false);}
 };
 const showImage=async id=>{const r=await apiClient(adminDisputeId?`/api/admin/finance/disputes/${adminDisputeId}/evidence/${id}`:`${base}/evidence/${id}`);if(!r.ok)setError(financialError(r));else setImages(prev=>({...prev,[id]:r.data.url}));};
 return <><section className="lesson-section-box" aria-label="Xác nhận hoàn thành và minh chứng">
  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '0 0 10px' }}><TNMIcon name="completion_review" size={32} confirmed={true} /><h3 style={{ margin: 0 }}>Xác nhận hoàn thành & minh chứng</h3></div>{error&&<p role="alert">{error}</p>}
  {!data?<p role="status">{error?'Chưa tải được trạng thái. Bạn có thể bấm tải lại bên dưới.':'Đang tải trạng thái xác nhận…'}</p>:<>
   <p role="status">{labels[data.status]||data.status}</p>
   {data.attendance?.format==='in_person'&&<>
    <h4>Điểm danh buổi học</h4>
    <ul>{(data.attendance.events||[]).map(event=><li key={event.attendanceId}>{event.eventType==='check_in'?'Check-in':'Check-out'} · {new Date(event.recordedAt).toLocaleString('vi-VN')} · {({verified:'Đã xác minh',review_required:'Chờ xem xét',rejected:'Không hợp lệ'})[event.verificationResult]||'Chờ xem xét'}</li>)}</ul>
    {data.attendance.actualSeconds!=null&&<p>Thời lượng ghi nhận: {Math.floor(data.attendance.actualSeconds/60)} phút · Thiếu: {Math.ceil((data.attendance.missingSeconds||0)/60)} phút.</p>}
    {role==='tutor'&&data.status==='scheduled'&&<AttendanceCapture key={lessonId} lessonId={lessonId} disabled={busy} onRecorded={()=>setVersion(v=>v+1)}/>}
   </>}
   {data.escrow&&<p style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><TNMIcon name="escrow_held" size={20} /><span>Escrow: {financialMoney(data.escrow.amount_minor)}</span> · {({held:'Đang giữ',disputed:'Bị khóa do tranh chấp',settled:'Đã quyết toán',refunded:'Đã hoàn tiền'})[data.escrow.status]||data.escrow.status}</p>}
   {data.report&&<><h4>Báo cáo Tutor</h4><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{data.report}</p></>}
   <ul>{data.evidence.filter(e=>e.status==='ready').map(e=><li key={e.id}><Button variant="secondary" onClick={()=>showImage(e.id)}>Xem ảnh minh chứng {e.id.slice(0,8)}</Button>{images[e.id]&&<img src={images[e.id]} alt="Minh chứng kết quả buổi học" style={{maxWidth:'100%',maxHeight:360,objectFit:'contain'}} onError={()=>{setImages(p=>({...p,[e.id]:null}));setError('Quyền xem ảnh đã hết hạn. Bấm xem ảnh để lấy quyền mới.');}}/>}</li>)}</ul>
   {role==='tutor'&&data.status==='scheduled'&&<form onSubmit={e=>{e.preventDefault();mutate('completion-submit',{report,evidenceIds:data.evidence.filter(e=>e.status==='ready'&&e.purpose==='completion').slice(0,5).map(e=>e.id)});}}>
    <label>Báo cáo kết quả buổi học<textarea required minLength={20} maxLength={5000} value={report} onChange={e=>setReport(e.target.value)}/></label>
    <label>Ảnh minh chứng cuối buổi<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>upload(e.target.files?.[0])}/></label>
    <p>Ít nhất 1, tối đa 5 ảnh. Không yêu cầu ảnh khuôn mặt hoặc giấy tờ cá nhân. Thời gian nhận ảnh do máy chủ ghi nhận; không xác nhận giờ chụp bằng EXIF.</p>
    <Button type="submit" disabled={busy||!data.evidence.some(e=>e.status==='ready')}>Gửi Learner xác nhận</Button>
   </form>}
   {role==='learner'&&data.status==='awaiting_learner_confirmation'&&<form onSubmit={e=>{e.preventDefault();if(confirmed)mutate('completion-review',{decision:'approve',assessment,...(rating?{rating:Number(rating)}:{})});}}>
    <label>Đánh giá việc hoàn thành<textarea required minLength={10} maxLength={2000} value={assessment} onChange={e=>setAssessment(e.target.value)}/></label>
    <label style={{ display: 'grid', gap: '4px' }}><span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><TNMIcon name="lesson_rating" size={18} /> Điểm chất lượng (không bắt buộc)</span><select value={rating} onChange={e=>setRating(e.target.value)}><option value="">Chưa chấm điểm</option>{[1,2,3,4,5,6,7,8,9,10].map(n=><option key={n} value={n}>{n} / 10</option>)}</select></label>
    <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Tôi đã xem báo cáo, minh chứng và xác nhận buổi học đã hoàn thành.</label>
    <Button type="submit" disabled={busy||!confirmed||assessment.trim().length<10}>Xác nhận hoàn thành</Button>
    <Button type="button" variant="secondary" disabled={busy||assessment.trim().length<10} onClick={()=>mutate('completion-review',{decision:'dispute',assessment,...(rating?{rating:Number(rating)}:{})})}>Phản đối · Khóa escrow</Button>
   </form>}
   {data.assessment&&<p>Đánh giá hoàn thành: {data.assessment.assessment}{data.assessment.rating?` · ${data.assessment.rating} / 10`:''}</p>}
   {data.financialWindow&&<p>Học phí chỉ được đối soát sau cửa sổ tranh chấp 24 giờ kể từ khi toàn bộ lớp kết thúc hợp lệ. {data.financialWindow.disputeDeadline?`Hạn tranh chấp: ${new Date(data.financialWindow.disputeDeadline).toLocaleString('vi-VN')}.`:'Lớp chưa kết thúc; tiền tiếp tục được giữ.'}</p>}
   {role==='learner'&&data.status==='disputed'&&<label>Thêm ảnh phản hồi<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>upload(e.target.files?.[0])}/></label>}
   {role==='learner'&&data.status==='completion_confirmed'&&data.escrow?.status==='held'&&<form onSubmit={e=>{e.preventDefault();mutate('disputes',{reason:assessment});}}><label>Lý do tranh chấp trong thời hạn xem xét<textarea required minLength={10} maxLength={2000} value={assessment} onChange={e=>setAssessment(e.target.value)}/></label><Button type="submit" disabled={busy}>Mở tranh chấp · Khóa escrow</Button></form>}
   {data.dispute?.decision&&<p>Quyết định Admin: {data.dispute.decision.outcome==='release'?'Giải ngân Tutor':'Hoàn Learner'} — {data.dispute.decision.reason}</p>}
   {['awaiting_learner_confirmation','disputed'].includes(data.status)&&<p>Tiền tiếp tục được giữ khi chưa có quyết định hợp lệ. Không tự động giải ngân nếu Learner chưa phản hồi.</p>}
  </>}
  <Button variant="quiet" disabled={busy} onClick={()=>setVersion(v=>v+1)}>Tải lại xác nhận</Button>
 </section><LessonAdjudicationPanel key={lessonId} lessonId={lessonId} role={role} attendance={data?.attendance} onChanged={()=>setVersion(v=>v+1)}/></>;
}
