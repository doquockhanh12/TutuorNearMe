import { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Clock,
  Banknote,
  Check,
  Edit2,
  Trash2,
  Globe,
  Home,
  X,
} from 'lucide-react';
import {
  fetchTutorOfferings,
  fetchTutorOffering,
  createTutorOffering,
  updateTutorOffering,
  deleteTutorOffering,
} from '../../api/tutorOfferings.js';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import WeeklyScheduleFields from '../scheduling/WeeklyScheduleFields.jsx';
import { emptyWeeklySchedule, weeklyScheduleError } from '../scheduling/weeklySchedule.js';
import { isApiMode } from '../../api/mode.js';
import { canonicalPostClassCatalog } from '../../data/canonicalDemoData.js';
import { tutorFeeInput, tutorMoney } from '../../api/tutor.js';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import ApiPagination from '../../components/ApiPagination.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import {
  ScrollReveal,
  StaggerGroup,
  StaggerItem,
} from '../../design-system/motion/MotionSystem.jsx';

const formatIcons = { online: Globe, in_person: Home };
const formatOptions = canonicalPostClassCatalog.tutorFormatOptions.map((item) => ({
  ...item,
  icon: formatIcons[item.id] || Globe,
}));

function normalizeOfferingFormatId(fmt = '') {
  const lower = String(fmt).trim().toLowerCase();
  if (lower.includes('online') || lower.includes('trực tuyến')) return 'online';
  return 'in_person';
}

function adaptDomainOffering(o = {}, subjects = []) {
  const subjName = o.subject || o.subjectName || o.subjects?.[0] || 'Môn học';
  const subjObj = subjects.find((s) => s.id === o.subjectId || s.name === subjName);
  return {
    ...o,
    title: o.classTitle || o.title || `${subjName} · Khóa 4 tuần`,
    subjectId: o.subjectId || subjObj?.id || '',
    subjectName: subjName,
    description: o.description || o.intro || '',
    feePerSessionMinor: Number(o.feePerSessionMinor ?? o.price ?? 0),
    sessionMinutes: Number(o.sessionMinutes) || 90,
    teachingFormats: Array.isArray(o.teachingFormats) && o.teachingFormats.length
      ? o.teachingFormats.map(normalizeOfferingFormatId)
      : (o.formats || []).map(normalizeOfferingFormatId),
    published: o.published !== false,
    status: o.published === false ? 'archived' : o.status || 'active',
  };
}

function offeringReadError(result, fallback) {
  const message = result.error || fallback;
  return result.requestId ? `${message} Mã yêu cầu: ${result.requestId}` : message;
}

