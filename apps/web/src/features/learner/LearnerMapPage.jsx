import { useLayoutEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, MapPin } from 'lucide-react';
import LearnerHeader from './LearnerHeader.jsx';
import './search.css';

export default function LearnerMapPage() {
  useLayoutEffect(() => { window.scrollTo({ top:0, behavior:'instant' }); }, []);
  return <div className="public-page public-page--learner learner-search-page density-comfortable"><LearnerHeader /><main className="learner-container learner-map-page"><Link className="flow-back" to="/learner/search"><ArrowLeft size={17} /> Trở về tìm gia sư</Link><h1>Bản đồ gia sư gần bạn</h1><section className="learner-empty"><MapPin size={32} /><h2>Bản đồ đang chờ dữ liệu khu vực công khai</h2><p>API hiện chưa cung cấp tọa độ hoặc khoảng cách. Bản đồ và lọc bán kính chưa khả dụng; bạn có thể tìm theo tên, môn học và hình thức học.</p><Link className="button button--primary" to="/learner/search">Tìm gia sư</Link></section></main></div>;
}
