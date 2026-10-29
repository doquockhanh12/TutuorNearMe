import test from 'node:test';import assert from 'node:assert/strict';
import {financialMoney,financialError} from '../src/api/payments.js';
test('Wallet money formatting preserves integers beyond JavaScript safe range',()=>{
  assert.equal(financialMoney('9007199254740993'),`${9007199254740993n.toLocaleString('vi-VN')} đ`);
  assert.equal(financialMoney(null),'Chưa có dữ liệu');
});
test('Wallet error text maps trusted codes and never exposes backend exceptions',()=>{
  const text=financialError({code:'INSUFFICIENT_BALANCE',status:409,error:'SQL private details',requestId:'example-request'});
  assert.match(text,/Số dư khả dụng không đủ/);assert.match(text,/example-request/);assert.doesNotMatch(text,/SQL/);
  assert.match(financialError({code:'NETWORK_ERROR',status:0,error:'internal error'}),/Chưa xác nhận/);
});
test('Teaching earnings and evidence errors explain restrictions without disclosing internals',()=>{
  assert.match(financialError({code:'TUTOR_NEW_CLASSES_RESTRICTED',status:409}),/hạn chế nhận nghĩa vụ dạy mới/);
  assert.match(financialError({code:'INSUFFICIENT_CONFIRMED_EARNINGS',status:409}),/fixture/);
  assert.match(financialError({code:'LEARNER_CONFIRMATION_REQUIRED',status:403}),/Tutor không thể tự giải ngân/);
  assert.doesNotMatch(financialError({status:503,error:'private SQL object path'}),/SQL|object path/);
});

test('payOS errors preserve retry guidance and KYC restrictions without disclosing provider details',()=>{
  assert.match(financialError({code:'TOPUP_KYC_REQUIRED',status:403}),/hoàn tất KYC/);
  assert.match(financialError({code:'PAYOS_RESULT_UNCONFIRMED',status:503}),/cùng lệnh nạp/);
  assert.match(financialError({code:'PAYOS_RECONCILIATION_REQUIRED',status:409}),/Chưa ghi có/);
  assert.match(financialError({code:'REAL_TUITION_FUNDING_NOT_ENABLED',status:503}),/Không có học phí nào bị giữ/);
  assert.doesNotMatch(financialError({code:'PAYOS_NOT_CONFIGURED',status:503,error:'merchant credential or bank account'}),/credential|bank account/);
});
