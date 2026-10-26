import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { RegulaTransportService } from './regula-transport.service.js';
import { array, digest, evidenceError, imageEvidence, object, schemaError } from './regula-schema.js';
import { chipPortraitImage } from './nfc-identity.js';

@Injectable()
export class RegulaFaceService {
  constructor(private readonly transport: RegulaTransportService) {}

  async verify(transactionId: string, challengeNonce: string, rfidPortraitBase64: string) {
    if (!isUUID(transactionId) || !isUUID(challengeNonce)) evidenceError('FACE');
    const portrait = chipPortraitImage(rfidPortraitBase64);
    const live = object(await this.transport.request('REGULA_FACE_URL', '/api/v2/liveness?transactionId=' + transactionId));
    if (live.tag !== challengeNonce || live.transactionId !== transactionId) evidenceError('TRANSACTION_BINDING');
    if (live.code !== 0 || live.status !== 0 || live.type !== 0) evidenceError('LIVENESS');
    const match = object(await this.transport.request('REGULA_FACE_URL', '/api/match', {
      tag: challengeNonce,
      outputImageParams: { crop: { type: 0 } },
      images: [
        { index: 0, type: 2, data: portrait.base64, detectAll: true },
        // Face resolves its own private storage; never fetch a provider-returned fs URI or arbitrary URL.
        { index: 1, type: 3, livenessTransactionId: transactionId, detectAll: true },
      ],
    }));
    if (match.code !== 0) evidenceError('FACE');
    const detections = array(match.detections).map(object);
    if (detections.length !== 2 || ![0, 1].every(index => detections.filter(detection => detection.imageIndex === index
      && detection.status === 0 && array(detection.faces).length === 1
      && object(array(detection.faces)[0]).faceIndex === 0).length === 1)) evidenceError('FACE');
    const chipDetection = detections.find(detection => detection.imageIndex === 0)!;
    const selfieDetection = detections.find(detection => detection.imageIndex === 1)!;
    const selfie = imageEvidence(object(array(selfieDetection.faces)[0]).crop);
    const crop = object(array(chipDetection.faces)[0]).crop;
    // Only the authenticated Face server may normalize a signed JP2 for browser review.
    const normalized = typeof crop === 'string' ? imageEvidence(crop)
      : portrait.mimeType === 'image/jp2' ? schemaError() : portrait;
    const results = array(match.results).map(object);
    if (results.length !== 1) evidenceError('FACE');
    const comparison = results[0];
    const similarity = comparison.similarity;
    if (comparison.firstIndex !== 0 || comparison.secondIndex !== 1 || comparison.firstFaceIndex !== 0
      || comparison.secondFaceIndex !== 0 || comparison.first !== 2 || comparison.second !== 3) evidenceError('FACE');
    // /api/match similarity is already percent. Never substitute distance `score` or enroll/verify scores.
    if (typeof similarity !== 'number' || !Number.isFinite(similarity) || similarity < 0 || similarity > 100) schemaError();
    return { similarity, selfieBase64: selfie.base64, selfieMimeType: selfie.mimeType, chipPortraitBase64: normalized.base64,
      evidenceSha256: digest({ live, match, selfieSha256: digest(selfie.base64) }),
      livenessPassed: true as const, bindingPassed: true as const };
  }
}
