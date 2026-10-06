import { useState } from 'react';
import { Video, FileText } from 'lucide-react';
import Button from '../../components/Button.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';

export default function LessonLearningRecord({lesson}) {
  const {saveLessonLearningRecord,submitTutorReview,twoWayReviews=[]}=useDemoDomain();
  const [progress,setProgress]=useState(lesson.progress || '');
  const [materials,setMaterials]=useState(lesson.materials || []);
  const [rating,setRating]=useState('5'); const [comment,setComment]=useState('');
  const [message,setMessage]=useState('');const [error,setError]=useState('');
  const reviewed=twoWayReviews.some(r=>r.lessonId===lesson.id && r.reviewerRole==='tutor');
  const [meeting,setMeeting]=useState(false);
  async function upload(files) {
    setError('');
    if([...files].some(f=>f.size>1024*1024)){setError('Mỗi tài liệu demo phải nhỏ hơn 1 MB.');return;}
    const additions=await Promise.all([...files].map(file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({name:file.name,type:file.type,size:file.size,dataUrl:reader.result});reader.onerror=reject;reader.readAsDataURL(file);} )));
    setMaterials(current=>[...current,...additions]);
  }
  function save(){const result=saveLessonLearningRecord(lesson.id,{progress,materials});if(result?.error)setError(result.error);else setMessage('Đã lưu tiến độ và tài liệu buổi học.');}
  function review(){const result=submitTutorReview({lessonId:lesson.id,tutorId:lesson.tutorId,learnerId:lesson.learnerId,studentAttitudeRating:Number(rating),punctualityRating:Number(rating),comment});if(result?.error)setError(result.error);else setMessage('Đã lưu đánh giá người học.');}
  return <section className="lesson-learning-record" aria-label="Thực hiện buổi dạy">
    <h3>Nội dung và tiến độ buổi học</h3>
    {['Online','online'].includes(lesson.format) || /online/i.test(lesson.place || '') ? <>
      <Button variant="secondary" onClick={()=>setMeeting(true)}><Video size={17}/>Vào phòng học Online demo</Button>
      {meeting&&<p role="status">Phòng học demo đã mở. Không kết nối Google Meet/Zoom thật.</p>}
    </>:null}
    <label>Nhận xét tiến độ buổi học<textarea value={progress} onChange={e=>setProgress(e.target.value)} rows={3}/></label>
    <label>Tài liệu và bài tập buổi học<input type="file" multiple accept=".pdf,.txt,.png,.jpg,.jpeg,.webp" onChange={e=>upload(e.target.files)}/></label>
    <ul>{materials.map((file,index)=><li key={`${file.name}-${index}`}><FileText size={16}/><a href={file.dataUrl} download={file.name}>{file.name}</a><button type="button" aria-label={`Bỏ tài liệu ${file.name}`} onClick={()=>setMaterials(current=>current.filter((_,i)=>i!==index))}>Bỏ</button></li>)}</ul>
    <Button variant="secondary" onClick={save}>Lưu tiến độ và tài liệu</Button>
    {lesson.status==='completed'&&lesson.learnerId&&<section aria-label="Đánh giá hai chiều"><h3>Đánh giá hai chiều</h3>{reviewed?<p>Đã lưu đánh giá người học.</p>:<>
      <label htmlFor="lesson-learner-rating">Đánh giá người học</label><select id="lesson-learner-rating" value={rating} onChange={e=>setRating(e.target.value)}>{[5,4,3,2,1].map(v=><option key={v} value={v}>{v} sao</option>)}</select>
      <label>Nhận xét về người học<textarea rows={3} value={comment} onChange={e=>setComment(e.target.value)}/></label>
      <Button variant="secondary" onClick={review} disabled={!comment.trim()}>Gửi đánh giá người học</Button>
    </>}</section>}
    {message&&<p role="status" className="flow-success">{message}</p>}{error&&<p role="alert" className="flow-error">{error}</p>}
  </section>;
}
