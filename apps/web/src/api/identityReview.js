import { apiClient } from './client.js';

const base = '/api/admin/identity/reviews';
export const identityEvidenceKinds = ['document_front', 'document_back', 'nfc_portrait', 'liveness_selfie'];
export const currentIdentityReview = () => apiClient(`${base}/current`, { cache: 'no-store' });
export const claimIdentityReview = operationId => apiClient(`${base}/claim-next`, {
  method: 'POST', body: { operationId }, cache: 'no-store',
});

export async function identityReviewEvidence(kind, expectedAssignmentId) {
  if (!identityEvidenceKinds.includes(kind)) return { ok: false, status: 400, code: 'INVALID_EVIDENCE_KIND' };
  const result = await apiClient(`${base}/current/evidence/${kind}?${new URLSearchParams({ expectedAssignmentId })}`, {
    responseType: 'blob', headers: { Accept: 'image/jpeg, image/png, image/webp' }, cache: 'no-store',
  });
  if (result.ok && (!result.data.size || !['image/jpeg', 'image/png', 'image/webp'].includes(result.data.type))) {
    return { ok: false, status: 502, code: 'INVALID_EVIDENCE_IMAGE', error: 'Không đọc được ảnh chứng cứ.' };
  }
  return result;
}

export function decideIdentityReview(decision, input) {
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!['approve', 'reject'].includes(decision) || reason.length < 10 || reason.length > 500 || typeof input.evidenceReviewed !== 'boolean'
    || (decision === 'approve' && !input.evidenceReviewed)) {
    return Promise.resolve({ ok: false, status: 400, code: 'INVALID_REVIEW_DECISION' });
  }
  return apiClient(`${base}/current/${decision}`, { method: 'POST', cache: 'no-store', body: {
    operationId: input.operationId, expectedAssignmentId: input.expectedAssignmentId, reason, evidenceReviewed: input.evidenceReviewed,
  } });
}

export function identityReviewError(result) {
  const message = result.status === 401 ? 'Phiên đăng nhập đã hết hạn.'
    : result.status === 403 ? 'Bạn không có quyền truy cập hồ sơ này.'
      : result.status === 410 ? 'Quy trình duyệt cũ đã ngưng; hãy dùng hàng chờ hồ sơ đang được phân công.'
        : [404, 409].includes(result.status) ? 'Hồ sơ không còn được giao cho bạn hoặc đã hết hạn. Hãy tải lại hồ sơ hiện tại.'
          : result.status === 429 ? 'Bạn thao tác quá nhanh. Vui lòng chờ rồi thử lại.'
            : result.status === 400 ? 'Kiểm tra lý do và xác nhận đã xem chứng cứ.'
              : result.status === 0 ? 'Mất kết nối. Kết quả thao tác chưa được xác nhận; thử lại cùng yêu cầu.'
                : 'Chưa thể xử lý hồ sơ. Vui lòng thử lại sau.';
  return `${message}${result.requestId ? ` Mã yêu cầu: ${result.requestId}` : ''}`;
}
