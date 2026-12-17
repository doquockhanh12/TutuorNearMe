import { useCallback, useEffect, useState } from 'react';
import ApiPagination from '../../components/ApiPagination.jsx';
import AccountVideoPlayer from '../../components/AccountVideoPlayer.jsx';
import CredentialPreview from '../../components/CredentialPreview.jsx';
import {
  listPublishedCredentials, listPublishedVideos, publishedCredentialContent,
  VIDEO_PLAYBACK_TYPES,
} from '../../api/tutor-credentials.js';
import '../tutor/TutorCredentialsPanel.css';

function usePublishedList(tutorId, load) {
  const [page, setPage] = useState(1);
  const [response, setResponse] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    load(tutorId, page, controller.signal).then(result => {
      if (!controller.signal.aborted) setResponse({ page, result });
    });
    return () => controller.abort();
  }, [tutorId, page, load]);
  const current = response?.page === page ? response.result : null;
  return {
    pending: !current,
    error: current && (!current.ok || !Array.isArray(current.data?.data)) ? current : null,
    rows: current?.ok && Array.isArray(current.data?.data) ? current.data.data : [],
    meta: current?.ok ? current.data?.meta : null,
    setPage,
  };
}

function MediaStatus({ list, label, empty }) {
  if (list.pending) return <p role="status" className="profile-published-media__status">Đang tải {label}…</p>;
  if (list.error) return <p role="status" className="profile-published-media__status profile-published-media__status--error">Không tải được {label}.
    {list.error.requestId && <> Mã yêu cầu {list.error.requestId}.</>}
  </p>;
  return empty ? <p role="status" className="profile-published-media__status">Chưa có {label}.</p> : null;
}

export default function TutorPublishedMedia({ tutorId }) {
  const credentials = usePublishedList(tutorId, listPublishedCredentials);
  const videos = usePublishedList(tutorId, listPublishedVideos);
  const documents = credentials.rows.filter(row => row.contentModerationStatus === 'approved');
  const approvedVideos = videos.rows.filter(row => row.status === 'approved' && row.published === true && VIDEO_PLAYBACK_TYPES.includes(row.mimeType));
  const [playing, setPlaying] = useState(null);
  const [selection, setSelection] = useState(null);
  const [preview, setPreview] = useState(null);
  const closePreview = useCallback(() => { setSelection(null); setPreview(null); }, []);

  useEffect(() => {
    if (!selection) return;
    const controller = new AbortController();
    publishedCredentialContent(tutorId, selection.id, controller.signal).then(result => {
      if (!controller.signal.aborted) setPreview(result);
    });
    return () => controller.abort();
  }, [tutorId, selection]);

  return <div className="profile-published-media">
    <section className="profile-published-media__section" aria-label="Video giới thiệu">
      <h3 className="profile-published-media__heading">Video giới thiệu</h3>
      <MediaStatus list={videos} label="video giới thiệu" empty={!approvedVideos.length} />
      {approvedVideos.length > 0 && <ul className="profile-published-media__list">
        {approvedVideos.map(video => <li key={video.id} className="profile-published-media__item">
          <div className="profile-published-media__row">
            <div className="profile-published-media__meta">
              <strong className="profile-published-media__title">{video.title || 'Video giới thiệu'}</strong>
              <span className="profile-published-media__pill profile-published-media__pill--approved">Đã duyệt</span>
            </div>
            <button type="button" className="button button--secondary button--sm" onClick={() => setPlaying(playing === video.id ? null : video.id)}>
              {playing === video.id ? 'Đóng video' : 'Xem video'}
            </button>
          </div>
          {playing === video.id && (
            <div className="profile-published-media__player">
              <AccountVideoPlayer tutorId={tutorId} video={video} />
            </div>
          )}
        </li>)}
      </ul>}
      <ApiPagination resource="publishedVideos" label="Phân trang video" meta={videos.meta} onPageChange={page => { setPlaying(null); videos.setPage(page); }} />
    </section>
    <section className="profile-published-media__section" aria-label="Chứng chỉ đã công bố">
      <h3 className="profile-published-media__heading">Chứng chỉ đã công bố</h3>
      <MediaStatus list={credentials} label="chứng chỉ đã công bố" empty={!documents.length} />
      {documents.length > 0 && <ul className="profile-published-media__list">
        {documents.map(document => <li key={document.id} className="profile-published-media__item">
          <div className="profile-published-media__row">
            <div className="profile-published-media__meta">
              <strong className="profile-published-media__title">{document.issuer || 'Chứng chỉ'}</strong>
              <div className="profile-published-media__pills">
                <span className="profile-published-media__pill profile-published-media__pill--approved">Nội dung đã duyệt</span>
                <span className={`profile-published-media__pill ${document.authenticityStatus === 'authenticated' ? 'profile-published-media__pill--verified' : 'profile-published-media__pill--unverified'}`}>
                  {document.authenticityStatus === 'authenticated' ? 'Đã xác minh tính xác thực' : 'Chưa xác minh tính xác thực'}
                </span>
              </div>
            </div>
            <button type="button" className="button button--secondary button--sm" disabled={selection?.id === document.id && !preview}
              onClick={() => { setPreview(null); setSelection({ id: document.id }); }}>
              Xem chứng chỉ
            </button>
          </div>
        </li>)}
      </ul>}
      {selection && !preview && <p role="status" className="profile-published-media__status">Đang tải chứng chỉ…</p>}
      {preview?.ok && <CredentialPreview blob={preview.data} fileName="chứng chỉ" onClose={closePreview} />}
      {preview && !preview.ok && <p role="status" className="profile-published-media__status profile-published-media__status--error">Không mở được chứng chỉ.{preview.requestId && <> Mã yêu cầu {preview.requestId}.</>}</p>}
      <ApiPagination resource="publishedCredentials" label="Phân trang chứng chỉ" meta={credentials.meta} onPageChange={page => { closePreview(); credentials.setPage(page); }} />
    </section>
  </div>;
}
