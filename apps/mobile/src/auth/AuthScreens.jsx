import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { accountAuth, authenticationMessage } from './accountAuth.js';

const labels = { learner: 'Learner', tutor: 'Tutor', admin: 'Admin', super_admin: 'Super Admin',
  email_password: 'Email và mật khẩu', phone_password: 'SĐT và mật khẩu', google: 'Google', facebook: 'Facebook', email: 'Email', phone: 'SĐT' };
function Button({ children, onPress, disabled, subtle }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={[s.button, subtle && s.secondary, disabled && s.disabled]}><Text style={[s.buttonText, subtle && s.secondaryText]}>{children}</Text></Pressable>;
}
function Field({ label, value, onChangeText, secret, phone, editable = true }) {
  return <View><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText}
    autoCapitalize="none" autoCorrect={false} secureTextEntry={secret} editable={editable}
    keyboardType={phone ? 'phone-pad' : 'default'} style={s.input} /></View>;
}
function Choice({ values, value, setValue, disabled }) {
  return <View style={s.choices}>{values.map(key => <Button key={key} subtle={key !== value} disabled={disabled} onPress={() => setValue(key)}>{labels[key] ?? key}</Button>)}</View>;
}
function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const active = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function run(operation, message) {
    if (active.current) return null;
    active.current = true; setBusy(true); setError(''); setNotice('');
    try { const result = await operation(); if (mounted.current && message) setNotice(message); return result; }
    catch (failure) { if (mounted.current) setError(authenticationMessage(failure)); return null; }
    finally { active.current = false; if (mounted.current) setBusy(false); }
  }
  return { busy, error, notice, run, setError };
}
function Feedback({ action }) {
  return <>{!!action.error && <Text accessibilityRole="alert" style={s.error}>{action.error}</Text>}
    {!!action.notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{action.notice}</Text>}</>;
}

