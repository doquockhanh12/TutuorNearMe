import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client.js';
import {
  AVATAR_ALLOWED_TYPES, AVATAR_MAX_BYTES, getUserAvatar, userAvatarContent,
} from '../../api/tutor-credentials.js';

const accountUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default function useTutorAvatar({ enabled, tutorId, profileId, accountId, fromOffering }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    let objectUrl;
    const fail = source => {
      if (!signal.aborted) setState({ failed: true, requestId: source?.requestId });
    };

    async function load() {
      if (typeof profileId !== 'string' || profileId.toLowerCase() !== tutorId.toLowerCase()) return fail();
      let userId = accountId;
      if (fromOffering) {
        // Offering detail identifies the tutor profile. Only the authorized base profile identifies its account.
        const profile = await apiClient(`/api/tutors/${encodeURIComponent(tutorId)}`, { cache: 'no-store', signal });
        if (signal.aborted) return;
        if (!profile.ok || profile.data?.id !== profileId) return fail(profile);
        userId = profile.data.users_tutor_profiles_user_idTousers?.id;
      }
      if (typeof userId !== 'string' || !accountUuid.test(userId)) return fail();

      const metadata = await getUserAvatar(userId, signal);
      if (signal.aborted) return;
      if (!metadata.ok || metadata.data?.userId !== userId) return fail(metadata);
      const { avatar } = metadata.data;
      if (avatar === null) return;
      const expectedPath = `/api/users/${encodeURIComponent(userId)}/avatar/content`;
      if (avatar?.status !== 'active' || avatar.url !== expectedPath || !AVATAR_ALLOWED_TYPES.includes(avatar.mimeType)
        || !Number.isSafeInteger(avatar.sizeBytes) || avatar.sizeBytes < 1 || avatar.sizeBytes > AVATAR_MAX_BYTES) return fail(metadata);

      const content = await userAvatarContent(userId, signal);
      if (signal.aborted || content.status === 404) return;
      if (!content.ok || content.status !== 200 || content.data.type !== avatar.mimeType
        || content.data.size !== avatar.sizeBytes) return fail(content);
      objectUrl = URL.createObjectURL(content.data);
      setState({ url: objectUrl });
    }

    load();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [enabled, tutorId, profileId, accountId, fromOffering, attempt]);

  return {
    url: state?.url,
    failed: state?.failed,
    requestId: state?.requestId,
    onImageError: () => setState({ failed: true }),
    retry: () => {
      setState(null);
      setAttempt(current => current + 1);
    },
  };
}
