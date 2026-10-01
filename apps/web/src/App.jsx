import { Navigate, Route, Routes } from 'react-router-dom';
import LearnerSearch from './features/learner/LearnerSearch.jsx';
import TutorDashboard from './features/tutor/TutorDashboard.jsx';
import AdminDashboard from './features/admin/AdminDashboard.jsx';
import HomePage from './features/public/HomePage.jsx';
import LearnerLanding from './features/public/LearnerLanding.jsx';
import TutorLanding from './features/public/TutorLanding.jsx';
import { MyRequests, NewRequest, RequestDetail, TutorDetail } from './features/learner/LearnerPages.jsx';
import { TutorAvailability, TutorLessons, TutorProfile, TutorRequestDetail, TutorRequests } from './features/tutor/TutorPages.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/learner" element={<LearnerLanding />} />
      <Route path="/tutor" element={<TutorLanding />} />
      <Route path="/learner/search" element={<LearnerSearch />} />
      <Route path="/tutors/:id" element={<TutorDetail />} />
      <Route path="/requests/new" element={<NewRequest />} />
      <Route path="/requests" element={<MyRequests />} />
      <Route path="/requests/:id" element={<RequestDetail />} />
      <Route path="/tutor/dashboard" element={<TutorDashboard />} />
      <Route path="/tutor/profile" element={<TutorProfile />} />
      <Route path="/tutor/availability" element={<TutorAvailability />} />
      <Route path="/tutor/requests" element={<TutorRequests />} />
      <Route path="/tutor/requests/:id" element={<TutorRequestDetail />} />
      <Route path="/tutor/lessons" element={<TutorLessons />} />
      <Route path="/admin/dashboard" element={<AdminDashboard />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
