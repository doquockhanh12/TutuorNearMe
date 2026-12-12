import SchedulingStatus from '../scheduling/SchedulingStatus.jsx';
import RequestLoadFeedback from '../domain/RequestLoadFeedback.jsx';
import { schedulingPending } from '../scheduling/schedulingStatus.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Home,
  ChevronRight,
  Video,
  Sparkles,
  School,
  Clock,
  User,
} from 'lucide-react';

import Badge from '../../components/Badge.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import Avatar from '../../components/Avatar.jsx';
import { requestLabel, requestTone } from '../domain/statusMetadata.js';
import { LessonReviewPageStatus, useLessonReviewPage } from '../domain/lessonReviewPage.jsx';
import { selectFourWeekCourses } from '../domain/demoDomain.js';
import TutorHeader from './TutorHeader.jsx';
import { ThemeSettingsCard } from '../theme/ThemeContext.jsx';
import useDemoDomain, { useTutorProfile } from '../domain/DemoDomainContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { teachingLevels } from '../../data/tutorProfiles.js';
import TutorVerification from './TutorVerification.jsx';
import TutorCredentialsPanel from './TutorCredentialsPanel.jsx';
import TutorOfferingsSection from './TutorOfferingsSection.jsx';
import TutorTierSummary from './TutorTierSummary.jsx';
import AccountVideoPlayer from '../../components/AccountVideoPlayer.jsx';
import TutorOccupationProfileCard from './TutorOccupationProfileCard.jsx';
import TutorSidebar from './TutorSidebar.jsx';
import TutorFooter from './TutorFooter.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import { proposedLessons, timeLabel, shortDate } from '../../data/tutorSchedule.js';
import { formatFee } from '../../data/tutorClassSearch.js';
import { isApiMode } from '../../api/mode.js';
import {
  AVATAR_ALLOWED_TYPES,
  AVATAR_MAX_BYTES,
  VIDEO_ALLOWED_TYPES,
  VIDEO_MAX_BYTES,
  VIDEO_PLAYBACK_TYPES,
  createAvatarIntent,
  createVideoIntent,
  confirmVideo,
  getOwnAvatar,
  listVideos,
  ownAvatarContent,
  publishVideo,
  removeAvatar,
  removeVideo,
  uploadAndConfirmAvatar,
  uploadAndConfirmVideo,
  validAvatarContentUrl,
  validVideoAccessUrl,
  videoAccessUrl,
} from '../../api/tutor-credentials.js';
import { fetchTutorEvaluation } from '../../api/tutorEvaluation.js';
import { isTutorRestrictionError, tutorRestrictionMessage } from '../../api/tutor.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal, StaggerGroup, StaggerItem, Interactive3DCard } from '../../design-system/motion/MotionSystem.jsx';
import './tutor-stitch.css';
import './tutor-profile-stitch.css';
import './TutorCredentialsPanel.css';

const VIDEO_STATUS_LABELS = {
  pending_upload: 'Chưa tải xong',
  processing: 'Đang chuyển mã sang MP4/WebM…',
  pending_review: 'Chờ Admin xét duyệt',
  approved: 'Đã duyệt nội dung',
  rejected: 'Bị từ chối',
  deletion_requested: 'Đang chờ xóa',
  deleted: 'Đã xóa',
};

const VIDEO_MIME_LABELS = {
  'video/quicktime': 'MOV (nguồn)',
  'video/mp4': 'MP4',
  'video/webm': 'WebM',
};

const RANK_LABELS = {
  standard: 'Chưa có danh hiệu nâng cao',
  elite: 'Gia sư ưu tú',
  inspiring: 'Gia sư truyền lửa',
  tutor_of_the_year: 'Gia sư của năm',
};

function useTutorEvaluationSummary(apiMode, lessons = []) {
  const [evaluation, setEvaluation] = useState(null);
  const requestId = useMemo(() => {
    for (const lesson of lessons) {
      const id = lesson.requestId || lesson.request_id;
      if (id) return id;
    }
    return '';
  }, [lessons]);

  useEffect(() => {
    if (!apiMode || !requestId) {
      setEvaluation(null);
      return undefined;
    }
    let active = true;
    fetchTutorEvaluation(requestId).then((res) => {
      if (active && res.ok) setEvaluation(res.data);
    });
    return () => { active = false; };
  }, [apiMode, requestId]);

  return evaluation;
}

function useOwnAvatarMedia(apiMode) {
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarRecord, setAvatarRecord] = useState(null);
  const [avatarError, setAvatarError] = useState('');
  const [avatarReadError, setAvatarReadError] = useState('');
  const [loadingAvatar, setLoadingAvatar] = useState(false);
  const readController = useRef(null);

  const reloadAvatar = useCallback(async () => {
    if (!apiMode) return;
    readController.current?.abort();
    const controller = new AbortController();
    readController.current = controller;
    const { signal } = controller;
    const failedRead = result => {
      setLoadingAvatar(false);
      const reference = result.requestId ? ` Mã yêu cầu: ${result.requestId}` : '';
      setAvatarReadError(`Không tải được ảnh đại diện.${reference}`);
    };
    setLoadingAvatar(true);
    setAvatarReadError('');
    const meta = await getOwnAvatar(signal);
    if (signal?.aborted) return;
    if (!meta.ok) {
      failedRead(meta);
      return;
    }
    const avatar = meta.data?.avatar || null;
    setAvatarRecord(avatar);
    if (!avatar) {
      setAvatarUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return ''; });
      setLoadingAvatar(false);
      setAvatarError('');
      return;
    }
    if (!validAvatarContentUrl(avatar.url, meta.data?.userId)) {
      setLoadingAvatar(false);
      setAvatarError('Địa chỉ ảnh đại diện không hợp lệ.');
      return;
    }
    const content = await ownAvatarContent(signal);
    if (signal?.aborted) return;
    setLoadingAvatar(false);
    if (!content.ok || !AVATAR_ALLOWED_TYPES.includes(content.data?.type)) {
      failedRead(content);
      return;
    }
    const objectUrl = URL.createObjectURL(content.data);
    setAvatarUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return objectUrl; });
    setAvatarError('');
  }, [apiMode]);

  useEffect(() => {
    if (!apiMode) return undefined;
    reloadAvatar();
    return () => {
      readController.current?.abort();
      setAvatarUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return ''; });
    };
  }, [apiMode, reloadAvatar]);

  return { avatarUrl, avatarRecord, avatarError, avatarReadError, loadingAvatar, reloadAvatar, setAvatarError };
}

