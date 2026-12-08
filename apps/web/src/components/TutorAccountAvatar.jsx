import { useEffect, useState } from 'react';
import Avatar from './Avatar.jsx';
import { contextSnapshot, snapshotCurrent } from '../api/session-context.js';
import {
  AVATAR_ALLOWED_TYPES, AVATAR_MAX_BYTES, OWN_AVATAR_CHANGED, getOwnAvatar, ownAvatarContent, validAvatarContentUrl,
} from '../api/tutor-credentials.js';

export default function TutorAccountAvatar({ userId, accountContext, initials, name, tone }) {
  const [src, setSrc] = useState('');

  useEffect(() => {
    let controller;
    let objectUrl;
    const release = () => {
      controller?.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = undefined;
    };
    const clear = () => {
      release();
      setSrc('');
    };

    async function load() {
      clear();
      const session = contextSnapshot();
      if (!snapshotCurrent(session) || session.context?.accountId !== userId || session.context.context !== accountContext) return;
      controller = new AbortController();
      const { signal } = controller;
      const metadata = await getOwnAvatar(AbortSignal.any([signal, AbortSignal.timeout(20000)]));
      if (signal.aborted || !snapshotCurrent(session) || !metadata.ok || metadata.data?.userId !== userId) return;
      const { avatar } = metadata.data;
      if (avatar?.status !== 'active' || !validAvatarContentUrl(avatar.url, userId)
        || !AVATAR_ALLOWED_TYPES.includes(avatar.mimeType) || !Number.isSafeInteger(avatar.sizeBytes)
        || avatar.sizeBytes < 1 || avatar.sizeBytes > AVATAR_MAX_BYTES) return;
      const content = await ownAvatarContent(signal);
      if (signal.aborted || !snapshotCurrent(session) || !content.ok || content.status !== 200
        || content.data.type !== avatar.mimeType || content.data.size !== avatar.sizeBytes) return;
      objectUrl = URL.createObjectURL(content.data);
      setSrc(objectUrl);
    }

    window.addEventListener(OWN_AVATAR_CHANGED, load);
    window.addEventListener('tnm:account-context', load);
    window.addEventListener('tnm:context-stale', clear);
    load();
    return () => {
      window.removeEventListener(OWN_AVATAR_CHANGED, load);
      window.removeEventListener('tnm:account-context', load);
      window.removeEventListener('tnm:context-stale', clear);
      release();
    };
  }, [userId, accountContext]);

  return src ? (
    <img className="avatar avatar--sm" src={src} alt={`Ảnh đại diện của ${name}`} referrerPolicy="no-referrer"
      style={{ objectFit: 'cover' }} onError={() => { URL.revokeObjectURL(src); setSrc(''); }} />
  ) : <Avatar initials={initials} name={name} tone={tone} size="sm" />;
}
