import { Link } from 'react-router-dom';
import useDemoDomain from '../domain/DemoDomainContext.jsx';

export default function LearnerStudyAddress() {
  const { learnerProfile } = useDemoDomain();
  const address = learnerProfile?.user_addresses?.find(row => row.id === learnerProfile.default_address_id);

  return address ? (
    <p className="learner-study-address">Địa chỉ học mặc định <strong>{address.address_line}</strong></p>
  ) : (
    <p className="learner-study-address"><Link to="/learner/profile">Thêm địa chỉ học trong hồ sơ</Link> để chọn học tại nhà.</p>
  );
}