function TutorAvatarManager({ name, initials, apiMode }) {
  const { avatarUrl, avatarRecord, avatarError, avatarReadError, loadingAvatar, reloadAvatar, setAvatarError } = useOwnAvatarMedia(apiMode);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState('');
  const jobRef = useRef(null);
  const removeOpRef = useRef(null);
  const abortRef = useRef(null);

  useEffect(() => () => { abortRef.current?.abort(); }, []);

  const handleSelectAvatar = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || uploading) return;
    setNotice('');
    if (!AVATAR_ALLOWED_TYPES.includes(file.type) || !file.size || file.size > AVATAR_MAX_BYTES) {
      setAvatarError('Ảnh đại diện chỉ hỗ trợ PNG hoặc JPEG tối đa 10 MiB.');
      return;
    }
    setAvatarError('');
    setUploading(true);
    setProgress(0);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const job = {
      file,
      intentOp: crypto.randomUUID(),
      confirmOp: crypto.randomUUID(),
      signal: controller.signal,
      uploaded: false,
      intent: null,
    };
    jobRef.current = job;
    try {
      const intentRes = await createAvatarIntent({
        operationId: job.intentOp,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
      });
      if (!intentRes.ok) throw new Error(intentRes.error || 'Không tạo được yêu cầu tải ảnh đại diện.');
      job.intent = intentRes.data;
      const confirmRes = await uploadAndConfirmAvatar(job, job.intent, false, setProgress);
      if (!confirmRes.ok) throw new Error(confirmRes.error || 'Không xác nhận được ảnh đại diện.');
      jobRef.current = null;
      setNotice('Đã cập nhật ảnh đại diện.');
      await reloadAvatar();
    } catch (err) {
      if (!controller.signal.aborted) setAvatarError(err.message || 'Tải ảnh đại diện thất bại.');
    } finally {
      if (!controller.signal.aborted) setUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (removing || !avatarRecord) return;
    if (!window.confirm('Xóa ảnh đại diện hiện tại?')) return;
    setRemoving(true);
    setNotice('');
    removeOpRef.current ||= crypto.randomUUID();
    const res = await removeAvatar(removeOpRef.current);
    setRemoving(false);
    if (!res.ok) {
      setAvatarError(res.error || 'Không xóa được ảnh đại diện.');
      return;
    }
    removeOpRef.current = null;
    setNotice(res.data?.status === 'deleted' ? 'Đã xóa ảnh đại diện.' : 'Đã thu hồi ảnh đại diện; tệp lưu trữ đang chờ xóa an toàn.');
    await reloadAvatar();
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '1rem',
        padding: '1rem',
        background: 'var(--surface-container-low)',
        borderRadius: 'var(--radius-md)',
        marginBottom: '1.5rem',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', minWidth: 0 }}>
        <div style={{ position: 'relative' }}>
          {apiMode && avatarUrl ? (
            <img
              src={avatarUrl}
              alt={`Ảnh đại diện của ${name || 'Gia sư'}`}
              referrerPolicy="no-referrer"
              onError={() => setAvatarError('Không giải mã được ảnh đại diện.')}
              style={{ width: '56px', height: '56px', borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--surface-container-high)', display: 'block' }}
            />
          ) : (
            <Avatar initials={initials} name={name || 'Gia sư'} size="lg" />
          )}
        </div>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.25rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>{name}</h3>
          </div>
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--on-surface-variant)' }}>
            Ảnh chân dung sư phạm chuẩn nền tảng (PNG hoặc JPEG, tối đa 10 MiB).
          </p>
          {uploading && <small style={{ color: 'var(--primary)', display: 'block', marginTop: '0.25rem' }}>Đang tải ảnh… {progress}%</small>}
          {loadingAvatar && !uploading && <small style={{ color: 'var(--on-surface-variant)', display: 'block', marginTop: '0.25rem' }}>Đang tải ảnh đại diện…</small>}
          {avatarReadError && (
            <div>
              <small role="alert">{avatarReadError}</small>{' '}
              <button className="button button--secondary button--sm" type="button" onClick={reloadAvatar}>Thử lại ảnh đại diện</button>
            </div>
          )}
          {avatarError && <small role="alert" style={{ color: 'var(--error)', display: 'block', marginTop: '0.25rem', fontWeight: 600 }}>{avatarError}</small>}
          {notice && <small role="status" style={{ color: 'var(--tertiary)', display: 'block', marginTop: '0.25rem', fontWeight: 600 }}>{notice}</small>}
        </div>
      </div>

      {apiMode && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <label className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ cursor: uploading ? 'not-allowed' : 'pointer', padding: '0.35rem 0.8rem', fontSize: '0.8rem' }}>
            {avatarRecord ? 'Đổi ảnh đại diện' : 'Tải ảnh đại diện'}
            <input type="file" accept="image/png,image/jpeg" disabled={uploading || removing} onChange={handleSelectAvatar} style={{ display: 'none' }} />
          </label>
          {avatarRecord && (
            <button type="button" className="tutor-stitch-btn tutor-stitch-btn--danger" style={{ padding: '0.35rem 0.8rem', fontSize: '0.8rem' }} disabled={uploading || removing} onClick={handleRemoveAvatar}>
              {removing ? 'Đang xóa…' : 'Xóa ảnh'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function TutorVideosSection({ apiMode }) {
  const [videos, setVideos] = useState([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState(null);
  const [title, setTitle] = useState('');
  const [jobs, setJobs] = useState([]);
  const [error, setError] = useState('');
  const [listError, setListError] = useState(null);
  const [playingId, setPlayingId] = useState('');
  const [removing, setRemoving] = useState({});
  const [publishing, setPublishing] = useState({});
  const mounted = useRef(false);
  const busy = useRef(new Set());
  const removeOps = useRef(new Map());
  const publishOps = useRef(new Map());
  const uploadControllers = useRef(new Set());
  const pollTimers = useRef(new Set());

  const load = useCallback(async (signal) => {
    if (!apiMode) return;
    const res = await listVideos(page, signal);
    if (signal?.aborted || !mounted.current) return;
    if (!res.ok) {
      setListError(res);
      return;
    }
    setListError(null);
    setVideos(res.data?.data || []);
    setMeta(res.data?.meta || null);
    setError('');
  }, [apiMode, page]);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    if (apiMode) load(controller.signal);
    return () => {
      mounted.current = false;
      controller.abort();
      for (const c of uploadControllers.current) c.abort();
      uploadControllers.current.clear();
      for (const t of pollTimers.current) clearTimeout(t);
      pollTimers.current.clear();
    };
  }, [apiMode, load]);

  const updateJob = (key, patch) => setJobs((old) => old.map((j) => (j.key === key ? { ...j, ...patch } : j)));

  const confirmWithTranscodePolling = async (job, intent, retry, attemptsLeft = 6) => {
    const res = await uploadAndConfirmVideo(job, intent, retry, (progress) => updateJob(job.key, { progress }));
    if (res.ok) return res;
    if (res.code === 'VIDEO_PROCESSING_PENDING' && attemptsLeft > 0 && mounted.current && !job.signal?.aborted) {
      updateJob(job.key, {
        uploaded: true,
        state: 'processing',
        error: 'Video (MOV/codec) đang được chuyển mã sang MP4/WebM…',
      });
      await load();
      await new Promise((resolve) => {
        const timer = setTimeout(() => { pollTimers.current.delete(timer); resolve(); }, 3000);
        pollTimers.current.add(timer);
      });
      if (!mounted.current || job.signal?.aborted) return res;
      return confirmWithTranscodePolling(job, intent, true, attemptsLeft - 1);
    }
    return res;
  };

  const runJob = async (job) => {
    if (busy.current.has(job.key)) return;
    busy.current.add(job.key);
    updateJob(job.key, { state: 'working', error: '' });
    const controller = new AbortController();
    job.signal = controller.signal;
    uploadControllers.current.add(controller);
    try {
      let intent = job.intent;
      const retry = Boolean(intent);
      if (!intent) {
        const intentRes = await createVideoIntent({
          operationId: job.intentOp,
          fileName: job.file.name,
          mimeType: job.file.type,
          sizeBytes: job.file.size,
          ...(job.title ? { title: job.title } : {}),
          ...(job.replaces ? { replacesVideoId: job.replaces } : {}),
        });
        if (!intentRes.ok) throw new Error(intentRes.error || 'Không tạo được yêu cầu tải video.');
        intent = intentRes.data;
        job.intent = intent;
        updateJob(job.key, { intent });
      }
      const res = await confirmWithTranscodePolling(job, intent, retry);
      updateJob(job.key, { uploaded: job.uploaded });
      if (!res.ok) {
        if (res.code === 'VIDEO_PROCESSING_PENDING') {
          updateJob(job.key, { state: 'processing', error: 'Video vẫn đang chuyển mã MP4/WebM. Nhấn "Kiểm tra lại" sau vài giây.' });
          await load();
          return;
        }
        throw new Error(res.error || 'Xác nhận video thất bại.');
      }
      updateJob(job.key, { state: 'done', file: null, intent: null, error: '' });
      await load();
    } catch (err) {
      updateJob(job.key, { state: 'error', error: err.message || 'Tải video thất bại.' });
    } finally {
      busy.current.delete(job.key);
      uploadControllers.current.delete(controller);
    }
  };

  const selectVideo = (event, replaces) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const job = {
      key: crypto.randomUUID(),
      intentOp: crypto.randomUUID(),
      confirmOp: crypto.randomUUID(),
      file,
      fileName: file.name,
      sizeBytes: file.size,
      title: title.trim(),
      replaces,
      progress: 0,
      uploaded: false,
      intent: null,
      state: 'ready',
      error: '',
    };
    setJobs((old) => [job, ...old]);
    if (!VIDEO_ALLOWED_TYPES.includes(file.type) || !file.size || file.size > VIDEO_MAX_BYTES) {
      updateJob(job.key, { state: 'error', error: 'Chỉ nhận MP4, WebM hoặc MOV (video/quicktime), dung lượng tối đa 50 MB.' });
      return;
    }
    runJob(job);
  };

  const togglePublish = async (video) => {
    if (!video.canPublish || busy.current.has(`pub:${video.id}`)) return;
    const nextPublished = !video.published;
    const opKey = `${video.id}:${nextPublished}`;
    const op = publishOps.current.get(opKey) || crypto.randomUUID();
    publishOps.current.set(opKey, op);
    busy.current.add(`pub:${video.id}`);
    setPublishing((old) => ({ ...old, [video.id]: true }));
    try {
      const res = await publishVideo(video.id, op, nextPublished);
      if (!res.ok) {
        const message = res.error || 'Không cập nhật được trạng thái công khai video.';
        setError(res.requestId ? `${message} Mã yêu cầu ${res.requestId}.` : message);
        return;
      }
      publishOps.current.delete(opKey);
      setVideos((old) => old.map((item) => (item.id === video.id ? { ...item, ...res.data } : item)));
      setError('');
    } finally {
      busy.current.delete(`pub:${video.id}`);
      if (mounted.current) setPublishing((old) => { const next = { ...old }; delete next[video.id]; return next; });
    }
  };

  const handleRemove = async (video) => {
    if (busy.current.has(video.id)) return;
    if (!window.confirm('Xóa video này? Quyền phát và công khai sẽ bị thu hồi ngay.')) return;
    busy.current.add(video.id);
    setRemoving((old) => ({ ...old, [video.id]: true }));
    const op = removeOps.current.get(video.id) || crypto.randomUUID();
    removeOps.current.set(video.id, op);
    try {
      const res = await removeVideo(video.id, op);
      if (!res.ok) {
        setError(res.error || 'Không xóa được video.');
        return;
      }
      removeOps.current.delete(video.id);
      if (playingId === video.id) setPlayingId('');
      await load();
    } finally {
      busy.current.delete(video.id);
      if (mounted.current) setRemoving((old) => { const next = { ...old }; delete next[video.id]; return next; });
    }
  };

  if (!apiMode) {
    return (
      <Interactive3DCard maxTilt={2.5} liftPx={12} className="tutor-stitch-card">
        <div className="tutor-stitch-card__head">
          <div className="tutor-stitch-card__title-group">
            <div className="tutor-stitch-card__icon-wrap">
              <Video size={20} />
            </div>
            <div>
              <h2 className="tutor-stitch-card__title">Video Giới Thiệu Bản Thân</h2>
              <p className="tutor-stitch-card__desc">Video ngắn giới thiệu cách dạy và chuyên môn</p>
            </div>
          </div>
          <span className="tutor-stitch-badge tutor-stitch-badge--neutral">Chưa kích hoạt</span>
        </div>
        <div style={{ padding: '1.5rem', borderRadius: 'var(--radius-md)', background: 'var(--surface-container-low)', textAlign: 'center' }}>
          <TNMIcon name="video_call" size={56} animated motion="float" />
          <p style={{ margin: '0.75rem 0 0', fontSize: '0.85rem', color: 'var(--on-surface-variant)' }}>
            Tính năng tải lên, chuyển mã MP4/WebM và kiểm duyệt video hiện khả dụng khi kết nối máy chủ.
          </p>
        </div>
      </Interactive3DCard>
    );
  }

  const activeCount = videos.filter((v) => !['deleted', 'deletion_requested', 'rejected'].includes(v.status)).length;

  return (
    <Interactive3DCard maxTilt={2.5} liftPx={12} className="tutor-stitch-card" aria-labelledby="tutor-videos-title">
      <div className="tutor-stitch-card__head">
        <div className="tutor-stitch-card__title-group">
          <div className="tutor-stitch-card__icon-wrap">
            <Video size={20} />
          </div>
          <div>
            <h2 id="tutor-videos-title" className="tutor-stitch-card__title">Video Giới Thiệu Bản Thân</h2>
            <p className="tutor-stitch-card__desc">Hỗ trợ MP4, WebM hoặc MOV (tự chuyển mã chuẩn MP4/WebM) · Tối đa 50 MB, 5 phút, 10 video</p>
          </div>
        </div>
        <span className="tutor-stitch-badge tutor-stitch-badge--primary">{activeCount}/10 video</span>
      </div>

      <div className="tutor-credentials__inputs" style={{ marginBottom: '0.75rem' }}>
        <label style={{ flex: 1, minWidth: '200px' }}>
          Tiêu đề video (không bắt buộc)
          <input
            className="tutor-stitch-input"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ví dụ: Phương pháp dạy Toán THPT"
          />
        </label>
        <label className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ cursor: 'pointer', alignSelf: 'flex-end', marginBottom: '2px' }}>
          Tải video lên
          <input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={(e) => selectVideo(e)} style={{ display: 'none' }} />
        </label>
      </div>

      {error && <p role="alert" style={{ color: 'var(--error)', fontSize: '0.84rem', fontWeight: 600 }}>{error}</p>}
      {listError && <p role="alert" style={{ color: 'var(--error)', fontSize: '0.84rem' }}>Không tải được danh sách video.
        {listError.requestId && <> Mã yêu cầu {listError.requestId}.</>}
      </p>}

      {jobs.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '0.75rem 0', display: 'grid', gap: '0.5rem' }}>
          {jobs.map((job) => (
            <li key={job.key} style={{ padding: '0.75rem 1rem', borderRadius: 'var(--radius-sm)', background: 'var(--surface-container-low)', fontSize: '0.82rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <strong>{job.fileName}</strong> ·{' '}
                <span style={{ color: job.state === 'done' ? 'var(--tertiary)' : job.state === 'error' ? 'var(--error)' : 'var(--primary)' }}>
                  {job.state === 'done'
                    ? 'Đã xác nhận & gửi duyệt'
                    : job.state === 'processing'
                      ? job.error
                      : job.state === 'working'
                        ? `Đang xử lý… ${job.progress}%`
                        : job.error}
                </span>
              </div>
              {job.state === 'working' && <progress value={job.progress} max={100} style={{ width: '110px' }} />}
              {(job.state === 'processing' || (job.state === 'error' && VIDEO_ALLOWED_TYPES.includes(job.file?.type) && job.file?.size > 0 && job.file?.size <= VIDEO_MAX_BYTES)) && (
                <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.2rem 0.65rem', fontSize: '0.76rem' }} onClick={() => runJob(job)}>
                  {job.state === 'processing' ? 'Kiểm tra lại' : 'Thử lại'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {meta && !listError && videos.length === 0 ? (
        <div style={{ padding: '1.25rem', borderRadius: 'var(--radius-md)', background: 'var(--surface-container-low)', textAlign: 'center', fontSize: '0.85rem', color: 'var(--on-surface-variant)' }}>
          Chưa có video giới thiệu nào. Hãy tải lên tệp MP4, WebM hoặc MOV.
        </div>
      ) : videos.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '0.75rem 0', display: 'grid', gap: '0.75rem' }}>
          {videos.map((video) => {
            const playable = ['pending_review', 'approved'].includes(video.status) && VIDEO_PLAYBACK_TYPES.includes(video.mimeType) && validVideoAccessUrl(videoAccessUrl(video.id), video.id);
            const isPlaying = playingId === video.id;
            return (
              <li key={video.id} className="tutor-credentials-doc-card" style={{ padding: '0.9rem 1rem', borderRadius: 'var(--radius-md)', background: 'var(--surface-bright, #ffffff)', border: '1px solid var(--surface-container-high, var(--surface-container))' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <strong style={{ fontSize: '0.9rem' }}>{video.title || video.fileName}</strong>
                    <div className="tutor-credentials__meta-pills">
                      <span className={`tutor-stitch-badge ${video.status === 'approved' ? 'tutor-stitch-badge--success' : video.status === 'rejected' ? 'tutor-stitch-badge--danger' : 'tutor-stitch-badge--neutral'}`} style={{ fontSize: '0.72rem', padding: '0.12rem 0.45rem' }}>
                        {VIDEO_STATUS_LABELS[video.status] || video.status}
                      </span>
                      {video.mimeType && (
                        <span className="tutor-stitch-badge tutor-stitch-badge--neutral" style={{ fontSize: '0.72rem', padding: '0.12rem 0.45rem' }}>
                          {VIDEO_MIME_LABELS[video.mimeType] || video.mimeType}
                        </span>
                      )}
                      {Number.isFinite(Number(video.durationSeconds)) && Number(video.durationSeconds) > 0 && (
                        <span style={{ fontSize: '0.75rem', color: 'var(--on-surface-variant)' }}>{Math.round(Number(video.durationSeconds))} giây</span>
                      )}
                      {video.published !== undefined && (
                        <span className={`tutor-stitch-badge ${video.published ? 'tutor-stitch-badge--primary' : 'tutor-stitch-badge--neutral'}`} style={{ fontSize: '0.72rem', padding: '0.12rem 0.45rem' }}>
                          {video.published ? 'Đang công khai' : 'Đang ẩn'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="tutor-credentials__actions" style={{ marginTop: 0 }}>
                    {playable && (
                      <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.28rem 0.7rem', fontSize: '0.78rem' }} onClick={() => setPlayingId(isPlaying ? '' : video.id)}>
                        {isPlaying ? 'Đóng trình phát' : 'Xem video'}
                      </button>
                    )}
                    {video.canPublish && (
                      <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.28rem 0.7rem', fontSize: '0.78rem' }} disabled={publishing[video.id] || removing[video.id]} onClick={() => togglePublish(video)}>
                        {publishing[video.id] ? 'Đang lưu…' : video.published ? 'Ẩn khỏi hồ sơ' : 'Công khai'}
                      </button>
                    )}
                    {video.canRemove && (
                      <>
                        {video.status !== 'pending_upload' && video.status !== 'processing' && (
                          <label className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.28rem 0.7rem', fontSize: '0.78rem', cursor: 'pointer' }}>
                            Thay thế
                            <input type="file" accept="video/mp4,video/webm,video/quicktime" disabled={removing[video.id]} onChange={(e) => selectVideo(e, video.id)} style={{ display: 'none' }} />
                          </label>
                        )}
                        <button type="button" className="tutor-stitch-btn tutor-stitch-btn--danger" style={{ padding: '0.28rem 0.7rem', fontSize: '0.78rem' }} disabled={removing[video.id]} onClick={() => handleRemove(video)}>
                          {removing[video.id] ? 'Đang xóa…' : 'Xóa'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {isPlaying && playable && <AccountVideoPlayer video={video} />}
              </li>
            );
          })}
        </ul>
      )}

      <div className="tutor-credentials__actions" style={{ justifyContent: 'space-between', marginTop: '0.75rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.3rem 0.7rem', fontSize: '0.78rem' }} disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
            Trang trước
          </button>
          <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.3rem 0.7rem', fontSize: '0.78rem' }} disabled={!meta?.hasMore} onClick={() => setPage((p) => p + 1)}>
            Trang sau
          </button>
        </div>
        <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ padding: '0.3rem 0.7rem', fontSize: '0.78rem' }} onClick={() => load()}>
          Làm mới video
        </button>
      </div>
    </Interactive3DCard>
  );
}

function proposalDateLabel(dateString) {
  const date = new Date(`${dateString}T12:00:00`);
  const weekday = date.toLocaleDateString('vi-VN', { weekday: 'long' });
  const dateLabel = date.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  return { weekday, date: dateLabel };
}

export function TutorShell({ title, subtitle, children }) {
  const [open, setOpen] = useState(false);
  const { requests } = useTutorWorkspace();

  return (
    <div className="tutor-stitch tutor-stitch--with-sidebar">
      {open && (
        <>
          <TutorSidebar
            open={open}
            onClose={() => setOpen(false)}
            pendingCount={requests.filter((item) => item.status === 'pending').length}
          />
          <button
            className="workspace-scrim"
            aria-label="Đóng điều hướng"
            onClick={() => setOpen(false)}
          />
        </>
      )}
      <TutorHeader onOpen={() => setOpen(true)} />
      <main className="tutor-stitch-container">
        <nav className="tutor-stitch-breadcrumb" aria-label="Đường dẫn trang">
          <Link to="/tutor/dashboard"><Home size={14} /> Bàn làm việc</Link>
          <ChevronRight size={14} /><span className="current">{title}</span>
        </nav>
        <div className="tutor-stitch-page-head">
          <div className="tutor-stitch-page-head__title-group">
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        {children}
      </main>
      <TutorFooter />
    </div>
  );
}

export function TutorProfile() {
  const domain = useDemoDomain();
  const { subjects: catalogSubjects = [], educationLevels = [], profiles, tutorId, reviews = [], wallets = {}, payoutRequests = [] } = domain;
  const { user } = useDemoAuth();
  const { sessionMinutes, setSessionMinutes, lessons, availability } = useTutorWorkspace();
  const [searchParams] = useSearchParams();
  const [profile, setProfile] = useTutorProfile();
  const apiMode = isApiMode();
  const isPreview = searchParams.get('view') === 'preview';
  const liveReviews = useLessonReviewPage(apiMode && isPreview ? '/api/tutors/me/reviews' : null, { accountContext: user?.context });
  const previewAvatar = useOwnAvatarMedia(apiMode && isPreview);
  const evaluation = useTutorEvaluationSummary(apiMode && isPreview, lessons);
  const [previewVideos, setPreviewVideos] = useState([]);
  const { tutorProfileLoadError, tutorProfileRaw, saveTutorOccupation, refresh, loading } = domain;

  useEffect(() => {
    if (!apiMode || !isPreview) return undefined;
    const controller = new AbortController();
    listVideos(1, controller.signal).then((res) => {
      if (!controller.signal.aborted && res.ok) setPreviewVideos(res.data?.data || []);
    });
    return () => controller.abort();
  }, [apiMode, isPreview]);

  const [draft, setDraft] = useState(() => ({
    ...profile,
    levels: Array.isArray(profile.levels) ? profile.levels : [],
    sessionMinutes,
  }));

  const [saved, setSaved] = useState(false);
  const [profileDraftBase, setProfileDraftBase] = useState(null);
  const [profileError, setProfileError] = useState('');
  const [hydratedTutorId, setHydratedTutorId] = useState(null);
  const hasProfile = Boolean(tutorId && profiles.some(item => item.id === tutorId));
  const profileReady = !apiMode || hasProfile && hydratedTutorId === tutorId;
  const [profileSaving, setProfileSaving] = useState(false);

  useEffect(() => {
    if (!apiMode || !hasProfile || hydratedTutorId === tutorId) return;
    const profileFields = {
      ...profile, sessionMinutes,
      formatIds: tutorProfileRaw.tutor_formats.map(row => row.format),
      travelRadiusKm: tutorProfileRaw.max_travel_distance_meters == null ? '' : String(tutorProfileRaw.max_travel_distance_meters / 1000),
    };
    setDraft(profileFields);
    setProfileDraftBase(profileFields);
    setHydratedTutorId(tutorId);
  }, [apiMode, tutorId, hasProfile]);

  const change = (key, value) => {
    setDraft({ ...draft, [key]: value });
    setSaved(false);
  };

  const previewCourses = selectFourWeekCourses(domain, { tutorId });
  if (apiMode && (tutorProfileLoadError || !hasProfile)) {
    return <TutorShell title="Hồ sơ gia sư">
      <p role="status">{loading || !tutorProfileLoadError ? 'Đang tải hồ sơ gia sư…' : <>
        Không tải được hồ sơ gia sư.
        {tutorProfileLoadError.requestId && <> Mã yêu cầu: {tutorProfileLoadError.requestId}</>}
      </>}</p>
      {tutorProfileLoadError && <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary"
        onClick={() => refresh()} disabled={loading}>Thử lại</button>}
    </TutorShell>;
  }

  // 1. Preview Mode
  if (isPreview) {
    const storedProfile = profiles.find(item => item.id === tutorId);
    const previewInitials =
      profile.initials ||
      String(profile.name || 'Gia sư')
        .split(/\s+/)
        .filter(Boolean)
        .slice(-2)
        .map((part) => part[0])
        .join('')
        .toUpperCase() ||
      'GS';
    const publicReviews = apiMode ? liveReviews.rows : reviews.filter(
      review => review.tutorId === tutorId && review.visibility === 'public' && review.moderationStatus === 'approved',
    );
    const verifiedIdentity = Boolean(
      user?.identityVerificationStatus === 'verified' ||
      profile?.identityVerificationStatus === 'verified' ||
      (profile?.verified && user?.identityVerificationStatus !== 'unverified')
    );
    const publishedPreviewVideo = previewVideos.find((v) => v.published && v.status === 'approved' && VIDEO_PLAYBACK_TYPES.includes(v.mimeType) && validVideoAccessUrl(videoAccessUrl(v.id), v.id));
    const earnedBadges = evaluation?.teachingEnded
      ? [
          evaluation.friendlyBadge && { key: 'friendly', icon: 'badge_friendly', title: 'Gia sư thân thiện', desc: 'Đạt chuẩn tương tác lớp đã kết thúc' },
          evaluation.orderlyBadge && { key: 'orderly', icon: 'badge_orderly', title: 'Gia sư nền nếp', desc: 'Đúng giờ theo đối chiếu điểm danh' },
          evaluation.dedicatedBadge && { key: 'dedicated', icon: 'badge_dedicated', title: 'Gia sư tận tụy', desc: 'Chuẩn bị học liệu đầy đủ' },
        ].filter(Boolean)
      : [];
    const projectedRank = evaluation?.rankProjection?.rankCode;

    return (
      <TutorShell title="Hồ sơ & lịch sử giảng dạy" subtitle="Bản xem trước hồ sơ đã lưu · Không công khai thông tin riêng của người học">
        <nav className="tutor-profile-view-tabs" aria-label="Chế độ hồ sơ">
          <Link to="/tutor/profile">Chỉnh sửa hồ sơ</Link>
          <Link to="/tutor/profile?view=preview" aria-current="page">Xem trước & lịch sử</Link>
        </nav>
        <div className="tutor-stitch-profile-grid tutor-profile-preview">
          <div className="tutor-profile-preview-main">
            <ScrollReveal variant="fade-up">
              <section className="tutor-stitch-card tutor-profile-preview-hero" aria-labelledby="tutor-preview-name" style={{ position: 'relative', overflow: 'hidden' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap', flex: 1 }}>
                  <div className="tutor-profile-preview-avatar" aria-hidden="true">
                    {apiMode && previewAvatar.avatarUrl ? (
                      <img
                        src={previewAvatar.avatarUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '28px' }}
                      />
                    ) : (
                      previewInitials
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: '220px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <span className={`coral-badge-3d ${verifiedIdentity ? 'coral-badge-3d--verified' : 'coral-badge-3d--neutral'}`}>
                        <TNMIcon name="tutor_profile" size={30} motion="lift" />
                        <span>{verifiedIdentity ? 'Hồ sơ gia sư đã xác minh eKYC' : 'Hồ sơ gia sư chưa xác minh eKYC'}</span>
                      </span>
                    </div>
                    <h2 id="tutor-preview-name">{profile.name || 'Chưa cập nhật tên'}</h2>
                    <p>{profile.subjects || 'Chưa cập nhật môn dạy'}</p>
                    <div className="tutor-profile-preview-facts">
                      <span>{profile.levels.join(' · ') || 'Chưa chọn cấp học'}</span>
                      <span>
                        {evaluation?.averageRating != null
                          ? `★ ${Number(evaluation.averageRating).toLocaleString('vi-VN')} / 10`
                          : Number.isFinite(profile.rating)
                            ? `★ ${profile.rating} (demo)`
                            : 'Chưa có đánh giá'}
                      </span>
                    </div>
                  </div>
                </div>
              </section>
            </ScrollReveal>

            <section className="tutor-stitch-card" aria-labelledby="tutor-preview-intro">
              <div className="tutor-stitch-card__title-group">
                <div className="tutor-stitch-card__icon-wrap">
                  <School size={20} />
                </div>
                <h2 id="tutor-preview-intro" className="tutor-stitch-card__title">Giới thiệu & phương pháp giảng dạy</h2>
              </div>
              <p className="tutor-profile-preview-bio">
                {profile.bio || 'Chưa bổ sung phần giới thiệu. Bạn có thể cập nhật tại chế độ chỉnh sửa hồ sơ.'}
              </p>
              <div className="tutor-profile-preview-facts">
                {profile.levels.map(level => (
                  <span key={level} className="tutor-stitch-badge tutor-stitch-badge--primary">{level}</span>
                ))}
              </div>
              <div className="tutor-profile-qualifications">
                <h3>Bằng cấp & kinh nghiệm</h3>
                <div className="tutor-profile-competency-grid">
                  <div>
                    <School size={20} />
                    <strong>Cơ sở học tập</strong>
                    <p>{storedProfile?.university || 'Chưa bổ sung cơ sở học tập.'}</p>
                    <small>{apiMode ? 'Thông tin hồ sơ đã lưu' : 'Thông tin hồ sơ demo · Chưa đối chiếu văn bằng'}</small>
                  </div>
                  <div>
                    <Clock size={20} />
                    <strong>Kinh nghiệm giảng dạy</strong>
                    <p>{storedProfile?.experience || 'Chưa bổ sung kinh nghiệm.'}</p>
                    <small>{apiMode ? 'Thông tin tự khai trong hồ sơ' : 'Thông tin do hồ sơ demo cung cấp'}</small>
                  </div>
                </div>
              </div>
              <section className="tutor-profile-video" aria-labelledby="tutor-preview-video">
                <div className="tutor-profile-video-poster">
                  <Video size={40} aria-hidden="true" />
                  <span className={`tutor-stitch-badge ${publishedPreviewVideo ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--neutral'}`}>
                    {publishedPreviewVideo ? 'Video đã duyệt & công khai' : 'Chưa có video'}
                  </span>
                  <p>Video giới thiệu phương pháp giảng dạy</p>
                </div>
                <div className="tutor-profile-video-caption">
                  <h3 id="tutor-preview-video">{publishedPreviewVideo?.title || 'Video giới thiệu bản thân'}</h3>
                  {publishedPreviewVideo ? (
                    <AccountVideoPlayer key={publishedPreviewVideo.id} video={publishedPreviewVideo} />
                  ) : (
                    <>
                      <p>
                        {apiMode
                          ? 'Chưa có video đã được duyệt nội dung và bật công khai. Bạn có thể tải và công khai video tại tab Chỉnh sửa hồ sơ.'
                          : 'Chưa có video đã lưu. Tích hợp tải và kiểm duyệt video chưa được hỗ trợ trong bản demo.'}
                      </p>
                      <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" disabled>Xem video</button>
                    </>
                  )}
                </div>
              </section>
            </section>

            <section className="tutor-stitch-card" aria-labelledby="tutor-preview-competency">
              <div className="tutor-stitch-card__title-group">
                <div className="tutor-stitch-card__icon-wrap">
                  <School size={20} />
                </div>
                <div>
                  <h2 id="tutor-preview-competency" className="tutor-stitch-card__title">Môn dạy & cấp độ chuyên môn</h2>
                  <p className="tutor-stitch-card__desc">{apiMode ? 'Thông tin môn dạy và cấp học đã lưu trong hồ sơ.' : 'Thông tin môn dạy và cấp học đã lưu trong hồ sơ demo.'}</p>
                </div>
              </div>
              <div className="tutor-profile-competency-grid">
                {profile.subjects.split(',').map(subject => subject.trim()).filter(Boolean).map(subject => (
                  <div key={subject}>
                    <School size={20} />
                    <h3>{subject}</h3>
                    <p>Nội dung chuyên môn từ hồ sơ đã lưu.</p>
                  </div>
                ))}
                {!profile.subjects && <p>Chưa bổ sung môn dạy.</p>}
              </div>
              <div className="tutor-profile-preview-facts">
                {profile.levels.map(level => (
                  <span key={level} className="tutor-stitch-badge tutor-stitch-badge--primary">{level}</span>
                ))}
              </div>
              <p className="tutor-stitch-card__desc">Cấp học ở đây thuộc hồ sơ chung; mỗi gói môn dạy (offering) có danh sách cấp học và lịch riêng.</p>
            </section>

            <section className="tutor-stitch-card" aria-labelledby="tutor-preview-achievements">
              <div className="tutor-stitch-card__title-group">
                <div className="tutor-stitch-card__icon-wrap">
                  <Sparkles size={20} />
                </div>
                <div>
                  <h2 id="tutor-preview-achievements" className="tutor-stitch-card__title">Thành tích & chứng chỉ nổi bật</h2>
                  <p className="tutor-stitch-card__desc">Chỉ hiển thị danh hiệu và chứng chỉ đã được đối chiếu từ backend.</p>
                </div>
              </div>
              {(earnedBadges.length > 0 || (projectedRank && projectedRank !== 'standard')) ? (
                <div className="tutor-profile-badges-row" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', margin: '1rem 0' }}>
                  {earnedBadges.map((b) => (
                    <div key={b.key} className="coral-badge-3d coral-badge-3d--verified" style={{ padding: '8px 14px' }}>
                      <TNMIcon name={b.icon} confirmed={true} size={34} motion="lift" />
                      <div>
                        <strong style={{ fontSize: '0.88rem', display: 'block' }}>{b.title}</strong>
                        <small style={{ fontSize: '0.74rem', color: 'var(--on-surface-variant)' }}>{b.desc}</small>
                      </div>
                    </div>
                  ))}
                  {projectedRank && projectedRank !== 'standard' && (
                    <div className="coral-badge-3d coral-badge-3d--featured" style={{ padding: '8px 14px' }}>
                      <TNMIcon name={`rank_${projectedRank}`} confirmed={true} size={34} motion="pulse" />
                      <div>
                        <strong style={{ fontSize: '0.88rem', display: 'block' }}>{RANK_LABELS[projectedRank] || projectedRank}</strong>
                        <small style={{ fontSize: '0.74rem', color: 'var(--on-surface-variant)' }}>Xếp hạng đã lưu từ chu kỳ 4 tuần</small>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="tutor-profile-empty">
                  <TNMIcon name="trophy_reward" size={68} animated motion="float" />
                  <h3>Chưa có thành tích hoặc chứng chỉ đã đối chiếu</h3>
                  <p>Không suy ra thành tích từ điểm đánh giá, số buổi học hoặc hình ảnh minh họa. Danh hiệu chỉ xuất hiện khi chu kỳ 4 tuần được xác nhận.</p>
                </div>
              )}
            </section>

            {/* Strictly preserved for STITCH test: section[aria-labelledby="tutor-preview-history"] */}
            <section className="tutor-stitch-card" aria-labelledby="tutor-preview-history">
              <div className="tutor-stitch-card__head">
                <div className="tutor-stitch-card__title-group">
                  <div className="tutor-stitch-card__icon-wrap">
                    <CalendarDays size={20} />
                  </div>
                  <div>
                    <h2 id="tutor-preview-history" className="tutor-stitch-card__title">Lịch sử giảng dạy</h2>
                    <p className="tutor-stitch-card__desc">Các buổi học thuộc tài khoản hiện tại; ẩn tên, địa chỉ và ghi chú riêng của người học.</p>
                  </div>
                </div>
                <span className="tutor-stitch-badge tutor-stitch-badge--primary">{lessons.length} buổi</span>
              </div>
              <div className="tutor-profile-history">
                {[...lessons].sort((a, b) => b.date.localeCompare(a.date) || b.start - a.start).map(lesson => (
                  <article key={lesson.id}>
                    <div>
                      <strong>{lesson.subject || 'Buổi học'}</strong>
                      <p>{shortDate(lesson.date)} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}</p>
                    </div>
                    <span className={`tutor-stitch-badge ${lesson.status === 'completed' ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--primary'}`}>
                      {lesson.status === 'completed' ? 'Đã hoàn tất' : lesson.status === 'cancelled' ? 'Đã hủy' : 'Đã lên lịch'}
                    </span>
                  </article>
                ))}
                {!lessons.length && <p className="tutor-stitch-card__desc">Chưa có lịch sử giảng dạy trong tài khoản này.</p>}
              </div>
            </section>

            <section className="tutor-stitch-card" aria-labelledby="tutor-preview-reviews">
              <div className="tutor-stitch-card__head">
                <div className="tutor-stitch-card__title-group">
                  <div className="tutor-stitch-card__icon-wrap">
                    <User size={20} />
                  </div>
                  <div>
                    <h2 id="tutor-preview-reviews" className="tutor-stitch-card__title">Đánh giá & phản hồi</h2>
                    <p className="tutor-stitch-card__desc">{apiMode ? 'Nhận xét đã được duyệt từ các buổi học.' : 'Nhận xét minh họa.'}</p>
                  </div>
                </div>
                {!apiMode && <span className="tutor-stitch-badge tutor-stitch-badge--primary">{publicReviews.length} phản hồi</span>}
              </div>
              {apiMode && <LessonReviewPageStatus list={liveReviews} />}
              <div className="tutor-profile-review-grid">
                {publicReviews.map(review => (
                  <article key={review.id}>
                    <span className="tutor-stitch-badge tutor-stitch-badge--secondary">★ {review.rating} / {isApiMode() ? 10 : 5}</span>
                    <h3>Phản hồi học viên</h3>
                    <p>{apiMode ? (review.comment || 'Học viên chỉ chấm điểm.') : review.text}</p>
                    <small>{review.created_at ? new Date(review.created_at).toLocaleDateString('vi-VN') : review.date || 'Chưa có ngày đăng'}</small>
                  </article>
                ))}
              </div>
              {apiMode && liveReviews.loaded && (
                <ApiPagination meta={liveReviews.meta} onPageChange={liveReviews.setPage} label="Đánh giá của gia sư" />
              )}
              {!publicReviews.length && (!apiMode || liveReviews.loaded) && (
                <div className="tutor-profile-empty">
                  <TNMIcon name="review_request" size={68} animated motion="float" />
                  <h3>Chưa có phản hồi công khai</h3>
                  <p>Đánh giá riêng tư, chưa duyệt hoặc thuộc gia sư khác không hiển thị ở đây.</p>
                </div>
              )}
            </section>
          </div>

          <aside className="tutor-profile-preview-main" aria-label="Thông tin hồ sơ gia sư">
            <section className="tutor-stitch-widget">
              <h2 className="tutor-stitch-card__title">Thông tin chuyên môn</h2>
              <div className="tutor-stitch-info-list" style={{ marginTop: '1rem' }}>
                <div><strong>Môn dạy</strong><p>{profile.subjects || 'Chưa cập nhật'}</p></div>
                <div><strong>Cấp học</strong><p>{profile.levels.join(' · ') || 'Chưa cập nhật'}</p></div>
              </div>
              <Link to="/tutor/profile" className="tutor-stitch-btn tutor-stitch-btn--primary">Chỉnh sửa hồ sơ</Link>
            </section>
            <TutorTierSummary />
            <section className="tutor-stitch-widget">
              <h2 className="tutor-stitch-card__title">Thời khóa biểu dạy học</h2>
              <p className="tutor-profile-notice">Lịch học gắn trực tiếp theo từng lớp trong chu kỳ 4 tuần khi hai bên xác nhận kết nối.</p>
              <div className="tutor-profile-availability">
                {previewCourses.filter((c) => c.courseStatus !== 'completed').length > 0
                  ? previewCourses
                      .filter((c) => c.courseStatus !== 'completed')
                      .map((course) => (
                        <p key={course.id}>
                          {course.subject} · {course.learnerName}
                          <strong>{(course.weeklySlots || []).map((s) => `${s.dayLabel} ${s.timeRange}`).join(', ') || '4 tuần'}</strong>
                        </p>
                      ))
                  : availability.slice(0, 8).map(slot => (
                      <p key={slot.id}>{shortDate(slot.date)}<strong>{timeLabel(slot.start)}–{timeLabel(slot.end)}</strong></p>
                    ))}
                {!previewCourses.some((c) => c.courseStatus !== 'completed') && !availability.length && (
                  <p>Lịch dạy được đồng bộ tự động theo từng lớp 4 tuần.</p>
                )}
              </div>
              <Link to="/tutor/timetable" className="tutor-stitch-btn tutor-stitch-btn--secondary">Xem thời khóa biểu</Link>
            </section>
          </aside>
        </div>
      </TutorShell>
    );
  }

  // 2. Edit Mode
  const isIdentityVerifiedEdit = Boolean(
    user?.identityVerificationStatus === 'verified' ||
    draft?.identityVerificationStatus === 'verified' ||
    (draft?.verified && user?.identityVerificationStatus !== 'unverified')
  );
  return (
    <TutorShell
      title="Hồ sơ gia sư"
      subtitle={apiMode ? 'Hồ sơ sư phạm & thông tin chuyên môn · Dữ liệu tài khoản thực' : 'Hồ sơ sư phạm & thông tin chuyên môn · Bản demo lưu trên thiết bị'}
    >
      <nav className="tutor-profile-view-tabs" aria-label="Chế độ hồ sơ">
        <Link to="/tutor/profile" aria-current="page">Chỉnh sửa hồ sơ</Link>
        <Link to="/tutor/profile?view=preview">Xem trước & lịch sử</Link>
      </nav>
      <div className="tutor-stitch-profile-grid">
        {/* ================= LEFT COLUMN: 7 OF 12 ================= */}
        <StaggerGroup style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minWidth: 0 }}>
          {/* 1. Personal Info & Pedagogy Card */}
          <StaggerItem>
          <Interactive3DCard maxTilt={2.5} liftPx={12} className="tutor-stitch-card">
            <div className="tutor-stitch-card__head">
              <div className="tutor-stitch-card__title-group">
                <TNMIcon name="tutor_profile" size={36} motion="lift" />
                <div>
                  <h2 className="tutor-stitch-card__title">Thông tin cá nhân & Hồ sơ sư phạm</h2>
                  <p className="tutor-stitch-card__desc">Hiển thị trực tiếp trên thẻ tìm kiếm gia sư</p>
                </div>
              </div>
              <span className={`tutor-stitch-badge ${apiMode ? 'tutor-stitch-badge--primary' : 'tutor-stitch-badge--neutral'}`}>
                {apiMode ? 'Hồ sơ API' : 'Hồ sơ demo'}
              </span>
            </div>

            {/* Avatar & Photo row */}
            <TutorAvatarManager
              name={draft.name}
              initials={
                profile.initials ||
                String(draft.name || 'GS')
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(-2)
                  .map((p) => p[0])
                  .join('')
                  .toUpperCase() ||
                'GS'
              }
              apiMode={apiMode}
            />

            {/* Profile Form */}
            {profileError && <p role="alert" style={{ color: 'var(--error)', fontWeight: 600, fontSize: '0.85rem' }}>{profileError}</p>}
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                if (!profileReady || profileSaving) return;
                setProfileSaving(true);
                const changes = apiMode ? {
                  ...(draft.bio !== profileDraftBase.bio ? { bio: draft.bio } : {}),
                  ...(draft.area.trim() !== profileDraftBase.area.trim() ? { addressLine: draft.area.trim() } : {}),
                  ...(draft.formatIds.length !== profileDraftBase.formatIds.length || draft.formatIds.some(format => !profileDraftBase.formatIds.includes(format))
                    ? { formats: draft.formatIds } : {}),
                  ...(draft.travelRadiusKm !== profileDraftBase.travelRadiusKm ? {
                    maxTravelDistanceMeters: draft.travelRadiusKm === '' ? null : Math.round(Number(draft.travelRadiusKm) * 1000),
                  } : {}),
                  ...(draft.levels.length !== profileDraftBase.levels.length || draft.levels.some(level => !profileDraftBase.levels.includes(level))
                    ? { levels: draft.levels } : {}),
                } : draft;
                const result = await setProfile(changes);
                setProfileSaving(false);
                if (result?.error) { setProfileError(result.error); return; }
                if (apiMode) setProfileDraftBase(draft);
                else setSessionMinutes(draft.sessionMinutes);
                setProfileError(''); setSaved(true);
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
            >
              <div className="tutor-stitch-form-group">
                <label htmlFor="tutor-name-input" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                  <span>Họ và tên</span>
                  <span
                    data-testid="tutor-name-verification-status"
                    className={`tutor-stitch-badge ${isIdentityVerifiedEdit && Boolean(draft.name) ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--neutral'}`}
                  >
                    {isIdentityVerifiedEdit && Boolean(draft.name) ? 'Đã xác minh eKYC' : 'Chưa xác minh'}
                  </span>
                </label>
                <input
                  id="tutor-name-input"
                  disabled={!profileReady || profileSaving}
                  readOnly
                  className="tutor-stitch-input"
                  required
                  value={apiMode && user?.identityStatus === 'verified' ? tutorProfileRaw?.tutorLegalName || '' : draft.name}
                  onChange={(event) => change('name', event.target.value)}
                />
                <small>
                  {isIdentityVerifiedEdit
                    ? 'Đã đối chiếu qua hệ thống eKYC. Muốn thay đổi họ tên cần gửi yêu cầu đối chiếu lại.'
                    : 'Thông tin tự khai khi đăng ký (chưa xác minh). Sẽ chuyển sang Đã xác minh eKYC sau khi hoàn tất luồng eKYC của hệ thống.'}
                </small>
              </div>

              <div className="tutor-stitch-form-group">
                <label htmlFor="tutor-dob-input" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                  <span>Ngày sinh</span>
                  <span
                    data-testid="tutor-dob-verification-status"
                    className={`tutor-stitch-badge ${isIdentityVerifiedEdit && Boolean(user?.birthDate) ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--neutral'}`}
                  >
                    {isIdentityVerifiedEdit && Boolean(user?.birthDate) ? 'Đã xác minh eKYC' : 'Chưa xác minh'}
                  </span>
                </label>
                <input
                  id="tutor-dob-input"
                  readOnly
                  className="tutor-stitch-input"
                  value={user?.birthDate || 'Chưa cập nhật'}
                />
              </div>

              <div className="tutor-stitch-form-group">
                <label htmlFor="tutor-subject-input">Môn có thể dạy</label>
                <input
                  id="tutor-subject-input"
                  disabled={isApiMode()}
                  className="tutor-stitch-input"
                  list="tutor-active-subjects"
                  required
                  value={draft.subjects}
                  onChange={(event) => change('subjects', event.target.value)}
                />
                <datalist id="tutor-active-subjects">
                  {catalogSubjects
                    .filter((item) => item.isActive ?? item.is_active)
                    .map((item) => (
                      <option key={item.id} value={item.name} />
                    ))}
                </datalist>
              </div>

              <fieldset disabled={!profileReady || profileSaving} className="tutor-level-options" style={{ border: '1px solid var(--surface-container-high)', padding: '1rem', borderRadius: 'var(--radius-md)', background: 'var(--surface-container-low)' }}>
                <legend style={{ fontWeight: 700, fontSize: '0.875rem', padding: '0 0.5rem', color: 'var(--on-surface)' }}>
                  Cấp độ có thể dạy
                </legend>
                <p style={{ margin: '0 0 0.5rem', fontSize: '0.78rem', color: 'var(--on-surface-variant)' }}>
                  Chọn một hoặc nhiều cấp độ phù hợp.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                  {(isApiMode() ? educationLevels.map(item => item.name) : teachingLevels).map((level) => (
                    <label key={level} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.85rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={draft.levels.includes(level)}
                        onChange={() =>
                          change(
                            'levels',
                            draft.levels.includes(level)
                              ? draft.levels.filter((item) => item !== level)
                              : [...draft.levels, level]
                          )
                        }
                      />
                      <span>{level}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="tutor-stitch-form-group">
                <label htmlFor="tutor-address-input">Địa chỉ giảng dạy cụ thể</label>
                <input
                  id="tutor-address-input"
                  className="tutor-stitch-input"
                  value={draft.area || ''}
                  disabled={!profileReady || profileSaving}
                  onChange={(event) => change('area', event.target.value)}
                  placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố"
                />
                <small>Địa chỉ cụ thể được lưu riêng trong hồ sơ của bạn.</small>
              </div>

              {apiMode && <>
                <fieldset className="tutor-stitch-form-group" disabled={!profileReady || profileSaving}>
                  <legend>Hình thức giảng dạy</legend>
                  {[['online', 'Trực tuyến'], ['in_person', 'Tại nhà']].map(([format, label]) => (
                    <label key={format}>
                      <input type="checkbox" checked={draft.formatIds?.includes(format) || false} onChange={event => change(
                        'formatIds', event.target.checked ? [...draft.formatIds, format] : draft.formatIds.filter(value => value !== format)
                      )} /> {label}
                    </label>
                  ))}
                </fieldset>
                <div className="tutor-stitch-form-group">
                  <label htmlFor="tutor-travel-radius">Bán kính di chuyển (km)</label>
                  <input id="tutor-travel-radius" className="tutor-stitch-input" type="number" min="0.001" max="2147483.647" step="0.001"
                    disabled={!profileReady || profileSaving} value={draft.travelRadiusKm ?? ''}
                    onChange={event => change('travelRadiusKm', event.target.value)} />
                  <small>Để trống nếu bạn chưa đặt bán kính.</small>
                </div>
              </>}

              <p className="tutor-profile-notice">Học phí và thời lượng được quy định riêng cho từng gói môn dạy. Không có thiết lập thời lượng chung trên hồ sơ gia sư.</p>

              <div className="tutor-stitch-form-group">
                <label htmlFor="tutor-bio-textarea">Giới thiệu cách dạy</label>
                <textarea
                  id="tutor-bio-textarea"
                  disabled={!profileReady || profileSaving}
                  className="tutor-stitch-textarea"
                  rows="4"
                  value={draft.bio}
                  onChange={(event) => change('bio', event.target.value)}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '.75rem', paddingTop: '0.5rem' }}>
                {saved ? (
                  <span role="status" style={{ color: 'var(--tertiary)', fontWeight: 700, fontSize: '0.85rem' }}>
                    ✓ Đã lưu hồ sơ thành công.
                  </span>
                ) : <span />}

                <button type="submit" disabled={!profileReady || profileSaving} className="tutor-stitch-btn tutor-stitch-btn--primary">
                  {isApiMode() ? 'Lưu hồ sơ' : 'Lưu hồ sơ demo'}
                </button>
              </div>
            </form>
          </Interactive3DCard>
          </StaggerItem>

          <StaggerItem>
            <TutorOccupationProfileCard key={tutorId || 'no-tutor'} profile={profile}
              serverProfile={apiMode ? tutorProfileRaw : null} saveTutorOccupation={saveTutorOccupation} />
          </StaggerItem>

          <StaggerItem>
          <TutorCredentialsPanel key={tutorId || 'no-tutor'} enabled={apiMode} />
          </StaggerItem>

          {/* 2. Video Introduction Section */}
          <StaggerItem>
            <TutorVideosSection key={`video-${tutorId || 'no-tutor'}`} apiMode={apiMode} />
          </StaggerItem>
        </StaggerGroup>

        {/* ================= RIGHT COLUMN: 5 OF 12 ================= */}
        <StaggerGroup style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minWidth: 0 }}>
          {/* 1. Tutor Tier Summary (Strict test contract: getByLabel('Danh hiệu gia sư')) */}
          <StaggerItem>
          <TutorTierSummary />
          </StaggerItem>

          <StaggerItem>
            <ThemeSettingsCard role="tutor" />
          </StaggerItem>

          {/* 2. Legal Identity & Degree Verification */}
          <StaggerItem>
          <Interactive3DCard maxTilt={3} liftPx={12} className="tutor-stitch-card">
            <div className="tutor-stitch-card__head">
              <div className="tutor-stitch-card__title-group">
                <TNMIcon name="id_verified" confirmed={isIdentityVerifiedEdit} size={36} motion="lift" />
                <div>
                  <h2 className="tutor-stitch-card__title">Định Danh Pháp Lý & Bằng Cấp</h2>
                  <p className="tutor-stitch-card__desc">Định danh eKYC và duyệt nội dung chứng chỉ là hai quy trình riêng</p>
                </div>
              </div>
              <span className={`tutor-stitch-badge ${isIdentityVerifiedEdit ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--neutral'}`}>
                {isIdentityVerifiedEdit ? 'Đã xác minh' : 'Chưa xác minh'}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.65rem 0.85rem', background: 'var(--surface-container-low)', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem' }}>
                <span style={{ color: 'var(--on-surface-variant)' }}>Tên hiển thị:</span>
                <strong style={{ color: 'var(--on-surface)' }}>{draft.name || 'Chưa cập nhật'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.65rem 0.85rem', background: 'var(--surface-container-low)', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem' }}>
                <span style={{ color: 'var(--on-surface-variant)' }}>Định danh thực tế:</span>
                <strong style={{ color: 'var(--on-surface)' }}>
                  {isIdentityVerifiedEdit ? 'Đã xác minh eKYC' : 'Chưa xác minh'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.65rem 0.85rem', background: 'var(--surface-container-low)', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem' }}>
                <span style={{ color: 'var(--on-surface-variant)' }}>Phê duyệt hồ sơ Tutor:</span>
                <span className={`tutor-stitch-badge ${draft.moderationStatus === 'approved' ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--neutral'}`}>
                  {apiMode
                    ? (draft.moderationStatus || 'pending')
                    : (draft.moderationStatus === 'approved' ? 'Đã phê duyệt' : 'Chờ đối chiếu')}
                </span>
              </div>
            </div>

            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--outline)', textAlign: 'center' }}>
              Hồ sơ và chứng chỉ chỉ được công khai sau khi hoàn tất xác minh danh tính và kiểm duyệt.
            </p>
          </Interactive3DCard>
          </StaggerItem>

          {/* 3. Payout Account Bank Card */}
          <StaggerItem>
          {(() => {
            const activeWallet = wallets?.[user?.id] || {};
            const latestPayout = (payoutRequests || []).find((p) => (p.accountId || p.tutorId) === user?.id);
            const bank = latestPayout?.bankName
              ? latestPayout
              : activeWallet?.bankAccount?.bankName
                ? activeWallet.bankAccount
                : null;
            const bankLabel = bank?.bankName || (apiMode ? 'Ví thu nhập gia sư' : 'Chưa liên kết ngân hàng');
            const accountMasked = bank?.accountNumber ? `•••• •••• •••• ${String(bank.accountNumber).slice(-4)}` : 'Chưa có số tài khoản';
            const holderName = bank?.accountHolder || draft.name || 'Chưa cập nhật';
            return (
          <Interactive3DCard maxTilt={3} liftPx={12} className="tutor-stitch-card">
            <div className="tutor-stitch-card__head">
              <div className="tutor-stitch-card__title-group">
                <TNMIcon name="tutor_payout" confirmed={true} size={36} motion="lift" />
                <div>
                  <h2 className="tutor-stitch-card__title">Tài Khoản Nhận Thu Nhập</h2>
                  <p className="tutor-stitch-card__desc">{apiMode ? 'Quản lý ví điện tử và yêu cầu rút thu nhập' : 'Đồng bộ với cấu hình ví gia sư'}</p>
                </div>
              </div>
              <span className="tutor-stitch-badge tutor-stitch-badge--neutral">{apiMode ? 'Liên kết ví' : (bank ? 'Đã liên kết' : 'Chưa liên kết')}</span>
            </div>

            <div className="tutor-stitch-bank-card">
              <span className="tutor-stitch-bank-card__brand">{apiMode ? 'Chi trả qua ví gia sư' : 'Tài khoản nhận chi trả (Demo)'}</span>
              <div className="tutor-stitch-bank-card__name">{bankLabel}</div>
              <div className="tutor-stitch-bank-card__number">{accountMasked}</div>
              <div className="tutor-stitch-bank-card__holder">
                <div>
                  <small style={{ opacity: 0.7, fontSize: '0.68rem' }}>Chủ tài khoản</small>
                  <strong style={{ display: 'block', fontSize: '0.85rem' }}>{holderName}</strong>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <small style={{ opacity: 0.7, fontSize: '0.68rem' }}>Trạng thái chi trả</small>
                  <strong style={{ display: 'block', fontSize: '0.85rem' }}>{apiMode ? 'Xem tại Ví' : (bank ? 'Đã kết nối' : 'Chưa kết nối')}</strong>
                </div>
              </div>
            </div>

            <Link to="/tutor/wallet" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ width: '100%' }}>
              Quản lý tài khoản ngân hàng
            </Link>
          </Interactive3DCard>
            );
          })()}
          </StaggerItem>

          {/* 4. Student Card Verification (Strict test contract: TutorVerification) */}
          <StaggerItem>
          <TutorVerification />
          </StaggerItem>

          {/* 5. Appeals & Support Link */}
          <StaggerItem>
          <div style={{ textAlign: 'center', padding: '0.5rem' }}>
            <Link to="/appeals" style={{ fontSize: '0.85rem', color: 'var(--primary)', fontWeight: 700, textDecoration: 'none' }}>
              Cần thay đổi CCCD hoặc gửi kháng cáo tới Admin? →
            </Link>
          </div>
          </StaggerItem>
        </StaggerGroup>
      </div>
      {apiMode && <TutorOfferingsSection />}
    </TutorShell>
  );
}

export function TutorRequests() {
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const { requests, lessons = [], setListQuery, loading, requestLoadError, refresh } = useTutorWorkspace();
  const showRequestFeedback = isApiMode() && (loading || requestLoadError);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const evaluation = useTutorEvaluationSummary(isApiMode(), lessons);
  const restricted = evaluation?.newClassAllowed === false;

  useEffect(() => {
    if (!isApiMode()) return undefined;
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (isApiMode()) setListQuery('requests', {
      q: debouncedQuery.trim() || undefined,
      status: status === 'all' ? undefined : status,
      completion: status === 'accepted' ? 'incomplete' : undefined,
      page: 1,
    });
  }, [status, debouncedQuery, setListQuery]);

  const filtered = isApiMode() ? requests : requests.filter((item) => {
    if (status !== 'all' && item.status !== status) return false;
    if (!query) return true;
    const q = query.toLowerCase();
    return [item.subject, item.learner, item.area].some(value => typeof value === 'string' && value.toLowerCase().includes(q));
  });

  return (
    <TutorShell
      title="Hộp thư yêu cầu học"
      subtitle="Theo dõi các yêu cầu học khóa 4 tuần, lịch học gắn trực tiếp theo lớp và phản hồi xác nhận"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {restricted && (
          <div className="tutor-restriction-banner" role="alert">
            <div>
              <strong>Hạn chế nhận nghĩa vụ dạy mới</strong>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.84rem' }}>
                Tài khoản gia sư hiện bị khóa nhận yêu cầu/lớp mới theo kết quả vắng mặt đã được xác minh ({evaluation?.verifiedNoShowLessons ?? 0} buổi). Các lớp hiện hành vẫn tiếp tục bình thường.
              </p>
            </div>
            <Link to="/appeals" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ fontSize: '0.82rem' }}>
              Gửi kháng cáo
            </Link>
          </div>
        )}
        {/* Top Filter Bar */}
        <ScrollReveal variant="fade-up">
        <div className="tutor-stitch-card" style={{ padding: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
            <div className="tutor-requests-tabs" style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', paddingBottom: '2px' }}>
              {[
                ['all', 'Tất cả'],
                ['pending', 'Chờ phản hồi'],
                ['accepted', 'Đã nhận'],
                ['rejected', 'Đã từ chối'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={status === val}
                  onClick={() => setStatus(val)}
                  style={{
                    padding: '0.45rem 1rem',
                    borderRadius: 'var(--radius-full)',
                    border: 'none',
                    background: status === val ? 'var(--primary)' : 'var(--surface-container-low)',
                    color: status === val ? '#ffffff' : 'var(--on-surface-variant)',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    transition: 'all 180ms ease',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ position: 'relative', minWidth: '220px', flex: 1, maxWidth: '360px' }}>
              <input
                className="tutor-stitch-input"
                style={{ padding: '0.5rem 0.85rem' }}
                placeholder="Tìm kiếm môn, học sinh..."
                aria-label="Tìm yêu cầu học"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>
        </div>
        </ScrollReveal>

        {/* Requests List */}
        {showRequestFeedback && <RequestLoadFeedback loading={loading} error={requestLoadError} retry={refresh} />}
        <StaggerGroup style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {filtered.map((item) => (
            <StaggerItem key={item.id}>
            <Link
              to={`/tutor/requests/${item.id}`}
              aria-label={`Xem yêu cầu ${item.subject || 'học'} của ${item.learner || 'người học chưa cập nhật tên'}`}
              style={{
                textDecoration: 'none',
                color: 'inherit',
                display: 'block',
              }}
            >
              <article
                data-3d-surface="true"
                className="tutor-stitch-card tutor-request-row"
                style={{
                  padding: '1.25rem',
                  transition: 'all 180ms ease',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', minWidth: 0, flex: 1 }}>
                    <div className="tutor-stitch-card__icon-wrap">
                      <CalendarDays size={20} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.2rem' }}>
                        <strong style={{ fontSize: '1.05rem', color: 'var(--on-surface)' }}>{item.subject}</strong>
                        <span>•</span>
                        <span style={{ fontWeight: 600, color: 'var(--on-surface)' }}>{item.learner || 'Chưa cập nhật người học'}</span>
                      </div>
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--on-surface-variant)' }}>
                        {item.schedule ? `${item.schedule} · Khóa 4 tuần` : 'Khóa 4 tuần theo đề xuất'}
                        {item.received ? ` • ${item.received}` : ''}
                        {Number.isFinite(item.sessionFee) ? ` • ${formatFee(item.sessionFee)} / buổi` : ''}
                      </p>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexShrink: 0, marginLeft: 'auto' }}>
                    <Badge tone={requestTone(item)}>{requestLabel(item, 'tutor')}</Badge>
                    <ArrowRight size={18} color="var(--outline)" />
                  </div>
                </div>
              </article>
            </Link>
            </StaggerItem>
          ))}

          {!showRequestFeedback && !filtered.length && (
            <div className="tutor-stitch-card" style={{ textAlign: 'center', padding: '3rem 1.5rem', color: 'var(--outline)' }}>
              <TNMIcon name="review_request" size={68} animated motion="float" />
              <p style={{ margin: '0.75rem 0 0', fontSize: '0.95rem', color: 'var(--on-surface-variant)' }}>Không có yêu cầu học nào khớp với bộ lọc.</p>
            </div>
          )}
        </StaggerGroup>
        <ApiPagination resource="requests" label="Phân trang yêu cầu học" />
      </div>
    </TutorShell>
  );
}

export function TutorRequestDetail() {
  const { id } = useParams();
  const { requests, lessons = [], decide, consentRequest, loading, requestLoadError, refresh } = useTutorWorkspace();
  const apiMode = isApiMode();
  const [error, setError] = useState('');
  const [scheduling, setScheduling] = useState(null);
  const [consentedLocal, setConsentedLocal] = useState(false);
  const [consentBusy, setConsentBusy] = useState(false);
  const [restrictedFromAction, setRestrictedFromAction] = useState(false);
  const evaluation = useTutorEvaluationSummary(isApiMode(), lessons);
  const newClassRestricted = restrictedFromAction || evaluation?.newClassAllowed === false;

  useEffect(() => {
    setError('');
    setScheduling(null);
    setConsentedLocal(false);
    setConsentBusy(false);
  }, [id]);

  const request = requests.find((item) => item.id === id);

  if (apiMode && (loading && !request || (requestLoadError && requestLoadError.status !== 404))) {
    return (
      <TutorShell title="Chi tiết yêu cầu">
        <RequestLoadFeedback loading={loading} error={requestLoadError} retry={refresh} />
      </TutorShell>
    );
  }
  if (!request) {
    return (
      <TutorShell
        title="Không tìm thấy yêu cầu"
        subtitle="Yêu cầu không tồn tại hoặc không thuộc tài khoản hiện tại."
      >
        <Link to="/tutor/requests" className="tutor-stitch-btn tutor-stitch-btn--secondary">
          Về danh sách
        </Link>
      </TutorShell>
    );
  }

  const displayGoal = (request.note || request.notes || request.goal || '').trim();
  const isFunded = ['reserved', 'bound'].includes(request.funding?.fundingStatus);
  const isConditionallyConsented =
    consentedLocal || request.funding?.consentStatus === 'approved';
  const isServerBound =
    Boolean(scheduling) &&
    !schedulingPending(scheduling) &&
    scheduling?.status === 'completed' &&
    scheduling?.winnerIds?.includes(scheduling?.requestId);
  const proposals = proposedLessons(request);
  const resolvedTotalSessions =
    request.totalSessions ||
    (Array.isArray(request.weeklySlots) && request.weeklySlots.length
      ? request.weeklySlots.length * 4
      : proposals.length ? proposals.length * 4 : null);
  const resolvedMode =
    request.mode ||
    request.format ||
    (Array.isArray(request.formats) && request.formats.length ? request.formats.join(', ') : null) ||
    'Trực tuyến / Tại nhà';

  return (
    <TutorShell
      title="Chi tiết yêu cầu"
      subtitle={`Mã yêu cầu: #${request.id}${request.received ? ` • Ngày nhận: ${request.received}` : ''}`}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <Link
          to="/tutor/requests"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            fontSize: '0.85rem',
            fontWeight: 700,
            color: 'var(--primary)',
            textDecoration: 'none',
          }}
        >
          <ArrowLeft size={16} /> Quay lại danh sách yêu cầu
        </Link>

        {/* Top 4 KPI Cards */}
        <StaggerGroup className="tutor-stitch-kpis">
          <StaggerItem>
            <Interactive3DCard maxTilt={3.5} liftPx={12} className="tutor-stitch-kpi-card">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}><TNMIcon name="schedule" size={34} motion="lift" /><span className="tutor-stitch-kpi-card__label">Số buổi khóa 4 tuần</span></div>
              <div className="tutor-stitch-kpi-card__value" style={{ fontSize: '1.35rem', margin: '0.35rem 0' }}>
                {resolvedTotalSessions ?? '—'} buổi
              </div>
              <p className="tutor-stitch-kpi-card__sub">Khóa 4 tuần · Lịch gắn trực tiếp theo lớp</p>
            </div>
            </Interactive3DCard>
          </StaggerItem>
          <StaggerItem>

            <Interactive3DCard maxTilt={3.5} liftPx={12} className="tutor-stitch-kpi-card">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}><TNMIcon name="review_request" size={34} motion="lift" /><span className="tutor-stitch-kpi-card__label">Trạng thái yêu cầu</span></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--tertiary)', fontWeight: 800, fontSize: '1.1rem', margin: '0.35rem 0' }}>
                {requestLabel(request, 'tutor')}
              </div>
              <p className="tutor-stitch-kpi-card__sub">Trạng thái của yêu cầu đã lưu</p>
            </div>
            </Interactive3DCard>
          </StaggerItem>
          <StaggerItem>

            <Interactive3DCard maxTilt={3.5} liftPx={12} className="tutor-stitch-kpi-card">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}><TNMIcon name="wallet_balance" size={34} motion="lift" /><span className="tutor-stitch-kpi-card__label">Thù lao gia sư</span></div>
              <div className="tutor-stitch-kpi-card__value" style={{ fontSize: '1.35rem', color: 'var(--secondary)', margin: '0.35rem 0' }}>
                {Number.isFinite(request.sessionFee) ? `${formatFee(request.sessionFee)}` : 'Chưa có học phí'}
              </div>
              <p className="tutor-stitch-kpi-card__sub">/ buổi · Học phí cố định</p>
            </div>
            </Interactive3DCard>
          </StaggerItem>
          <StaggerItem>

            <Interactive3DCard maxTilt={3.5} liftPx={12} className="tutor-stitch-kpi-card">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}><TNMIcon name="in_person_lesson" size={34} motion="lift" /><span className="tutor-stitch-kpi-card__label">Hình thức học</span></div>
              <div className="tutor-stitch-kpi-card__value" style={{ fontSize: '1.35rem', color: 'var(--tertiary)', margin: '0.35rem 0' }}>
                {resolvedMode}
              </div>
              <p className="tutor-stitch-kpi-card__sub">Không thương lượng giá hoặc lịch</p>
            </div>
          </Interactive3DCard>
          </StaggerItem>
        </StaggerGroup>

        {/* 2-Column Detail Layout */}
        <div className="tutor-stitch-grid">
          {/* Main Info */}
          <div className="tutor-stitch-col-main">
            {/* Request Content Card */}
            <div className="tutor-stitch-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                <div>
                  <Badge tone={requestTone(request)}>{requestLabel(request, 'tutor')}</Badge>
                  <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0.5rem 0 0.25rem' }}>
                    {request.subject}
                  </h2>
                </div>
              </div>

              <div
                style={{
                  padding: '1rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--surface-container-low)',
                  marginBottom: '1.25rem',
                  fontStyle: displayGoal ? 'italic' : 'normal',
                  color: displayGoal ? 'var(--on-surface)' : 'var(--on-surface-variant)',
                }}
              >
                {displayGoal ? `“${displayGoal}”` : 'Người học chưa ghi mục tiêu học tập.'}
              </div>

              <div className="tutor-profile-form-columns" style={{ marginBottom: '1.5rem', fontSize: '0.88rem' }}>
                <div style={{ padding: '0.75rem', background: 'var(--surface-bright, #ffffff)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--surface-container-high, var(--surface-container))' }}>
                  <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--on-surface-variant)', fontWeight: 700 }}>Người học:</span>
                  <strong style={{ fontSize: '1rem' }}>{request.learner}</strong>
                </div>
              </div>

              {/* Preferred times section */}
              <section className="request-preferred-times">
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.45rem' }}>
                  Lịch học đề xuất · Khóa 4 tuần
                </h3>
                <p style={{ margin: '0 0 0.75rem', fontSize: '0.84rem', color: 'var(--on-surface-variant)', lineHeight: 1.55 }}>
                  Lịch học gắn trực tiếp với lớp trong chu kỳ 4 tuần (4 × số buổi/tuần), bắt đầu từ buổi gần nhất sau khi hai bên xác nhận và tự động kết thúc khi học đủ số buổi.
                </p>

                {proposals.length ? (
                  <div className="request-preferred-times__table-wrap">
                    <table className="request-preferred-times__table">
                      <thead>
                        <tr>
                          <th>Ngày</th>
                          <th>Khung giờ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {proposals.map((proposal) => {
                          const date = proposalDateLabel(proposal.date);
                          return (
                            <tr key={proposal.id}>
                              <td>
                                <strong>{date.weekday}</strong>
                                <span>{date.date}</span>
                              </td>
                              <td>
                                {timeLabel(proposal.start)} – {timeLabel(proposal.end)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{ color: 'var(--on-surface-variant)', fontSize: '0.9rem' }}>
                    {request.schedule || 'Chưa có khung giờ cụ thể.'}
                  </p>
                )}
              </section>
            </div>
          </div>

          {/* Decision / Action Sidebar */}
          <div className="tutor-stitch-col-side">
            <div className="tutor-stitch-widget">
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: '0 0 0.5rem' }}>Phản hồi yêu cầu</h3>
              {apiMode && (
                <p style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--on-surface)', margin: '0 0 0.5rem' }}>
                  {isFunded
                    ? 'Người học đã giữ học phí.'
                    : 'Chưa giữ học phí. Bước 1: Gia sư chấp thuận điều kiện · Bước 2: Học viên giữ học phí để hệ thống chốt lịch.'}
                  {request.funding?.amountMinor != null &&
                    ` ${request.funding.sessionCount ?? resolvedTotalSessions ?? '—'} buổi · ${BigInt(request.funding.amountMinor).toLocaleString('vi-VN')} đ`}
                </p>
              )}
              <p style={{ fontSize: '0.85rem', color: 'var(--on-surface-variant)', lineHeight: 1.5, margin: '0 0 1rem' }}>
                {apiMode ? 'Hệ thống sẽ xếp lịch khóa 4 tuần sau khi học viên giữ học phí.' : 'Nhận yêu cầu sẽ đồng bộ các buổi dạy khóa 4 tuần vào thời khóa biểu trên thiết bị.'} Học phí cố định và lịch học gắn trực tiếp theo lớp.
              </p>

              {scheduling?.batchId && <SchedulingStatus key={scheduling.batchId} receipt={scheduling} />}
              {scheduling && !scheduling.batchId && scheduling.status === 'accepted' && (
                <div className="tutor-stitch-badge tutor-stitch-badge--success flow-success" role="status" style={{ width: '100%', justifyContent: 'center', padding: '0.6rem 0.75rem', marginBottom: '0.75rem' }}>
                  Máy chủ đã xác nhận nhận yêu cầu học.
                </div>
              )}
              {scheduling && !scheduling.batchId && scheduling.status === 'awaiting_schedule' && (
                <p role="status" style={{ fontSize: '0.85rem', color: 'var(--tertiary)', fontWeight: 600, marginBottom: '0.75rem' }}>
                  Đã ghi nhận nhận yêu cầu; đang chờ học viên và hệ thống hoàn tất chốt lịch.
                </p>
              )}
              {newClassRestricted && (
                <div className="tutor-restriction-banner" role="alert" style={{ marginBottom: '0.75rem' }}>
                  <div>
                    <strong>Bị hạn chế nhận lớp mới</strong>
                    <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem' }}>
                      Tài khoản đang bị hạn chế nhận nghĩa vụ dạy mới do vắng mặt đã xác minh. Không thể nhận yêu cầu mới cho tới khi được gỡ hạn chế.
                    </p>
                  </div>
                </div>
              )}
              {error && (
                <p role="alert" style={{ color: 'var(--error)', fontSize: '0.85rem', marginBottom: '0.75rem' }}>
                  {error}
                </p>
              )}

              {request.status === 'pending' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {apiMode && !isFunded ? (
                    isConditionallyConsented ? (
                      <div
                        className="tutor-stitch-badge tutor-stitch-badge--info"
                        role="status"
                        style={{ width: '100%', justifyContent: 'center', padding: '0.55rem 0.75rem', textAlign: 'center' }}
                      >
                        Đã chấp thuận điều kiện · Chờ giữ học phí
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="tutor-stitch-btn tutor-stitch-btn--primary"
                        disabled={newClassRestricted || consentBusy}
                        onClick={async () => {
                          setConsentBusy(true);
                          const res = consentRequest
                            ? await consentRequest(id)
                            : { ok: false, error: 'Chưa kết nối thao tác chấp thuận điều kiện.' };
                          setConsentBusy(false);
                          if (res?.ok) {
                            setError('');
                            setConsentedLocal(true);
                            return;
                          }
                          setConsentedLocal(false);
                          const restricted = isTutorRestrictionError(res);
                          if (restricted) setRestrictedFromAction(true);
                          const message = restricted ? 'Tài khoản đang bị hạn chế nhận lớp mới.'
                            : res?.status === 409 ? 'Yêu cầu đã thay đổi hoặc đã hết hạn chấp thuận.'
                            : 'Chưa thể ghi nhận chấp thuận điều kiện. Vui lòng thử lại.';
                          setError(res?.requestId ? message + ' Mã yêu cầu: ' + res.requestId : message);
                        }}
                      >
                        {consentBusy ? 'Đang gửi…' : 'Chấp thuận điều kiện'}
                      </button>
                    )
                  ) : apiMode ? (
                    <p role="status">Học viên đã giữ học phí. Hệ thống đang xếp lịch.</p>
                  ) : isServerBound ? (
                    <div
                      className="tutor-stitch-badge tutor-stitch-badge--success flow-success"
                      role="status"
                      style={{ width: '100%', justifyContent: 'center', padding: '0.5rem' }}
                    >
                      Đã chốt
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="tutor-stitch-btn tutor-stitch-btn--primary"
                      disabled={newClassRestricted || Boolean(scheduling)}
                      onClick={async () => {
                        const result = await decide(id, 'accepted');
                        if (typeof result === 'string') {
                          if (isTutorRestrictionError(result)) setRestrictedFromAction(true);
                          const mapped =
                            /PRE_MATCH_FUNDING_REQUIRED/i.test(result)
                              ? 'Học viên chưa hoàn tất giữ học phí. Hệ thống chỉ chốt lịch sau khi học viên giữ học phí.'
                              : /CONFLICT|409/i.test(result)
                                ? 'Yêu cầu đang xung đột lịch hoặc trạng thái đã thay đổi trên máy chủ. Vui lòng tải lại trang.'
                                : tutorRestrictionMessage(result);
                          setError(mapped);
                        } else {
                          setError('');
                          setScheduling(result || { status: 'accepted' });
                        }
                      }}
                    >
                      {apiMode
                        ? scheduling
                          ? 'Đang chốt lịch…'
                          : 'Nhận yêu cầu'
                        : 'Nhận yêu cầu'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="tutor-stitch-btn tutor-stitch-btn--secondary"
                    disabled={Boolean(scheduling)}
                    onClick={async () => setError(tutorRestrictionMessage(await decide(id, 'rejected')))}
                  >
                    Từ chối
                  </button>
                </div>
              ) : (
                <div
                  className={`tutor-stitch-badge ${request.status === 'accepted' ? 'tutor-stitch-badge--success flow-success' : 'tutor-stitch-badge--danger flow-error'}`}
                  role="status"
                  style={{ width: '100%', justifyContent: 'center', padding: '0.5rem' }}
                >
                  {requestLabel(request, 'tutor')}
                </div>
              )}
            </div>

            <div className="tutor-stitch-widget">
              <h4 style={{ margin: '0 0 0.5rem', fontSize: '0.95rem', fontWeight: 700 }}>Hỗ trợ &amp; Kháng cáo</h4>
              <p style={{ margin: '0 0 0.75rem', fontSize: '0.8rem', color: 'var(--on-surface-variant)' }}>
                Khiếu nại quyết định kiểm duyệt, hạn chế tài khoản hoặc đối soát giao dịch lớp học. Để báo vắng từng buổi, hãy thao tác trực tiếp trong Chi tiết lớp dạy.
              </p>
              <Link to="/appeals" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ width: '100%' }}>
                Hỗ trợ &amp; Kháng cáo →
              </Link>
            </div>
          </div>
        </div>
      </div>
    </TutorShell>
  );
}
