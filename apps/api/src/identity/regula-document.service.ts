import { ConflictException, Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { RegulaTransportService } from './regula-transport.service.js';
import { array, digest, evidenceError, imageEvidence, object } from './regula-schema.js';
import type { ProviderObject } from './regula-schema.js';
import { identityName } from './nfc-identity.js';

function fail(): never { return evidenceError('DOCUMENT'); }
const ok = 1; // CheckResult.OK; optical evidence is not chip authentication.

@Injectable()
export class RegulaDocumentService {
  constructor(private readonly transport: RegulaTransportService) {}

  async verify(transactionId: string, challengeNonce: string) {
    if (!isUUID(transactionId) || !isUUID(challengeNonce)) fail();
    const path = '/api/v2/transaction/' + transactionId;
    const transaction = object(await this.transport.request('REGULA_DOCUMENT_URL', path));
    if (transaction.transactionId !== transactionId || transaction.tag !== challengeNonce) evidenceError('TRANSACTION_BINDING');
    const processed = object(await this.transport.request('REGULA_DOCUMENT_URL', path + '/process?useCache=true', {
      processParam: { scenario: 'FullAuth', strictSecurityChecks: true, checkAuth: true,
        dateFormat: 'yyyy-MM-dd', depersonalizeLog: true },
    }));
    if (processed.transactionId !== transactionId || processed.tag !== challengeNonce) evidenceError('TRANSACTION_BINDING');
    return parseOpticalDocumentResult(await this.transport.request('REGULA_DOCUMENT_URL', path + '/results?withImages=true'), transactionId, challengeNonce);
  }
}

/** Pure parsing permits rechecking existing evidence without reprocessing or mutating its session. */
export function parseOpticalDocumentResult(payload: unknown, transactionId: string, challengeNonce: string) {
  if (![transactionId, challengeNonce].every(value => isUUID(value))) fail();
  const result = object(payload);
  if (result.ProcessingFinished === 0) throw new ConflictException({ code: 'KYC_DOCUMENT_REPROCESS_NOT_COMPLETE', message: 'Document processing is incomplete; retry the same transaction later' });
  if (result.ProcessingFinished !== 1 || result.CoreLibResultCode !== 0) fail();
  const info = object(result.TransactionInfo);
  if (info.TransactionID !== transactionId || info.Tag !== challengeNonce) evidenceError('TRANSACTION_BINDING');
  const list = array(object(result.ContainerList).List).map(object);
  const container = (type: number, key: string): ProviderObject => {
    const matching = list.filter(item => item.result_type === type);
    if (matching.length !== 1) return fail();
    return object(matching[0][key]);
  };
  const status = container(33, 'Status');
  const optical = object(status.detailsOptical);
  if ([status.optical, optical.overallStatus, optical.docType, optical.text].some(value => value !== ok)
    || (optical.security !== 1 && optical.security !== 2)) fail();
  const candidates = list.filter(item => item.result_type === 9);
  // Newer Web Service responses classify each page; legacy responses aggregate the document.
  const aggregate = candidates.length === 1 && candidates[0]!.page_idx === undefined;
  if (!aggregate && (candidates.length !== 2 || !candidates.some(item => item.page_idx === 0)
    || !candidates.some(item => item.page_idx === 1))) fail();
  const documentTypes = new Set<number>();
  for (const item of candidates) {
    const candidate = object(item.OneCandidate), classification = object(candidate.FDSIDList);
    if (classification.ICAOCode !== 'VNM' || (classification.dType !== 12 && classification.dType !== 20)
      || !Number.isInteger(candidate.ID) || classification.isDeprecated !== false) fail();
    documentTypes.add(classification.dType);
  }
  if (documentTypes.size !== 1) fail();
  const text = container(36, 'Text');
  if (text.dateFormat !== 'yyyy-MM-dd') fail();
  const fields = array(text.fieldList).map(object);
  const opticalField = (type: number): string => {
    const matching = fields.filter(field => field.fieldType === type);
    const visual: string[] = [], otherOptical: string[] = [];
    for (const field of matching) {
      // Names can have no intrinsic validity algorithm while their source comparison passes.
      const comparedName = type === 25 && field.validityStatus === 2 && field.comparisonStatus === ok;
      if (field.status !== ok || (field.validityStatus !== ok && !comparedName)
        || (field.comparisonStatus !== undefined && field.comparisonStatus !== ok && field.comparisonStatus !== 2)) fail();
      for (const check of [...array(field.validityList ?? []), ...array(field.comparisonList ?? [])].map(object)) {
        if (check.status !== ok && check.status !== 2) fail();
      }
      const sources = new Set<string>();
      for (const value of array(field.valueList).map(object)) {
        if (typeof value.source !== 'string' || !['VISUAL', 'BARCODE', 'MRZ'].includes(value.source)) continue;
        if (typeof value.value !== 'string' || !value.value.trim()) fail();
        sources.add(value.source);
        (value.source === 'VISUAL' ? visual : otherOptical).push(value.value.trim());
      }
      if (comparedName && sources.size < 2) fail();
    }
    if (!visual.length || new Set([...visual, ...otherOptical].map(value => type === 25 ? identityName(value) : value)).size !== 1) {
      evidenceError('DOCUMENT_CONSISTENCY');
    }
    return visual[0]!;
  };
  // CCCD's 12-digit identity number is PERSONAL_NUMBER; DOCUMENT_NUMBER may be a separate MRZ serial.
  const identityField = fields.some(field => field.fieldType === 7) ? 7 : 2;
  const documentNumber = opticalField(identityField), legalName = opticalField(25), dateOfBirth = opticalField(5);
  if (!/^\d{12}$/.test(documentNumber) || legalName.length < 2 || legalName.length > 180
    || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) fail();
  const date = new Date(dateOfBirth + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dateOfBirth || date >= new Date()) fail();
  const images = array(container(37, 'Images').fieldList).map(object);
  const selectPage = (page: number) => {
    const values = images.filter(field => field.fieldType === 207).flatMap(field => array(field.valueList).map(object))
      .filter(value => value.source === 'VISUAL' && value.containerType === 1 && value.pageIndex === page);
    if (values.length !== 1) return fail();
    return imageEvidence(values[0]!.value);
  };
  const front = selectPage(0), back = selectPage(1);
  return { frontBase64: front.base64, frontMimeType: front.mimeType, backBase64: back.base64, backMimeType: back.mimeType,
    documentNumber, legalName, dateOfBirth, documentChecksPassed: optical.security === ok,
    opticalSecurity: optical.security === ok ? 'passed' : 'unverified', evidenceSha256: digest(result) };
}
