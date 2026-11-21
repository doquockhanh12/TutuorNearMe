import { weeklySlotLabel } from '../scheduling/weeklySchedule.js';
import { isApiMode } from '../../api/mode.js';
import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Send,
  Sparkles,
  ArrowLeft,
  Search,
  ShieldAlert,
  User,
  GraduationCap,
  X,
  PlusCircle,
  Clock,
} from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import Avatar from '../../components/Avatar.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import CustomOfferCard from './CustomOfferCard.jsx';
import OfferSessionPicker from './OfferSessionPicker.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import LearnerHeader from '../learner/LearnerHeader.jsx';
import TutorHeader from '../tutor/TutorHeader.jsx';
import TutorSidebar from '../tutor/TutorSidebar.jsx';
import TutorFooter from '../tutor/TutorFooter.jsx';
import '../tutor/tutor-stitch.css';
import '../tutor/tutor-messages-stitch.css';
import '../learner/learner-stitch.css';
import '../learner/learner-messages.css';
import { proposalLabel } from '../../data/tutorSchedule.js';
import './chat.css';

export default function MessagesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useDemoAuth();
  const { chatThreads = [], messages = [], profiles, availability, lessons, settings, tutorId, systemSettings, sendMessage, sendOffer, respondOffer, tutorOfferings = [], classPosts = [], setListQuery, loadConversations, openChat, prepareInvitation, activeChatThread, listMeta = {}, invitationOfferingsLoading = false, invitationOfferingsError = '' } = useDemoDomain();

  const isTutor = user ? user.role === 'tutor' : true;
  const isLearner = user ? user.role === 'learner' : false;
  const Conversation = isLearner ? 'section' : 'main';

  // Find relevant threads
  const relevantThreads = chatThreads.filter((th) => {
    if (!user) return false;
    return th.participants?.includes(user.id) || th.learnerId === user.id || th.tutorId === user.id;
  });
  const displayThreads = relevantThreads;

  const [activeThreadId, setActiveThreadId] = useState(() => searchParams.get('thread') || displayThreads[0]?.id);
  const [inputText, setInputText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isOfferModalOpen, setIsOfferModalOpen] = useState(false);
  const [mobileConversation, setMobileConversation] = useState(() => Boolean(searchParams.get('thread')));
  const [tutorMenuOpen, setTutorMenuOpen] = useState(false);
  const [threadFilter, setThreadFilter] = useState('all');

  // Custom offer form state
  const profile = profiles.find(item => item.id === tutorId);
  const [offeringId, setOfferingId] = useState('');
  const genericOffering = tutorOfferings.find(row => row.id === offeringId) || tutorOfferings.find(row => row.published && row.teachingFormats?.includes('online'));
  const [offerSubject, setOfferSubject] = useState(profile?.subjects?.[0] || '');
  const [offerGrade, setOfferGrade] = useState('');
  const [offerSessionsCount, setOfferSessionsCount] = useState(2);
  const [offerSessionFee, setOfferSessionFee] = useState(profile?.price || '');
  const [offerSchedule, setOfferSchedule] = useState('');
  const [offerProposals, setOfferProposals] = useState([]);
  const [offerError, setOfferError] = useState('');
  const [offerSending, setOfferSending] = useState(false);
  const [invitationPage, setInvitationPage] = useState(1);
  const invitationLoad = useRef(0);
  const offerDialogRef = useDialogFocus(() => setIsOfferModalOpen(false), isOfferModalOpen);
  const feePercent = Number(systemSettings?.platformFeePercent ?? 10);

  const messagesEndRef = useRef(null);

  const activeThread = displayThreads.find((th) => th.id === activeThreadId) || (activeChatThread?.id === activeThreadId ? activeChatThread : null) || displayThreads[0];
  const classBound = isApiMode() && Boolean(activeThread?.classPostId);
  const invitationClass = classBound ? classPosts.find(row => row.id === activeThread.classPostId) : null;
  const classOnline = invitationClass && ['online', 'Online'].includes(invitationClass.format);
  const classWeekly = invitationClass?.schedule?.weeklySlots;
  const classSlots = classWeekly || invitationClass?.slots || invitationClass?.proposals || [];
  const classSessionCount = classWeekly ? invitationClass.schedule.totalLessons : classSlots.length;
  const invitationSlotLabel = row => row.weekday ? weeklySlotLabel(row) : proposalLabel(row);
  const classOfferings = tutorOfferings.filter(row => row.published && row.subjectId === invitationClass?.discipline_id && row.teachingFormats?.includes('online') &&
    (invitationClass.class_post_education_levels || []).every(level => row.educationLevelIds?.includes(level.education_level_id)));
  const fixedOffering = classBound ? classOfferings.find(row => row.id === offeringId) : genericOffering;
  const weeklyProposals = (fixedOffering?.schedule?.weeklySlots || []).map(slot => ({ ...slot, start: Number(slot.startsAt.slice(0, 2)) * 60 + Number(slot.startsAt.slice(3)), end: Number(slot.startsAt.slice(0, 2)) * 60 + Number(slot.startsAt.slice(3)) + slot.sessionMinutes }));
  const invitationFee = classBound ? invitationClass?.feePerSessionMinor : fixedOffering?.feePerSessionMinor;
  const invitationSchedule = classBound ? classSlots : offerProposals;
  const classInvitationError = !classBound ? '' : !invitationClass ? 'Không tải được lớp học của hội thoại.' : !classOnline ? 'Lời mời lớp trực tiếp cần địa chỉ hợp lệ; giao diện chưa hỗ trợ.' : invitationClass.status !== 'open' || invitationClass.moderationStatus !== 'approved' ? 'Lớp học không còn mở hoặc chưa được duyệt.' : !classSlots.length ? 'Lớp học chưa có lịch cụ thể.' : '';
  const loadInvitationPage = async (page, selectedOfferingId) => {
    const revision = ++invitationLoad.current;
    setInvitationPage(page); setOfferError(''); setOfferingId(''); setOfferProposals([]);
    const result = await prepareInvitation?.(activeThread, selectedOfferingId, page);
    if (revision !== invitationLoad.current) return;
    if (!result?.ok) { setOfferError(result?.error || 'Chưa tải được gói môn dạy.'); return; }
    setOfferingId(classBound && !selectedOfferingId ? '' : result.selectedOfferingId || '');
  };


  const getOtherParticipant = (thread) => {
    if (!thread) return { name: 'Người dùng', role: '' };
    if (thread.kind === 'support') return { name: 'Hỗ trợ TutorNearMe', role: 'Kênh hỗ trợ demo' };
    if (isLearner) {
      return { name: thread.tutorName || 'Gia sư', role: 'Gia sư' };
    }
    if (isTutor) {
      return { name: thread.learnerName || 'Học viên', role: 'Học viên' };
    }
    return { name: thread.tutorName || thread.learnerName || 'Đối tác', role: 'Thành viên' };
  };

  useEffect(() => {
    if (isApiMode()) loadConversations?.();
  }, [loadConversations]);
  useEffect(() => {
    if (isApiMode() && activeThread?.id) openChat?.(activeThread.id);
  }, [activeThread?.id, openChat]);
  useEffect(() => {
    if (!isApiMode()) return;
    const timer = setTimeout(() => setListQuery?.('conversations', { q: searchQuery || undefined, page: 1 }), 250);
    return () => clearTimeout(timer);
  }, [searchQuery, setListQuery]);
  const activeParticipant = getOtherParticipant(activeThread);

  const threadMessages = activeThread ? messages.filter((m) => m.threadId === activeThread.id) : [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [threadMessages.length]);

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!inputText.trim() || !activeThread?.id) return;
    const result = await sendMessage(activeThread.id, inputText.trim());
    if (result?.error) { setOfferError(result.error); return; }
    setInputText('');
  };

  const handleSendOfferSubmit = async (e) => {
    e.preventDefault();
    if (offerSending || isApiMode() && (invitationOfferingsLoading || invitationOfferingsError)) return;
    if (!activeThread?.id) return;
    if (classInvitationError) { setOfferError(classInvitationError); return; }
    if (!classBound && (isApiMode() ? !offerProposals.length : offerProposals.length !== Number(offerSessionsCount))) { setOfferError('Chọn đủ số buổi học cụ thể trước khi gửi đề xuất.'); return; }
    setOfferSending(true);
    try {
    const result = await sendOffer(activeThread.id, {
      ...(isApiMode() ? { offeringId: fixedOffering?.id } : {}),
      subject: offerSubject,
      grade: offerGrade,
      sessionsCount: classBound ? classSessionCount : isApiMode() ? offerProposals.length * 4 : Number(offerSessionsCount),
      sessionFee: isApiMode() ? invitationFee : Number(offerSessionFee),
      scheduleSummary: invitationSchedule.map(row => isApiMode() ? invitationSlotLabel(row) : proposalLabel(row)).join(' · '),
      proposals: invitationSchedule,
    });
    if (result?.error) { setOfferError(result.error); return; }
    setIsOfferModalOpen(false);
    } finally { setOfferSending(false); }
  };

  const filteredThreads = isApiMode() ? displayThreads : displayThreads.filter((th) => {
    const other = getOtherParticipant(th);
    return (
      (other.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (th.lastMessageText || '').toLowerCase().includes(searchQuery.toLowerCase())) &&
      (!isTutor || threadFilter !== 'unread' || Number(th.unreadCountTutor) > 0)
    );
  });

  const backLink = isTutor ? '/tutor/dashboard' : isLearner ? '/learner/dashboard' : '/';

  return (
    <div className={`messages-page-wrapper ${isLearner ? 'public-page--learner learner-stitch learner-messages-stitch' : isTutor ? 'tutor-stitch tutor-messages-stitch' : ''}`}>
      {/* Top Header Bar */}
      {isTutor && tutorMenuOpen && <><TutorSidebar open onClose={() => setTutorMenuOpen(false)} /><button className="workspace-scrim" aria-label="Đóng điều hướng" onClick={() => setTutorMenuOpen(false)} /></>}
      {isLearner ? <LearnerHeader stitch /> : isTutor ? <TutorHeader onOpen={() => setTutorMenuOpen(true)} /> : <header className="messages-topbar">
        <Link to="/" className="messages-topbar__brand">
          <GraduationCap size={26} color="var(--brand-primary)" />
          <span>TutorNearMe <small style={{ fontSize: '0.75rem', color: '#52617c', fontWeight: 600 }}>· Trò chuyện</small></span>
        </Link>
        <div className="messages-topbar__actions">
          <Link to={backLink} className="messages-topbar__back-btn">
            <ArrowLeft size={16} /> Quay lại bảng điều khiển
          </Link>
          {user && (
            <Avatar
              initials={(user.fullName || user.username).split(' ').slice(-2).map((w) => w[0]).join('')}
              name={user.fullName || user.username}
              size="sm"
            />
          )}
        </div>
      </header>}

      {/* 2-Column Chat Layout */}
      <div className="messages-container" id={isLearner ? 'main-content' : undefined} role={isLearner ? 'main' : undefined} tabIndex={isLearner ? -1 : undefined}>
        {/* Left Column: Threads List */}
        <aside className={`chat-threads-sidebar ${mobileConversation ? 'mobile-hidden' : ''}`}>
          <div className="chat-threads-header">
            <div className="chat-threads-header__top">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><TNMIcon name="messages" size={26} /><h2 className="chat-threads-header__title">{isTutor ? 'Đoạn chat' : 'Tin nhắn'}</h2></div>
              {isTutor && <span className="tutor-stitch-badge tutor-stitch-badge--primary">{displayThreads.length} hội thoại</span>}
            </div>
            <div className="chat-threads-search">
              <Search size={16} color="#69768d" />
              <input
                type="text"
                placeholder="Tìm đoạn chat..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Tìm kiếm cuộc trò chuyện"
              />
            </div>
          </div>

          {isTutor && <div className="tutor-chat-filters" aria-label="Lọc hội thoại"><button aria-pressed={threadFilter === 'all'} onClick={() => setThreadFilter('all')}>Tất cả</button><button disabled={isApiMode()} title={isApiMode() ? 'API chưa cung cấp trạng thái đã đọc' : undefined} aria-pressed={threadFilter === 'unread'} onClick={() => setThreadFilter('unread')}>Chưa đọc ({isApiMode() ? 'chưa hỗ trợ' : displayThreads.filter(th => Number(th.unreadCountTutor) > 0).length})</button></div>}

          <ul className="chat-threads-list" role="list">
            {(isLearner || isTutor) && !filteredThreads.length && <li className="chat-empty-state" style={{ display: 'grid', placeItems: 'center', textAlign: 'center', padding: '32px 16px', gap: '8px' }}><TNMIcon name="empty_messages" size={44} /><p style={{ margin: 0 }}>{searchQuery || threadFilter === 'unread' ? 'Không có hội thoại phù hợp. Thử bộ lọc khác.' : isApiMode() ? 'Chưa có hội thoại. Chọn một gia sư để bắt đầu trao đổi.' : 'Chưa có hội thoại. Chọn một lớp để bắt đầu trao đổi demo.'}</p></li>}
            {filteredThreads.map((th) => {
              const other = getOtherParticipant(th);
              const initials = other.name.split(' ').slice(-2).map((w) => w[0]).join('') || 'TN';
              const unread = isLearner ? th.unreadCountLearner : th.unreadCountTutor;
              const isActive = th.id === activeThread?.id;

              return (
                <li key={th.id}>
                  <button
                    type="button"
                    className={`chat-thread-item ${isActive ? 'active' : ''} ${unread > 0 ? 'has-unread' : ''}`}
                    onClick={() => { setActiveThreadId(th.id); setMobileConversation(true); }}
                  >
                    <div className="chat-thread-item__avatar">
                      <Avatar initials={initials} name={other.name} size="md" tone={isLearner ? 'blue' : 'green'} />
                    </div>
                    <div className="chat-thread-item__content">
                      <div className="chat-thread-item__top">
                        <span className="chat-thread-item__name">{other.name}</span>
                        <span className="chat-thread-item__time">
                          {th.lastMessageAt ? new Date(th.lastMessageAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : ''}
                        </span>
                      </div>
                      <div className="chat-thread-item__preview">
                        <p className="chat-thread-item__snippet">{th.lastMessageText || 'Chưa có tin nhắn'}</p>
                        {unread > 0 && <span className="chat-unread-badge">{unread}</span>}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
          {isApiMode() && <ApiPagination resource="conversations" label="Danh sách hội thoại" />}
        </aside>

        {offerError && <p className="offer-error" role="alert">{offerError}</p>}
        {/* Right Column: Conversation Window */}
        <Conversation className={`chat-conversation-area ${mobileConversation ? 'mobile-active' : ''}`}>
          {!activeThread && <div style={{ display: 'grid', placeItems: 'center', textAlign: 'center', padding: '48px 24px', gap: '12px' }}><TNMIcon name="empty_messages" size={56} /><p className="chat-empty-state" role="status" style={{ margin: 0 }}>Chưa có cuộc trò chuyện. Chọn một gia sư hoặc ứng viên để bắt đầu.</p></div>}
          {/* Conversation Top Header */}
          <div className="chat-conversation-header">
            <button type="button" className="chat-mobile-back icon-button" aria-label="Trở lại danh sách hội thoại" onClick={() => setMobileConversation(false)}><ArrowLeft size={20} /></button>
            <div className="chat-conversation-header__user">
              <Avatar
                initials={activeParticipant.name.split(' ').slice(-2).map((w) => w[0]).join('') || 'TN'}
                name={activeParticipant.name}
                size="md"
              />
              <div className="chat-conversation-header__info">
                <h3>{activeParticipant.name}</h3>
                <p>
                  {!isTutor && <span className="online-dot" aria-hidden="true" />}
                  <span>{activeParticipant.role} · {isApiMode() ? 'Tin nhắn đã lưu trên máy chủ' : (isLearner || isTutor) ? 'Hội thoại demo' : 'Trực tuyến'}</span>
                </p>
              </div>
            </div>

            <div className="chat-conversation-header__actions">
              {isTutor && (
                <button
                  type="button"
                  className="btn-send-offer-action"
                  onClick={() => { setOfferError(''); setIsOfferModalOpen(true); if (isApiMode()) loadInvitationPage(1); }}
                  aria-label="Gửi Đề xuất Học phí"
                  title={isApiMode() ? 'Lời mời học cố định lưu tại local backend' : 'Kế hoạch học mẫu, chỉ lưu trên trình duyệt'}
                >
                  <TNMIcon name="custom_offer_chat" size={18} />
                  <span>{isApiMode() ? 'Lời mời học cố định' : 'Lời mời học demo'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Yellow Safety Warning Box */}
          <div className="chat-safety-warning-banner" role="alert">
            <ShieldAlert className="safety-warning-icon" size={22} aria-hidden="true" />
            <div className="safety-warning-content">
              <strong>CẢNH BÁO AN TOÀN:</strong> {isApiMode() ? 'Môi trường local sử dụng tiền thử nghiệm, không có giá trị thật. Chưa hỗ trợ ký quỹ hoặc thanh toán.' : <>Không chuyển khoản ngoài nền tảng. Ký quỹ ở đây chỉ là mô phỏng frontend; <strong>không chuyển tiền thật</strong> trong bản demo.</>}
            </div>
          </div>

          {/* Quick Action Bar for Tutor */}
          {isTutor && (
            <div className="chat-quick-actions-bar">
              <Link to="/tutor/classes">Lớp & tài liệu</Link>
              <Link to="/tutor/timetable">Lịch dạy</Link>
              <Link to="/tutor/requests">Yêu cầu học</Link>
            </div>
          )}

          {/* Messages Stream */}
          <div className="chat-messages-stream">
            <div className="chat-date-separator">
              <span>{isLearner ? 'Tin nhắn đã lưu' : 'Hôm nay'}</span>
            </div>

            {threadMessages.map((msg) => {
              const isMine = user ? msg.senderId === user.id : msg.senderRole === (isTutor ? 'tutor' : 'learner');

              if (msg.type === 'custom_offer') {
                return (
                  <div key={msg.id} className={`chat-bubble-row ${isMine ? 'mine' : 'theirs'}`}>
                    <CustomOfferCard
                      message={msg}
                      onRespond={respondOffer}
                      isLearner={isLearner}
                    />
                  </div>
                );
              }

              return (
                <div key={msg.id} className={`chat-bubble-row ${isMine ? 'mine' : 'theirs'}`}>
                  <div className="chat-bubble">
                    <div className="chat-bubble__text">{msg.text}</div>
                    <span className="chat-bubble__time">
                      {msg.createdAt ? new Date(msg.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : ''}
                    </span>
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {isApiMode() && activeThread && <ApiPagination resource="messages" label="Tin nhắn trong hội thoại" />}
          {/* Message Input Area */}
          <div className="chat-input-area">
            <form className="chat-input-form" onSubmit={handleSendMessage}>
              <input
                type="text"
                placeholder="Nhập tin nhắn..."
                value={inputText}
                disabled={!activeThread}
                onChange={(e) => setInputText(e.target.value)}
                aria-label="Nội dung tin nhắn"
              />
              <button type="submit" className="chat-send-btn" disabled={!inputText.trim()}>
                <Send size={16} aria-hidden="true" /> Gửi
              </button>
            </form>
          </div>
        </Conversation>
        {isTutor && <aside className="tutor-chat-context" aria-label="Thông tin lớp học trong hội thoại">
          <div className="tutor-chat-context__person"><TNMIcon name="student_message" size={32} style={{ margin: '0 auto 8px' }} /><Avatar initials={activeParticipant.name.split(' ').slice(-2).map(word => word[0]).join('')} name={activeParticipant.name} size="xl" /><h2>{activeThread ? activeParticipant.name : 'Hộp thư của bạn'}</h2><p>{activeParticipant.role}</p></div>
          <section><h3>Thông tin hội thoại</h3><dl><div><dt>Người học</dt><dd>{activeThread?.learnerName || 'Chưa chọn'}</dd></div><div><dt>Lớp học</dt><dd>{activeThread?.classPostId || 'Trao đổi trực tiếp'}</dd></div></dl><p>Không có số điện thoại hoặc địa chỉ được chia sẻ trong dữ liệu hội thoại này.</p></section>
          <h3>Nghiệp vụ dạy học</h3><Link to="/tutor/classes">Quản lý lớp & tài liệu <span>›</span></Link><Link to="/tutor/timetable">Ghi nhận & nhật ký buổi học <span>›</span></Link><Link to="/tutor/requests">Theo dõi yêu cầu học <span>›</span></Link>
          <section><h3>{isApiMode() ? 'Hội thoại API local' : 'Bản demo giao diện'}</h3><p>{isApiMode() ? 'Tin nhắn được lưu trên máy chủ. Chưa hỗ trợ cập nhật realtime hoặc gửi tệp. Lời mời dùng offering và học phí niêm yết cố định.' : 'Tin nhắn lưu trên trình duyệt. Chưa kết nối chat realtime hoặc gửi tệp. Học phí production cố định theo lớp; biểu mẫu kế hoạch cũ chỉ dùng để kiểm tra demo.'}</p></section>
        </aside>}
        {isLearner && <aside className="learner-chat-context" aria-label="Thông tin hội thoại"><TNMIcon name="messages" size={32} style={{ margin: '0 auto 8px' }} /><Avatar initials={activeParticipant.name.split(' ').slice(-2).map(word => word[0]).join('')} name={activeParticipant.name} size="xl" /><h2>{activeThread ? activeParticipant.name : 'Hộp thư của bạn'}</h2><p>{activeThread ? activeParticipant.role : 'Chọn một hội thoại để bắt đầu'}</p><Link className="button button--primary" to="/learner/schedule">Xem lịch học</Link><Link className="button button--secondary" to="/learner/my-classes">Quản lý lớp học</Link><section><h3>{isApiMode() ? 'Trao đổi qua API local' : 'Trao đổi trong bản demo'}</h3><p>{isApiMode() ? 'Tin nhắn và lời mời được lưu trên máy chủ. Chưa hỗ trợ gửi tệp hoặc cập nhật realtime.' : 'Tin nhắn và đề xuất được lưu trên trình duyệt này. Chưa có API chat, gửi tệp hoặc cập nhật realtime.'}</p></section><Link to="/requests">Theo dõi yêu cầu học</Link><Link to="/help">Trợ giúp & an toàn</Link></aside>}
      </div>
      {isTutor && <TutorFooter compact />}

      {/* Modal: Create Custom Offer */}
      {isOfferModalOpen && (
        <div className="custom-offer-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="offer-modal-title">
          <div className="custom-offer-modal" ref={offerDialogRef} tabIndex={-1}>
            <div className="custom-offer-modal__header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}><TNMIcon name="custom_offer_chat" size={28} /><h3 id="offer-modal-title" style={{ margin: 0 }}>{isApiMode() ? 'Lời mời học cố định' : isTutor ? 'Lời mời học · demo cũ' : 'Gửi Đề xuất Học phí (Custom Offer)'}</h3></div>
              <button
                type="button"
                className="custom-offer-modal__close"
                onClick={() => setIsOfferModalOpen(false)}
                aria-label="Đóng modal"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSendOfferSubmit}>
              {isTutor && <p className="tutor-chat-demo-note">{isApiMode() ? classBound ? 'Lời mời giữ nguyên học phí, hình thức và toàn bộ lịch do người học đăng. Không chọn lại slot hoặc thương lượng.' : 'Chọn gói môn dạy và lịch đề xuất riêng. Mỗi buổi trong tuần lặp lại 4 tuần; lịch chính thức chờ kết quả tối ưu của máy chủ.' : 'Biểu mẫu mẫu chưa kết nối offering và giá niêm yết của API. Không dùng để thương lượng học phí hoặc chuyển tiền thật.'}</p>}
              <div className="custom-offer-modal__form">
                <div className="offer-form-row">
                  <div className="offer-form-group" style={isApiMode() ? { minWidth: 0 } : undefined}>
                    <label htmlFor="offer-subject">Môn học</label>
                    {isApiMode() ? <select id="offer-subject" disabled={invitationOfferingsLoading || offerSending} style={{ width: '100%', minWidth: 0 }} value={classBound ? offeringId : fixedOffering?.id || ''} onChange={event => loadInvitationPage(invitationPage, event.target.value || undefined)} required={!classBound}><option value="">{classBound ? 'Theo lớp đã đăng' : 'Chọn gói đã công bố'}</option>{(classBound ? classOfferings : tutorOfferings.filter(row => row.published && row.teachingFormats?.includes('online'))).map(row => <option key={row.id} value={row.id}>{row.title}</option>)}</select> : <input
                      id="offer-subject"
                      type="text"
                      value={offerSubject}
                      onChange={(e) => setOfferSubject(e.target.value)}
                      placeholder="Ví dụ: Toán, Tiếng Anh..."
                      required
                    />}
                  </div>
                  <div className="offer-form-group" style={isApiMode() ? { minWidth: 0 } : undefined}>
                    <label htmlFor="offer-grade">Khối lớp / Trình độ</label>
                    <input
                      id="offer-grade"
                      type="text"
                      value={isApiMode() ? (classBound ? invitationClass?.grade || invitationClass?.subject || '' : fixedOffering?.subjectName || '') : offerGrade} readOnly={isApiMode()}
                      onChange={(e) => setOfferGrade(e.target.value)}
                      placeholder="Ví dụ: Lớp 8, IELTS 6.5..."
                      required
                    />
                  </div>
                </div>

{isApiMode() && <><ApiPagination meta={listMeta.invitationOfferings} onPageChange={page => loadInvitationPage(page)} disabled={invitationOfferingsLoading || offerSending} label="Phân trang gói môn dạy cho lời mời" />{invitationOfferingsLoading && <p role="status">Đang tải gói môn dạy…</p>}{invitationOfferingsError && <button type="button" disabled={invitationOfferingsLoading || offerSending} onClick={() => loadInvitationPage(invitationPage)}>Thử tải lại trang gói môn dạy</button>}</>}
                <div className="offer-form-row">
                  <div className="offer-form-group">
                    <label htmlFor="offer-sessions">Số buổi học</label>
                    <input
                      id="offer-sessions"
                      type="number"
                      min="1"
                      max="100"
                      value={classBound ? classSessionCount : isApiMode() ? offerProposals.length * 4 : offerSessionsCount} readOnly={isApiMode()}
                      onChange={(e) => setOfferSessionsCount(Math.max(1, Number(e.target.value)))}
                      required
                    />
                  </div>
                  <div className="offer-form-group">
                    <label htmlFor="offer-fee">Học phí / buổi (VNĐ)</label>
                    <input
                      id="offer-fee"
                      type={isApiMode() ? 'text' : 'number'}
                      min="50000"
                      step="10000"
                      value={isApiMode() ? invitationFee || '' : offerSessionFee} readOnly={isApiMode()}
                      onChange={(e) => setOfferSessionFee(Number(e.target.value))}
                      required
                    />
                  </div>
                </div>

                {classBound ? <div className="offer-session-list">{classInvitationError ? <p role="alert">{classInvitationError}</p> : classSlots.map((row, index) => <p key={row.id || index}>{invitationSlotLabel(row)}</p>)}</div> : isApiMode() ? <div className="offer-session-list">{weeklyProposals.map(row => <label key={row.id}><input type="checkbox" checked={offerProposals.some(item => item.id === row.id)} onChange={event => setOfferProposals(previous => event.target.checked ? [...previous, row] : previous.filter(item => item.id !== row.id))} />{weeklySlotLabel(row)}</label>)}{!weeklyProposals.length && <p>Gói môn dạy chưa có lịch đề xuất hằng tuần.</p>}</div> : <OfferSessionPicker tutorId={tutorId} availability={availability} lessons={lessons} duration={settings?.[tutorId]?.sessionMinutes} selected={offerProposals} onChange={setOfferProposals} limit={Number(offerSessionsCount)} />}
                {(offerError || invitationOfferingsError) && <p role="alert" className="offer-error">{offerError || invitationOfferingsError}</p>}
                <div className="offer-form-group">
                  <label htmlFor="offer-schedule">Lịch học dự kiến</label>
                  <input
                    id="offer-schedule"
                    type="text"
                    value={isApiMode() ? invitationSchedule.map(invitationSlotLabel).join(' · ') : offerSchedule} readOnly={isApiMode()}
                    onChange={(e) => setOfferSchedule(e.target.value)}
                    placeholder="Ví dụ: Thứ 3 & Thứ 5 (18:30 - 20:00)"
                    required
                  />
                </div>

                {/* Calculation preview */}
                <div className="offer-calc-box">{isApiMode() ? <p>Học phí cố định: {invitationFee ? BigInt(invitationFee).toLocaleString('vi-VN') : 'Chưa chọn'} đ / buổi. Xác nhận sẽ giữ học phí và gửi lịch để tối ưu; chờ kết quả ghép lớp trước khi xem lịch là chính thức.</p> : <>
                  <div className="offer-calc-row">
                    <span>Đơn giá buổi học:</span>
                    <span>{Number(offerSessionFee).toLocaleString('vi-VN')} đ × {offerSessionsCount} buổi</span>
                  </div>
                  <div className="offer-calc-row">
                    <span>Phí sàn TutorNearMe ({feePercent}%):</span>
                    <span>-{(Math.round(offerSessionsCount * offerSessionFee * feePercent / 100)).toLocaleString('vi-VN')} đ</span>
                  </div>
                  <div className="offer-calc-row">
                    <span>Gia sư thực nhận:</span>
                    <span style={{ fontWeight: 700 }}>
                      {(offerSessionsCount * offerSessionFee - Math.round(offerSessionsCount * offerSessionFee * feePercent / 100)).toLocaleString('vi-VN')} đ
                    </span>
                  </div>
                  <div className="offer-calc-row total">
                    <span>Tổng tiền cọc ký quỹ (Escrow Hold):</span>
                    <span>{(offerSessionsCount * offerSessionFee).toLocaleString('vi-VN')} đ</span>
                  </div>
                </>}</div>
              </div>

              <div className="custom-offer-modal__footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsOfferModalOpen(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="btn-modal-submit" disabled={offerSending || Boolean(classInvitationError) || isApiMode() && (invitationOfferingsLoading || Boolean(invitationOfferingsError) || !classBound && !fixedOffering?.schedule)}>
                  Xác nhận gửi đề xuất
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