export function PendingAuthFlow({ revision = 0 }) {
  const [flow, setFlow] = useState(null), [phone, setPhone] = useState(''), [proof, setProof] = useState('');
  const [role, setRole] = useState('learner'), [newPassword, setNewPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const action = useAction();
  const reload = async () => { const next = await accountAuth.getPendingFlow(); setFlow(next); return next; };
  useEffect(() => { let mounted = true; accountAuth.getPendingFlow().then(next => { if (mounted) setFlow(next); }).catch(() => {}); return () => { mounted = false; }; }, [revision]);
  if (!flow) return null;
  const execute = operation => action.run(async () => { const result = await operation(); setProof(''); await reload(); return result; });
  const verify = () => execute(() => {
    const payload = /^[0-9]{4,10}$/.test(proof.trim()) ? { otp: proof.trim() } : { tokenHash: proof.trim() };
    return flow.kind === 'primary' ? accountAuth.verifyPrimary(payload) : accountAuth.verifySignup(payload);
  });
  const reset = () => {
    if (newPassword !== confirmation) { action.setError('Mật khẩu xác nhận không khớp.'); return; }
    void action.run(async () => {
      await accountAuth.resetPassword(newPassword, flow.proof ? {} : { otp: proof.trim() });
      setNewPassword(''); setConfirmation(''); setProof(''); await reload();
    }, 'Đã đặt lại mật khẩu cho vai trò đã chọn. Hãy đăng nhập bằng mật khẩu mới.');
  };
  return <View style={s.card}>
    <Text style={s.title}>Hoàn tất xác minh tài khoản</Text>
    {flow.state === 'waiting_role_consents' ? <>
      <Text style={s.text}>Thay đổi thông tin chính đang chờ sự đồng ý của các tài khoản liên quan. Chuyển sang từng vai trò và xác nhận trong Bảo mật.</Text>
      {flow.requiredAccounts?.map(account => <Text key={typeof account === 'string' ? account : account.id} style={s.text}>{labels[account.role] ?? 'Tài khoản liên quan'}</Text>)}
    </> : flow.state === 'account_selection_required' || flow.accounts?.length ? <>
      <Text style={s.text}>Chọn tài khoản đã được cấp phương thức đăng nhập này.</Text>
      {flow.accounts.map(account => <Button key={account.id} disabled={action.busy} onPress={() => execute(() => accountAuth.selectOAuthAccount(account.id))}>{labels[account.role] ?? account.role}</Button>)}
    </> : flow.nextStep === 'phone_required' ? <>
      <Text style={s.text}>Tài khoản mới cần xác minh SĐT chính. OTP do Supabase quản lý; ứng dụng không tạo mã thử.</Text>
      <Field label="SĐT chính, gồm mã quốc gia" phone value={phone} onChangeText={setPhone} editable={!action.busy}/>
      <Button disabled={action.busy || !phone.trim()} onPress={() => execute(() => accountAuth.submitPhone(phone))}>Gửi mã xác minh</Button>
    </> : flow.nextStep === 'role_required' ? <>
      <Text style={s.text}>Xác nhận vai trò để tạo hồ sơ riêng. Tên đăng nhập được hệ thống tạo; tên pháp lý được xác minh riêng qua eKYC.</Text>
      <Choice values={['learner','tutor']} value={role} setValue={setRole} disabled={action.busy}/>
      <Button disabled={action.busy} onPress={() => execute(() => accountAuth.completeSignup(role))}>Hoàn tất vai trò đã chọn</Button>
    </> : flow.kind === 'recovery' || flow.nextStep === 'password_reset' ? <>
      <Text style={s.text}>Chỉ mật khẩu của vai trò đã yêu cầu khôi phục sẽ được thay đổi.</Text>
      {!flow.proof && <Field label="Mã khôi phục đã nhận" value={proof} onChangeText={setProof} editable={!action.busy}/>}
      <Field label="Mật khẩu mới" secret value={newPassword} onChangeText={setNewPassword} editable={!action.busy}/>
      <Field label="Xác nhận mật khẩu mới" secret value={confirmation} onChangeText={setConfirmation} editable={!action.busy}/>
      <Button disabled={action.busy || !newPassword || !confirmation || (!flow.proof && !proof.trim())} onPress={reset}>Đặt lại mật khẩu</Button>
    </> : <>
      <Text style={s.text}>{flow.verificationTarget === 'current_phone' ? (flow.kind === 'oauth' ? 'Nhập mã Supabase gửi tới SĐT chính hiện tại để tiếp tục liên kết Google/Facebook.' : 'Nhập mã Supabase gửi tới SĐT chính hiện tại để xác thực quyền thay đổi thông tin. Đây chưa phải bước xác nhận thông tin mới.')
        : flow.nextStep === 'email_verification' ? 'Mở liên kết xác nhận email trên thiết bị này, hoặc nhập mã đã nhận nếu email cung cấp mã.' : 'Nhập mã xác minh do Supabase gửi tới SĐT/email chính.'}</Text>
      <Field label="Mã xác minh đã nhận" value={proof} onChangeText={setProof} editable={!action.busy}/>
      <Button disabled={action.busy || !proof.trim()} onPress={verify}>Xác minh</Button>
      {flow.nextStep === 'email_verification' && <Button subtle disabled={action.busy} onPress={() => execute(() => accountAuth.completeSignup())}>Kiểm tra trạng thái xác nhận email</Button>}
    </>}
    <Feedback action={action}/>
    <Button subtle disabled={action.busy} onPress={() => execute(() => accountAuth.cancelFlow())}>Hủy phiên xác minh trên thiết bị</Button>
  </View>;
}

export function AuthScreen({ notice, externalError, callbackRevision = 0 }) {
  const [mode, setMode] = useState('login'), [method, setMethod] = useState('email_password'), [role, setRole] = useState('learner');
  const [identity, setIdentity] = useState(''), [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [choices, setChoices] = useState([]), [flowRevision, setFlowRevision] = useState(0);
  const action = useAction();
  const submit = async selectedRole => {
    if (mode === 'signup' && password !== confirmation) { action.setError('Mật khẩu xác nhận không khớp.'); return; }
    await action.run(async () => {
      const result = mode === 'signup' ? await accountAuth.signup({ method, ...(method === 'email_password' ? { email: identity } : { phone: identity }), password, role })
        : await accountAuth.login(identity, password, selectedRole);
      if (result?.state === 'account_selection_required' && !result.flowId) setChoices(result.accounts ?? []);
      else { setPassword(''); setConfirmation(''); setChoices([]); }
      setFlowRevision(value => value + 1); return result;
    });
  };
  const oauth = (provider, intent) => action.run(() => accountAuth.startProvider(provider, intent));
  const forgot = () => action.run(async () => {
    await accountAuth.forgotPassword(identity, role); setFlowRevision(value => value + 1);
  }, 'Nếu tài khoản đủ điều kiện, hướng dẫn khôi phục sẽ được gửi tới thông tin chính.');
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
    <Text style={s.brand}>TutorNearMe Verify</Text><Text style={s.headline}>{mode === 'signup' ? 'Tạo tài khoản' : 'Đăng nhập tài khoản'}</Text>
    <Text style={s.text}>NestJS xác thực đúng tài khoản và vai trò. Mật khẩu Learner và Tutor được quản lý riêng.</Text>
    <Choice values={['email_password','phone_password']} value={method} setValue={value => { setMethod(value); setIdentity(''); setChoices([]); }} disabled={action.busy}/>
    <Field label={method === 'email_password' ? 'Email chính' : 'SĐT chính, gồm mã quốc gia'} phone={method === 'phone_password'} value={identity} onChangeText={setIdentity} editable={!action.busy}/>
    <Field label="Mật khẩu" secret value={password} onChangeText={setPassword} editable={!action.busy}/>
    {mode === 'signup' && <Field label="Xác nhận mật khẩu" secret value={confirmation} onChangeText={setConfirmation} editable={!action.busy}/>}
    <Text style={s.label}>{mode === 'signup' ? 'Vai trò đăng ký' : 'Vai trò cần khôi phục khi quên mật khẩu'}</Text>
    <Choice values={['learner','tutor']} value={role} setValue={setRole} disabled={action.busy}/>
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}{!!externalError && <Text accessibilityRole="alert" style={s.error}>{externalError}</Text>}<Feedback action={action}/>
    {choices.length ? <View style={s.card}><Text style={s.text}>Mật khẩu khớp với các tài khoản sau. Chọn tài khoản cần mở.</Text>
      {choices.map(account => <Button key={account.id} disabled={action.busy} onPress={() => submit(account.role)}>{labels[account.role] ?? account.role}</Button>)}</View>
      : <Button disabled={action.busy || !identity.trim() || !password || (mode === 'signup' && !confirmation)} onPress={() => submit()}>{mode === 'signup' ? 'Đăng ký và xác minh' : 'Đăng nhập'}</Button>}
    <Button subtle disabled={action.busy || !identity.trim()} onPress={forgot}>Quên mật khẩu của vai trò đã chọn</Button>
    <Button subtle disabled={action.busy} onPress={() => oauth('google', mode === 'signup' ? 'signup' : 'login')}>Tiếp tục với Google</Button>
    {mode === 'login' && <Button subtle disabled={action.busy} onPress={() => oauth('facebook', 'login')}>Đăng nhập Facebook đã liên kết</Button>}
    <Button subtle disabled={action.busy} onPress={() => { setMode(mode === 'login' ? 'signup' : 'login'); setPassword(''); setConfirmation(''); setChoices([]); }}>{mode === 'login' ? 'Chưa có tài khoản? Đăng ký' : 'Đã có tài khoản? Đăng nhập'}</Button>
    <PendingAuthFlow revision={flowRevision + callbackRevision}/>
  </ScrollView>;
}

export function AccountSecurity({ session, onClose, callbackRevision = 0 }) {
  const [accounts, setAccounts] = useState([]), [methods, setMethods] = useState(null), [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [kind, setKind] = useState('email'), [contact, setContact] = useState(''), [initialMethod, setInitialMethod] = useState('email_password');
  const [flowRevision, setFlowRevision] = useState(0); const action = useAction();
  const reload = async () => {
    const [roles, security] = await Promise.all([accountAuth.accounts(), accountAuth.methods()]);
    setAccounts(roles.accounts ?? []); setMethods(security); setFlowRevision(value => value + 1);
  };
  useEffect(() => { void action.run(reload); }, [session?.user?.id, session?.context?.context]);
  const change = () => {
    if (newPassword !== confirmation) { action.setError('Mật khẩu xác nhận không khớp.'); return; }
    void action.run(() => accountAuth.changePassword(password, newPassword));
  };
  const perform = (operation, message) => action.run(async () => { const result = await operation(); await reload(); return result; }, message);
  const grants = Array.isArray(methods?.methods) ? methods.methods : [];
  const siblingRole = session?.user?.role === 'learner' ? 'tutor' : 'learner';
  const businessRole = ['learner','tutor'].includes(session?.user?.role);
  return <View style={s.card}>
    <Text style={s.title}>Bảo mật · {labels[session?.user?.role] ?? 'Tài khoản'}</Text><Button subtle onPress={onClose}>Đóng bảo mật</Button>
    <Feedback action={action}/><Text style={s.title}>Chuyển vai trò</Text>
    <Field label="Mật khẩu vai trò đích / mật khẩu hiện tại khi cần xác nhận" secret value={password} onChangeText={setPassword} editable={!action.busy}/>
    {accounts.filter(account => account.id !== session?.user?.id).map(account => <Button key={account.id} disabled={action.busy || (account.requiresPassword && !password)}
      onPress={() => action.run(() => accountAuth.switchAccount(account.id, password))}>Chuyển sang {labels[account.role] ?? account.role}</Button>)}
    {businessRole && <>
      <Text style={s.title}>Tạo tài khoản {labels[siblingRole]} riêng</Text><Text style={s.text}>Hồ sơ, ví, phương thức đăng nhập và eKYC không được sao chép. Tài khoản mới cần SĐT chính đã xác minh.</Text>
      <Choice values={['email_password','phone_password','google']} value={initialMethod} setValue={setInitialMethod} disabled={action.busy}/>
      <Field label="Mật khẩu mới cho vai trò mới (phương thức mật khẩu)" secret value={newPassword} onChangeText={setNewPassword} editable={!action.busy}/>
      <Button disabled={action.busy || (initialMethod.endsWith('_password') && !newPassword)} onPress={() => perform(() => accountAuth.createAccount(siblingRole, initialMethod, newPassword, password), 'Backend đã xử lý yêu cầu tạo vai trò.')}>Tạo vai trò riêng</Button>
    </>}
    <Text style={s.title}>Phương thức đăng nhập</Text>
    {['email_password','phone_password','google','facebook'].map(method => {
      const grant = grants.find(row => row.method === method), enabled = grant?.enabled === true;
      return <View key={method}><Text style={s.text}>{labels[method]} · {enabled ? 'Đã cho phép' : 'Chưa cho phép'}</Text>
        <Button subtle disabled={action.busy} onPress={() => perform(() => enabled ? accountAuth.unlinkMethod(method) : accountAuth.linkMethod(method, newPassword, password), enabled ? 'Backend đã thu hồi phương thức cho vai trò hiện tại.' : undefined)}>{enabled ? 'Thu hồi' : 'Liên kết riêng cho vai trò này'}</Button></View>;
    })}
    <Text style={s.title}>Đổi mật khẩu vai trò hiện tại</Text>
    <Field label="Mật khẩu mới" secret value={newPassword} onChangeText={setNewPassword} editable={!action.busy}/>
    <Field label="Xác nhận mật khẩu mới" secret value={confirmation} onChangeText={setConfirmation} editable={!action.busy}/>
    <Button disabled={action.busy || !password || !newPassword || !confirmation} onPress={change}>Đổi mật khẩu và thu hồi phiên của vai trò này</Button>
    <Text style={s.title}>Thông tin liên hệ</Text>
    <Text style={s.text}>Email chính: {methods?.primary?.email ?? 'Chưa có'}{'\n'}SĐT chính: {methods?.primary?.phone ?? 'Chưa có'}</Text>
    <Text style={s.text}>Thông tin phụ không được dùng để đăng nhập hoặc khôi phục tài khoản.</Text>
    <Choice values={['email','phone']} value={kind} setValue={setKind} disabled={action.busy}/>
    <Field label="Thông tin liên hệ mới" value={contact} onChangeText={setContact} editable={!action.busy} phone={kind === 'phone'}/>
    <Button subtle disabled={action.busy || !contact.trim()} onPress={() => perform(() => accountAuth.addContact(kind, contact), 'Đã thêm thông tin liên hệ phụ.')}>Thêm liên hệ phụ</Button>
    <Button subtle disabled={action.busy || !contact.trim()} onPress={() => perform(() => accountAuth.startPrimaryChange(kind, contact, password))}>Đề nghị đổi thông tin chính và xác minh</Button>
    {(methods?.secondary ?? []).map(row => <View key={row.id}><Text style={s.text}>{row.value}</Text><Button subtle disabled={action.busy} onPress={() => perform(() => accountAuth.removeContact(row.id), 'Đã xóa liên hệ phụ.')}>Xóa liên hệ phụ</Button></View>)}
    <PendingAuthFlow revision={callbackRevision + flowRevision}/>
    <Button subtle disabled={action.busy} onPress={() => perform(() => accountAuth.consentPrimaryChange(password))}>Đồng ý thay đổi thông tin chính cho vai trò hiện tại</Button>
    <Button subtle disabled={action.busy} onPress={() => action.run(() => accountAuth.logout(true))}>Đăng xuất tất cả phiên của vai trò này</Button>
  </View>;
}
const s = StyleSheet.create({
  page: { padding: 20, paddingBottom: 48 }, brand: { color: '#1F2E26', fontSize: 17, fontWeight: '800', marginTop: 16 },
  headline: { fontSize: 29, fontWeight: '800', color: '#1F2E26', marginTop: 20 },
  title: { fontSize: 17, fontWeight: '700', color: '#1F2E26', marginTop: 16 },
  text: { fontSize: 14, color: '#64746B', lineHeight: 22, marginTop: 10 }, label: { color: '#1F2E26', fontWeight: '600', marginTop: 12 },
  input: { borderWidth: 1, borderColor: '#E3EBE6', backgroundColor: '#FFFFFF', color: '#1F2E26', borderRadius: 10, padding: 14, marginTop: 8, fontSize: 16 },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center', padding: 14, borderRadius: 10, marginTop: 14, backgroundColor: '#2A8E5C' },
  buttonText: { fontSize: 14, fontWeight: '700', textAlign: 'center', color: '#FFFFFF' },
  secondary: { backgroundColor: '#F0F5F2', borderWidth: 1, borderColor: '#E3EBE6' }, secondaryText: { color: '#1F2E26' }, disabled: { opacity: 0.5 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, card: { padding: 16, borderRadius: 12, backgroundColor: '#F0F5F2', marginTop: 16 },
  error: { color: '#A66E14', lineHeight: 21, marginTop: 12 }, notice: { color: '#64746B', lineHeight: 21, marginTop: 12 },
});