export default function TutorOfferingsSection() {
  const domain = useDemoDomain();
  const { user } = useDemoAuth();
  const apiMode = isApiMode();
  const availableSubjects = apiMode
    ? domain.subjects || []
    : canonicalPostClassCatalog.tutorAvailableSubjects;
  const availableLevels = apiMode
    ? domain.educationLevels || []
    : canonicalPostClassCatalog.tutorAvailableLevels;
  const [apiOfferings, setApiOfferings] = useState([]);
  const [pageMeta, setPageMeta] = useState(null);
  const [loading, setLoading] = useState(apiMode);
  const [listError, setListError] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingOffering, setEditingOffering] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [feedbackError, setFeedbackError] = useState(false);

  const demoOfferings = useMemo(
    () =>
      (domain.tutorOfferings || [])
        .filter(
          (o) =>
            o.tutorId === domain.tutorId ||
            (user?.id && (o.tutorAccountId === user.id || o.accountId === user.id)),
        )
        .map((o) => adaptDomainOffering(o, availableSubjects)),
    [domain.tutorOfferings, domain.tutorId, user?.id, availableSubjects],
  );
  const offerings = apiMode ? apiOfferings : demoOfferings;

  useEffect(() => {
    if (apiMode) loadOfferings();
    else setLoading(false);
  }, [apiMode]);

  const loadOfferings = async (page = pageMeta?.page || 1) => {
    if (!apiMode) return;
    setLoading(true);
    const res = await fetchTutorOfferings({ page, limit: 20 });
    if (res.ok) {
      setListError('');
      setApiOfferings(res.data || []);
      setPageMeta(res.meta);
    } else {
      setListError(offeringReadError(res, 'Không tải được gói môn dạy.'));
    }
    setLoading(false);
  };

  const handleOpenCreate = () => {
    setEditingOffering(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = async (offering) => {
    setFeedback('');
    const detail = apiMode ? await fetchTutorOffering(offering.id) : { ok: true, data: offering };
    if (!detail.ok) {
      setFeedbackError(true);
      setFeedback(offeringReadError(detail, 'Chưa tải được gói môn dạy để chỉnh sửa.'));
      return;
    }
    setEditingOffering(detail.data);
    setIsModalOpen(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Lưu trữ gói môn dạy này? Dữ liệu lịch sử được giữ nguyên.')) return;
    if (!apiMode) {
      const res = domain.deleteOffering ? domain.deleteOffering(id) : { error: 'Không xóa được gói môn dạy.' };
      if (res?.error) {
        setFeedbackError(true);
        setFeedback(res.error);
      } else {
        setFeedbackError(false);
        setFeedback('Đã lưu trữ gói môn dạy.');
        setTimeout(() => setFeedback(''), 3000);
      }
      return;
    }
    const res = await deleteTutorOffering(id);
    if (res.ok) {
      setApiOfferings((prev) => prev.filter((o) => o.id !== id));
      setFeedbackError(false);
      setFeedback('Đã lưu trữ gói môn dạy.');
      await loadOfferings();
      setTimeout(() => setFeedback(''), 3000);
    } else {
      setFeedbackError(true);
      setFeedback(res.error || 'Yêu cầu không thành công.');
    }
  };

  const handleTogglePublish = async (offering) => {
    const nextPublished = !offering.published;
    if (!apiMode) {
      const res = domain.updateOffering
        ? domain.updateOffering(offering.id, { published: nextPublished })
        : { error: 'Không cập nhật được trạng thái gói môn.' };
      if (res?.error) {
        setFeedbackError(true);
        setFeedback(res.error);
      } else {
        setFeedbackError(false);
        setFeedback(nextPublished ? 'Đã công bố gói môn.' : 'Đã lưu trữ gói môn.');
        setTimeout(() => setFeedback(''), 3000);
      }
      return;
    }
    const res = await updateTutorOffering(offering.id, { published: nextPublished });
    if (res.ok) {
      const publicationMessage = res.data.published ? 'Đã công bố gói môn.' : ({
        pending: 'Gói môn dạy đang chờ kiểm duyệt.',
        rejected: 'Gói môn dạy chưa được duyệt. Hãy kiểm tra nội dung trước khi gửi lại.',
      }[res.data.moderation_status] ?? 'Gói môn dạy chưa được công bố.');
      setFeedbackError(false);
      setFeedback(nextPublished ? publicationMessage : 'Đã lưu trữ gói môn.');
      await loadOfferings();
      setTimeout(() => setFeedback(''), 3000);
    } else {
      setFeedbackError(true);
      setFeedback(res.code === 'OFFERING_SCHEDULE_REQUIRED'
        ? 'Thêm lịch dạy hằng tuần trước khi công bố gói môn.'
        : res.error || 'Yêu cầu không thành công.');
    }
  };

  const handleSaveOffering = async (formData) => {
    if (!apiMode) {
      const levelNames = availableLevels
        .filter((l) => (formData.educationLevelIds || []).includes(l.id))
        .map((l) => l.name);
      const res = editingOffering
        ? domain.updateOffering?.(editingOffering.id, { ...formData, levels: levelNames.length ? levelNames : undefined })
        : domain.createOffering?.({ ...formData, levels: levelNames.length ? levelNames : ['THCS', 'THPT'] });
      if (res?.error || !res?.ok) {
        return { ok: false, error: res?.error || 'Không lưu được gói môn dạy.' };
      }
      setFeedbackError(false);
      setFeedback(editingOffering ? 'Đã cập nhật gói môn dạy.' : 'Đã tạo mới gói môn dạy.');
      setIsModalOpen(false);
      return { ok: true, data: res };
    }
    const { published, ...draft } = formData;
    const res = editingOffering
      ? await updateTutorOffering(editingOffering.id, draft)
      : await createTutorOffering({ ...draft, published });
    if (!res.ok) return res;
    await loadOfferings();
    await domain.refresh?.();
    setFeedbackError(false);
    setFeedback(editingOffering ? 'Đã cập nhật gói môn dạy.' : 'Đã tạo mới gói môn dạy.');
    setIsModalOpen(false);
    return res;
  };

  return (
    <ScrollReveal as="div" className="tutor-stitch-card" style={{ marginTop: '2rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem', flexWrap: 'wrap' }}>
            <TNMIcon name="offerings" size={36} animated />
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, margin: 0 }}>
              Gói môn dạy & Học phí
            </h2>
            <span
              className="tutor-stitch-badge tutor-stitch-badge--primary"
              style={{ fontSize: '0.75rem', padding: '0.2rem 0.5rem' }}
              title="Nguồn dữ liệu môn dạy"
            >
              {apiMode ? 'Dữ liệu API' : 'Đồng bộ tài khoản'}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--on-surface-variant)' }}>
            Mỗi gói môn dạy sở hữu mức học phí cố định và thời lượng buổi dạy riêng theo khóa 4 tuần.
          </p>
        </div>
        <button
          type="button"
          className="tutor-stitch-btn tutor-stitch-btn--primary"
          onClick={handleOpenCreate}
        >
          <Plus size={16} /> Thêm gói môn dạy mới
        </button>
      </div>

      {feedback && (
        <p
          role={feedbackError ? 'alert' : 'status'}
          style={{
            padding: '0.5rem 0.75rem',
            background: feedbackError ? 'var(--status-danger-bg, #fef2f2)' : 'var(--status-success-bg, #ecfdf5)',
            color: feedbackError ? 'var(--status-danger, #dc2626)' : 'var(--status-success, #065f46)',
            borderRadius: 'var(--radius-sm)',
            fontSize: '0.88rem',
            marginBottom: '1rem',
            border: `1px solid ${feedbackError ? 'var(--status-danger-border, #fecaca)' : 'var(--status-success-border, #a7f3d0)'}`,
          }}
        >
          {feedback}
        </p>
      )}

      {loading ? (
        <p style={{ color: 'var(--on-surface-variant)', fontSize: '0.9rem' }}>Đang tải danh sách môn dạy...</p>
      ) : listError ? (
        <div>
          <p role="alert">{listError}</p>
          <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" onClick={() => loadOfferings()}>Thử lại</button>
        </div>
      ) : offerings.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '2rem 1rem', background: 'var(--surface-container-low)', borderRadius: 'var(--radius-md)' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.75rem' }}><TNMIcon name="empty_offerings" size={80} animated /></div>
          <h3 style={{ margin: '0 0 0.25rem', fontSize: '1rem', fontWeight: 700 }}>Chưa có gói môn dạy nào</h3>
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--on-surface-variant)' }}>
            Hãy thêm ít nhất một môn dạy để học viên có thể tìm thấy bạn và gửi yêu cầu học.
          </p>
        </div>
      ) : (
        <StaggerGroup className="tutor-offerings-grid">
          {offerings.map((offering) => {
            const subject = availableSubjects.find((s) => s.id === offering.subjectId) || { name: offering.subjectName || 'Môn học' };
            const feeVnd = tutorMoney(offering.feePerSessionMinor);

            return (
              <StaggerItem
                as="div"
                key={offering.id}
                className="tutor-offering-card"
                style={{
                  border: '1px solid var(--surface-container-high, var(--surface-container))',
                  borderRadius: 'var(--radius-md)',
                  padding: '1.25rem',
                  background: offering.published ? 'var(--surface-bright, #ffffff)' : 'var(--surface-container-lowest)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  boxShadow: 'var(--shadow-sm, 0 1px 3px rgba(0,0,0,0.03))',
                  opacity: offering.published ? 1 : 0.78,
                  height: '100%',
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                    <span className="tutor-stitch-badge tutor-stitch-badge--secondary" style={{ fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <TNMIcon name="tutor_subject_offering" size={20} animated />
                      {subject.name}
                    </span>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        color: offering.published ? 'var(--status-success, #059669)' : 'var(--text-muted, #64748b)',
                      }}
                    >
                      {offering.published ? '● Đang mở tuyển sinh' : offering.status === 'archived' ? '○ Đã lưu trữ' : '○ Bản nháp'}
                    </span>
                  </div>

                  <h3 style={{ margin: '0.25rem 0 0.5rem', fontSize: '1.05rem', fontWeight: 800 }}>
                    {offering.title}
                  </h3>

                  {offering.description && (
                    <p style={{ margin: '0 0 0.75rem', fontSize: '0.82rem', color: 'var(--on-surface-variant)', lineHeight: 1.4 }}>
                      {offering.description}
                    </p>
                  )}

                  <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', margin: '0.75rem 0', fontSize: '0.85rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', color: 'var(--primary)', fontWeight: 700 }}>
                      <Banknote size={15} aria-hidden="true" /> {feeVnd} / buổi
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', color: 'var(--on-surface-variant)' }}>
                      <Clock size={15} /> {offering.sessionMinutes || 90} phút
                    </div>
                  </div>

                  {Array.isArray(offering.teachingFormats) && offering.teachingFormats.length > 0 && (
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                      {offering.teachingFormats.map((fmt) => {
                        const normFmt = normalizeOfferingFormatId(fmt);
                        const opt = formatOptions.find((f) => f.id === normFmt);
                        if (!opt) return null;
                        const Icon = opt.icon;
                        return (
                          <span
                            key={fmt}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.2rem',
                              fontSize: '0.72rem',
                              background: 'var(--surface-container-low)',
                              padding: '0.15rem 0.45rem',
                              borderRadius: 'var(--radius-sm)',
                              color: 'var(--on-surface)',
                            }}
                          >
                            <Icon size={11} /> {opt.label}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--surface-container)', paddingTop: '0.75rem', marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    disabled={isApiMode() && offering.status === 'archived'}
                    onClick={() => handleTogglePublish(offering)}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: isApiMode() && offering.status === 'archived' ? 'not-allowed' : 'pointer',
                      fontSize: '0.8rem',
                      color: offering.published ? 'var(--on-surface-variant)' : 'var(--primary)',
                      fontWeight: 600,
                      padding: 0,
                    }}
                  >
                    {offering.published ? 'Lưu trữ gói môn' : offering.status === 'archived' ? 'Đã lưu trữ' : 'Công bố gói môn'}
                  </button>

                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      disabled={isApiMode() && offering.status !== 'draft'}
                      onClick={() => handleOpenEdit(offering)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: isApiMode() && offering.status !== 'draft' ? 'not-allowed' : 'pointer',
                        color: 'var(--primary)',
                        padding: '0.25rem',
                        opacity: isApiMode() && offering.status !== 'draft' ? 0.45 : 1,
                      }}
                      aria-label="Chỉnh sửa gói môn dạy"
                    >
                      <Edit2 size={16} />
                    </button>
                    <button
                      type="button"
                      disabled={isApiMode() && offering.status === 'archived'}
                      onClick={() => handleDelete(offering.id)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: isApiMode() && offering.status === 'archived' ? 'not-allowed' : 'pointer',
                        color: 'var(--error)',
                        padding: '0.25rem',
                        opacity: isApiMode() && offering.status === 'archived' ? 0.45 : 1,
                      }}
                      aria-label="Xóa gói môn dạy"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </StaggerItem>
            );
          })}
        </StaggerGroup>
      )}

      {apiMode && <ApiPagination meta={pageMeta} onPageChange={loadOfferings} disabled={loading} label="Phân trang gói môn dạy" />}
      {isModalOpen && (
        <OfferingFormModal
          subjects={availableSubjects}
          levels={availableLevels}
          skillLevels={domain.skillLevels || []}
          offering={editingOffering}
          onClose={() => setIsModalOpen(false)}
          onSave={handleSaveOffering}
        />
      )}
    </ScrollReveal>
  );
}

