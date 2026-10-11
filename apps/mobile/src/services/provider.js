/**
 * Fail-closed boundary. Production requires a Regula adapter AND server-side validation.
 * Never return pass for NFC/liveness merely because an image was captured.
 * No identity documents are uploaded by this stub.
 */
export class KycError extends Error {
  constructor(code, detail = '') { super(detail || code); this.code = code; }
}
export const provider = {
  async inspectDocumentPhoto() {
    // Local capture is not the equivalent of successful OCR, blur detection, or document authentication.
    throw new KycError('LICENSE_MISSING');
  },
  async readAndAuthenticateNfc() {
    throw new KycError('LICENSE_MISSING');
  },
  async checkLivenessAndMatch() {
    throw new KycError('LICENSE_MISSING');
  },
  async submitToBackend() {
    throw new KycError('SERVER_NOT_CONFIGURED');
  },
};
