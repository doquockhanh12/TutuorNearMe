import test from 'node:test';
import assert from 'node:assert/strict';
import { project, testPhoneRestorePlan } from './auth-v5-staging.mjs';

await test('test OTP cleanup restores only its own configuration and preserves subsequent operator changes', () => {
  const before = { external_phone_enabled: false, sms_test_otp: '', sms_test_otp_valid_until: null };
  const fixture = { project, codes: { '12025550131': '123456', '12025550132': '654321' }, validUntil: '2026-11-13T12:00:00.000Z' };
  const own = { external_phone_enabled: true, sms_test_otp: '12025550131=123456,12025550132=654321', sms_test_otp_valid_until: fixture.validUntil };
  assert.equal(testPhoneRestorePlan(before, before, fixture), 'unchanged');
  assert.equal(testPhoneRestorePlan(own, before, fixture), 'restore');
  assert.throws(() => testPhoneRestorePlan({ ...own, sms_test_otp: 'changed-by-operator' }, before, fixture), /EXTERNAL_AUTH_CONFIG_CHANGED/);
  assert.throws(() => testPhoneRestorePlan({ ...own, sms_test_otp_valid_until: '2027-01-01T00:00:00Z' }, before, fixture), /EXTERNAL_AUTH_CONFIG_CHANGED/);
  assert.throws(() => testPhoneRestorePlan(own, before, { ...fixture, project: 'unapproved' }), /EXTERNAL_AUTH_CONFIG_CHANGED/);
});
