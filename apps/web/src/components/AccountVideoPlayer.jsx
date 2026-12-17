import { useEffect, useState } from 'react';
import { ownVideoContent, publishedVideoContent } from '../api/tutor-credentials.js';

export default function AccountVideoPlayer({ video, tutorId }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    let src;
    const controller = new AbortController();
    const response = tutorId ? publishedVideoContent(tutorId, video, controller.signal) : ownVideoContent(video, controller.signal);
    response.then(content => {
      if (controller.signal.aborted) return;
      if (content.ok) src = URL.createObjectURL(content.data);
      setResult({ video, src, requestId: content.requestId });
    });
    return () => {
      controller.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [tutorId, video]);

  if (result?.video !== video) return <p role="status" className="tutor-video-player__status">Đang tải video…</p>;
  if (!result.src) return <p role="status" className="tutor-video-player__status">Không phát được video.
    {result.requestId && <> Mã yêu cầu {result.requestId}.</>}
  </p>;
  return <video className="tutor-video-player" controls preload="metadata" src={result.src}
    aria-label={video.title || 'Video giới thiệu'} onError={() => setResult({ video })} />;
}