function OfferingFormModal({ offering, subjects, levels, skillLevels, onClose, onSave }) {
  const dialogRef = useDialogFocus(onClose);
  const [schedule, setSchedule] = useState(() => offering?.schedule?.weeklySlots
    ? { timezone: offering.schedule.timezone, slots: offering.schedule.weeklySlots.map(({ weekday, startsAt }) => ({ weekday, startsAt })) }
    : emptyWeeklySchedule());
  const [skillLevelIds, setSkillLevelIds] = useState(offering?.skillLevelIds || []);
  const [title, setTitle] = useState(offering?.title || '');
  const [subjectId, setSubjectId] = useState(offering?.subjectId || subjects[0]?.id || '');
  const [sessionMinutes, setSessionMinutes] = useState(offering?.sessionMinutes || 90);
  const [feePerSessionMinor, setFeePerSessionMinor] = useState(offering?.feePerSessionMinor || 200000);
  const [teachingFormats, setTeachingFormats] = useState(offering?.teachingFormats || ['online']);
  const [educationLevelIds, setEducationLevelIds] = useState(offering?.educationLevelIds || (levels[0] ? [levels[0].id] : []));
  const [description, setDescription] = useState(offering?.description || '');
  const [publishNow, setPublishNow] = useState(Boolean(offering?.published));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!subjectId && subjects[0]?.id) setSubjectId(subjects[0].id);
  }, [subjectId, subjects]);

  const toggleFormat = (formatId) => {
    setTeachingFormats((prev) =>
      prev.includes(formatId) ? prev.filter((f) => f !== formatId) : [...prev, formatId]
    );
  };

  const toggleLevel = (levelId) => {
    setEducationLevelIds((prev) =>
      prev.includes(levelId) ? prev.filter((l) => l !== levelId) : [...prev, levelId]
    );
  };

  const selectedSubject = subjects.find((s) => s.id === subjectId);
  const levelScheme = selectedSubject?.level_scheme || 'academic';
  const showEducationLevels = !isApiMode() || levelScheme === 'academic' || levelScheme === 'mixed';
  const showSkillLevels = isApiMode() && (levelScheme === 'skill' || levelScheme === 'mixed');

  const handleSubmit = async (e) => {
    if (saving) { e.preventDefault(); return; }
    e.preventDefault();
    if (title.trim().length < 2) {
      setError('Tên gói môn dạy cần ít nhất 2 ký tự');
      return;
    }
    const fee = tutorFeeInput(feePerSessionMinor);
    if (!fee) {
      setError('Vui lòng nhập học phí hợp lệ (lớn hơn 0)');
      return;
    }
    if (!Number.isInteger(Number(sessionMinutes)) || Number(sessionMinutes) < 15 || Number(sessionMinutes) > 480) {
      setError('Thời lượng mỗi buổi phải từ 15 đến 480 phút');
      return;
    }
    if (teachingFormats.length === 0) {
      setError('Vui lòng chọn ít nhất một hình thức giảng dạy');
      return;
    }

    const nextEducationIds = levelScheme === 'skill' ? [] : educationLevelIds;
    const nextSkillIds = levelScheme === 'academic' ? [] : skillLevelIds;

    const hasSchedule = Boolean(schedule.slots.length);
    if (isApiMode()) {
      const requiresSchedule = hasSchedule || publishNow || Boolean(offering?.schedule?.weeklySlots.length);
      const scheduleErr = requiresSchedule ? weeklyScheduleError(schedule, Number(sessionMinutes)) : '';
      if (scheduleErr) { setError(scheduleErr); return; }
      if (!offering && publishNow && !nextEducationIds.length && !nextSkillIds.length) {
        setError('Cần chọn ít nhất một cấp độ học tập hoặc kỹ năng trước khi công bố gói môn');
        return;
      }
    }

    setSaving(true);
    const result = await onSave({
      title: title.trim(),
      subjectId,
      subjectName: selectedSubject?.name || '',
      sessionMinutes: Number(sessionMinutes),
      feePerSessionMinor: fee,
      teachingFormats,
      educationLevelIds: nextEducationIds,
      ...(hasSchedule ? { schedule } : {}),
      skillLevelIds: nextSkillIds,
      description: description.trim(),
      published: offering ? offering.published : publishNow,
    });
    setSaving(false);
    if (!result?.ok) setError(result?.error || 'Không lưu được gói môn dạy.');
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        background: 'rgba(19, 27, 46, 0.65)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="offering-modal-title"
        className="tutor-stitch tutor-stitch-card"
        style={{
          width: '100%',
          maxWidth: '560px',
          background: 'var(--surface-bright, #ffffff)',
          maxHeight: '90vh',
          overflowY: 'auto',
          position: 'relative',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <h2 id="offering-modal-title" style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <TNMIcon name="create_offering" size={32} animated />
            {offering ? 'Chỉnh sửa gói môn dạy' : 'Thêm gói môn dạy mới'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--outline)' }}
            aria-label="Đóng cửa sổ"
          >
            <X size={20} />
          </button>
        </div>

        {error && (
          <p role="alert" style={{ color: 'var(--error)', background: 'var(--status-danger-bg, #fef2f2)', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)', fontSize: '0.85rem', marginBottom: '1rem' }}>
            {error}
          </p>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="tutor-stitch-form-group">
            <label htmlFor="offering-title">Tên gói môn dạy *</label>
            <input
              id="offering-title"
              className="tutor-stitch-input"
              value={title}
              minLength={2}
              maxLength={180}
              onChange={(e) => { setTitle(e.target.value); setError(''); }}
              placeholder="Ví dụ: Toán 9 ôn thi vào 10 chuyên"
              required
            />
          </div>

          <div className="tutor-offering-form-row">
            <div className="tutor-stitch-form-group">
              <label htmlFor="offering-subject">Môn học *</label>
              <select
                id="offering-subject"
                className="tutor-stitch-input"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>

            <div className="tutor-stitch-form-group">
              <label htmlFor="offering-duration">Thời lượng mỗi buổi (phút) *</label>
              <input id="offering-duration" type="number" min={15} max={480} step={1} className="tutor-stitch-input" value={sessionMinutes} onChange={event => setSessionMinutes(Number(event.target.value))} required />
            </div>
          </div>

          <div className="tutor-stitch-form-group">
            <label htmlFor="offering-fee">Học phí mỗi buổi (VNĐ) *</label>
            <input
              id="offering-fee"
              disabled={isApiMode() && Boolean(offering)}
              type="number"
              className="tutor-stitch-input"
              value={feePerSessionMinor}
              onChange={(e) => { setFeePerSessionMinor(e.target.value); setError(''); }}
              step={1}
              min={1}
              max="9223372036854775807"
              required
            />
            <small style={{ color: 'var(--on-surface-variant)', fontSize: '0.78rem' }}>
              Mức phí cố định theo từng buổi học, không thương lượng sau khi tạo/công bố.
            </small>
          </div>

          <div className="tutor-stitch-form-group">
            <label style={{ display: 'block', marginBottom: '0.35rem', fontWeight: 700 }}>Hình thức giảng dạy *</label>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              {formatOptions.map((fmt) => (
                <label
                  key={fmt.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                    background: teachingFormats.includes(fmt.id) ? 'var(--surface-container-high)' : 'var(--surface-container-lowest)',
                    padding: '0.35rem 0.65rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--surface-container)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={teachingFormats.includes(fmt.id)}
                    onChange={() => toggleFormat(fmt.id)}
                  />
                  {fmt.label}
                </label>
              ))}
            </div>
          </div>

          {showEducationLevels && (
            <div className="tutor-stitch-form-group">
              <label style={{ display: 'block', marginBottom: '0.35rem', fontWeight: 700 }}>Cấp độ học sinh nhận dạy</label>
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                {levels.map((lvl) => (
                  <label
                    key={lvl.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      background: educationLevelIds.includes(lvl.id) ? 'var(--surface-container-high)' : 'var(--surface-container-lowest)',
                      padding: '0.35rem 0.65rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--surface-container)',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={educationLevelIds.includes(lvl.id)}
                      onChange={() => toggleLevel(lvl.id)}
                    />
                    {lvl.name}
                  </label>
                ))}
              </div>
            </div>
          )}

          {showSkillLevels && (
            <div className="tutor-stitch-form-group">
              <label htmlFor="offering-skill-levels">Cấp độ kỹ năng</label>
              <select
                id="offering-skill-levels"
                multiple
                className="tutor-stitch-input"
                value={skillLevelIds}
                onChange={event => setSkillLevelIds([...event.target.selectedOptions].map(option => option.value))}
                style={{ minHeight: '96px' }}
              >
                {skillLevels.map(level => <option key={level.id} value={level.id}>{level.name}</option>)}
              </select>
              <small style={{ color: 'var(--on-surface-variant)', fontSize: '0.76rem' }}>
                Giữ Ctrl/Cmd để chọn một hoặc nhiều cấp độ kỹ năng.
              </small>
            </div>
          )}

          {isApiMode() && (
            <WeeklyScheduleFields value={schedule} onChange={setSchedule} sessionMinutes={Number(sessionMinutes)} />
          )}

          <div className="tutor-stitch-form-group">
            <label htmlFor="offering-desc">Mô tả nội dung & phương pháp giảng dạy</label>
            <textarea
              id="offering-desc"
              className="tutor-stitch-input"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Tóm tắt lộ trình học, tài liệu cung cấp và cam kết đầu ra..."
            />
          </div>

          {!offering && isApiMode() && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}>
              <input type="checkbox" checked={publishNow} onChange={(e) => setPublishNow(e.target.checked)} />
              Công bố gói môn ngay sau khi tạo (cần hồ sơ Tutor và eKYC đã duyệt)
            </label>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
            <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" onClick={onClose}>
              Hủy
            </button>
            <button type="submit" disabled={saving} className="tutor-stitch-btn tutor-stitch-btn--primary">
              <Check size={16} /> {offering ? 'Lưu thay đổi' : 'Tạo gói môn dạy'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
