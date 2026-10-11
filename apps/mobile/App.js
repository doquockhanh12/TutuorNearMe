import React, { useRef, useState } from 'react';
import { Alert, Image, Pressable, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { STEPS, STATUS, createFlow, mayStart, maySubmit, setFlowResult, stepMessage } from './src/domain/kyc';
import { provider } from './src/services/provider';

const C = {
  background:'#F8FAF8', card:'#FFFFFF', ink:'#23332A', subtle:'#68786F', line:'#E2EBE5',
  green:'#3D9565', greenBg:'#E8F7EE', greenBorder:'#ACDFC2',
  amber:'#A97116', amberBg:'#FFFAEA', amberBorder:'#EFC76B',
  neutral:'#F1F5F2',
};
const phaseInfo = {
  [STATUS.PASS]: { label:'Hoàn thành', text:C.green, bg:C.greenBg, border:C.greenBorder, icon:'✓' },
  [STATUS.ERROR]: { label:'Cần xử lý', text:C.amber, bg:C.amberBg, border:C.amberBorder, icon:'!' },
  [STATUS.RUNNING]: { label:'Đang xử lý', text:C.subtle, bg:C.neutral, border:C.line, icon:'…' },
  [STATUS.WAITING]: { label:'Chưa thực hiện', text:C.subtle, bg:C.neutral, border:C.line, icon:'○' },
};
function Pill({ record }) {
  const t = phaseInfo[record.status];
  return <View style={[styles.pill,{backgroundColor:t.bg,borderColor:t.border}]}><Text style={[styles.pillText,{color:t.text}]}>{t.icon} {t.label}</Text></View>;
}
function StepCard({ item, record, index, current, onOpen, unlocked }) {
  const t = phaseInfo[record.status];
  const isActive = item.id === current;
  return <Pressable accessibilityRole="button" accessibilityLabel={`${item.name}. ${t.label}`} disabled={!unlocked && !isActive} onPress={()=>onOpen(item.id)} style={[styles.step,{borderColor:record.status===STATUS.ERROR?C.amberBorder:record.status===STATUS.PASS?C.greenBorder:isActive?C.green:C.line,backgroundColor:record.status===STATUS.ERROR?C.amberBg:record.status===STATUS.PASS?C.greenBg:C.card,opacity:unlocked||isActive?1:.67}]}>
    <View style={styles.stepTop}><Text style={styles.stepNum}>BƯỚC {index+1}</Text><Pill record={record}/></View>
    <Text style={styles.stepTitle}>{item.name}</Text><Text style={styles.stepDescription}>{item.summary}</Text>
    {!!record.message && <Text style={[styles.errorText,{color:t.text}]}>{record.message}</Text>}
    {(record.status===STATUS.ERROR||record.status===STATUS.PASS||isActive) && <Text style={styles.stepAction}>{record.status===STATUS.ERROR?'Nhấn để sửa và thử lại →':record.status===STATUS.PASS?'Xem lại bước này →':isActive?'Đang thực hiện bước này':'Tiếp tục →'}</Text>}
  </Pressable>;
}
export default function App() {
  const camera = useRef(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [flow, setFlow] = useState(createFlow);
  const [current, setCurrent] = useState('front');
  const [preview, setPreview] = useState(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const idx = STEPS.findIndex(s=>s.id===current);
  const item = STEPS[idx];
  const record = flow[current];
  const progress = STEPS.filter(s=>flow[s.id].status===STATUS.PASS).length;
  const isPhoto = current === 'front'||current === 'back';
  function navigate(id) { if (mayStart(flow,id)||flow[id].status!==STATUS.WAITING) {setCurrent(id);setPreview(null);setCameraOpen(false);} }
  function mark(status, message, evidence) {setFlow(old=>setFlowResult(old,current,status,message,evidence));}
  function showFailure(code) {mark(STATUS.ERROR, stepMessage(current,code));}
  async function openCamera() {
    const granted = permission?.granted ? true : (await requestPermission()).granted;
    if (!granted) {showFailure('CAMERA_DENIED');return;}
    setCameraOpen(true);setPreview(null);
  }
  async function capture() {
    if (busy||!camera.current) return;
    setBusy(true);
    try {
      const shot=await camera.current.takePictureAsync({quality:0.95,skipProcessing:false});
      if (!shot?.uri || shot.width<1100 || shot.height<700) throw new Error('LOW_RES');
      setPreview(shot.uri);setCameraOpen(false);
      mark(STATUS.WAITING,'Ảnh đã chụp; chưa xác minh chất lượng. Nhấn “Kiểm tra ảnh” để phân tích.');
    } catch(e) {showFailure(e?.message==='LOW_RES'?'PHOTO_BLUR':'PROVIDER_UNAVAILABLE');}
    finally {setBusy(false);}
  }
  async function execute() {
    if (busy || !mayStart(flow,current)) return;
    setBusy(true);mark(STATUS.RUNNING,'');
    try {
      let result;
      if (isPhoto) {
        if (!preview && !record.evidence?.uri) {showFailure('PHOTO_CROPPED'); return;}
        result=await provider.inspectDocumentPhoto({side:current,uri:preview||record.evidence.uri});
      } else if (current==='nfc') result=await provider.readAndAuthenticateNfc();
      else if (current==='face') result=await provider.checkLivenessAndMatch();
      else {
        if (!maySubmit(flow)) {showFailure('PROVIDER_UNAVAILABLE');return;}
        result=await provider.submitToBackend();
      }
      // Only a verified, provider-attested result may advance. Never trust a boolean from camera UI.
      if (!result?.trustedEvidenceId) throw new Error('UNTRUSTED_RESULT');
      mark(STATUS.PASS,'Đã xác nhận bằng chứng từ nhà cung cấp.',{id:result.trustedEvidenceId,...(isPhoto?{uri:preview||record.evidence?.uri}:{})});
      if (idx+1<STEPS.length) setCurrent(STEPS[idx+1].id);
    } catch(e) {showFailure(e?.code||'PROVIDER_UNAVAILABLE');}
    finally {setBusy(false);}
  }
  function restart() {Alert.alert('Bắt đầu lại?', 'Các kết quả của phiên trên điện thoại sẽ được xóa khỏi giao diện.',[{text:'Hủy',style:'cancel'},{text:'Bắt đầu lại',style:'destructive',onPress:()=>{setFlow(createFlow());setCurrent('front');setPreview(null);setCameraOpen(false);}}]);}
  return <SafeAreaView style={styles.safe}><StatusBar barStyle="dark-content"/><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
    <Text style={styles.brand}>TutorNearMe <Text style={{color:C.green}}>Verify</Text></Text>
    <Text style={styles.headline}>Xác minh danh tính</Text>
    <Text style={styles.lead}>Một quy trình cho CCCD, NFC và khuôn mặt. Bước nào có vấn đề, bạn có thể quay lại xử lý.</Text>
    <View style={styles.warning}><Text style={styles.warningTitle}>CHƯA ĐƯỢC KÍCH HOẠT PRODUCTION</Text><Text style={styles.warningText}>Ứng dụng đã có giao diện và camera thật. Cần license Regula cho OCR/NFC/Face, backend kiểm chứng bằng chứng và kiểm thử thiết bị trước khi cấp quyền KYC.</Text></View>
    <View style={styles.progressHeader}><Text style={styles.progressTitle}>Tiến độ xác minh</Text><Text style={styles.progressCount}>{progress}/{STEPS.length} bước</Text></View>
    <View style={styles.progressBar}><View style={[styles.progressFill,{width:`${progress/STEPS.length*100}%`}]}/></View>
    {STEPS.map((s,i)=><StepCard key={s.id} item={s} index={i} record={flow[s.id]} current={current} unlocked={mayStart(flow,s.id)||flow[s.id].status!==STATUS.WAITING} onOpen={navigate}/>)}
    <View style={styles.detail}><Text style={styles.detailTop}>THỰC HIỆN • BƯỚC {idx+1}</Text><Text style={styles.detailName}>{item.name}</Text>
      {isPhoto ? (cameraOpen ? <View><CameraView ref={camera} style={styles.camera} facing="back" mode="picture"/><Text style={styles.hint}>Giữ đủ bốn góc thẻ trong khung, tránh rung và phản sáng.</Text><Action label={busy?'Đang chụp…':'Chụp CCCD'} onPress={capture} disabled={busy}/><Action label="Hủy chụp" subtle onPress={()=>setCameraOpen(false)}/></View> : <View>{(preview||record.evidence?.uri)?<Image source={{uri:preview||record.evidence.uri}} style={styles.photo} resizeMode="contain"/>:<View style={styles.empty}><Text style={styles.emptyText}>Ảnh CCCD chưa được chụp</Text></View>}
        <Action label={(preview||record.evidence?.uri)?'Chụp lại':'Mở camera chụp CCCD'} subtle onPress={openCamera}/>
        <Action label={busy?'Đang kiểm tra…':'Kiểm tra ảnh với Regula'} onPress={execute} disabled={busy||!(preview||record.evidence?.uri)||!mayStart(flow,current)}/>
        <Text style={styles.hint}>Báo ảnh mờ, chói, thiếu góc sẽ dựa trên kết quả OCR/quality check của SDK. Chụp được ảnh không đồng nghĩa ảnh hợp lệ.</Text>
      </View>) : <View><View style={styles.empty}><Text style={styles.emptySymbol}>{current==='nfc'?'◉':current==='face'?'◌':'✓'}</Text><Text style={styles.emptyText}>{current==='nfc'?'Đặt CCCD lên vị trí anten NFC khi SDK yêu cầu.':current==='face'?'Nhìn trực diện vào camera và làm theo hướng dẫn liveness.':'Gửi bằng chứng đã kiểm chứng về NestJS.'}</Text></View>
        <Action label={busy?'Đang xử lý…':current==='nfc'?'Bắt đầu đọc NFC':current==='face'?'Bắt đầu liveness + đối chiếu':'Gửi yêu cầu xác minh'} onPress={execute} disabled={busy||!mayStart(flow,current)||current==='finish'&&!maySubmit(flow)}/></View>}
      {record.status===STATUS.ERROR&&<View style={styles.inlineWarning}><Text style={styles.inlineWarningText}>{record.message}</Text><Action label="Thử lại bước này" onPress={()=>{ if(isPhoto)openCamera();else execute(); }} disabled={busy}/></View>}
    </View>
    <View style={styles.bottom}><Pressable accessibilityRole="button" onPress={()=>{if(idx>0)navigate(STEPS[idx-1].id);}} disabled={idx===0}><Text style={[styles.bottomLink,idx===0&&styles.disabled]}>← Quay lại</Text></Pressable><Pressable accessibilityRole="button" onPress={restart}><Text style={styles.bottomLink}>Bắt đầu lại</Text></Pressable></View>
    <Text style={styles.footer}>Không lưu ảnh CCCD vào AsyncStorage. Không cấp “verified” trên client. Bằng chứng cuối cùng phải được backend và provider xác thực.</Text>
  </ScrollView></SafeAreaView>;
}
function Action({label,onPress,disabled,subtle}) { return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.action,subtle?styles.actionSecondary:styles.actionPrimary,disabled&&styles.actionDisabled]}><Text style={[styles.actionText,subtle?styles.actionTextSecondary:styles.actionTextPrimary]}>{label}</Text></Pressable>; }
const styles=StyleSheet.create({safe:{flex:1,backgroundColor:C.background},page:{padding:20,paddingBottom:50},brand:{fontSize:15,fontWeight:'800',color:C.ink,marginTop:8,marginBottom:22},headline:{fontSize:28,fontWeight:'800',color:C.ink},lead:{fontSize:14,color:C.subtle,lineHeight:22,marginTop:8,marginBottom:15},warning:{borderWidth:1,borderColor:C.amberBorder,backgroundColor:C.amberBg,padding:14,borderRadius:15,marginBottom:24},warningTitle:{color:C.amber,fontWeight:'800',fontSize:11,letterSpacing:.6},warningText:{color:'#775923',fontSize:12,lineHeight:19,marginTop:6},progressHeader:{flexDirection:'row',justifyContent:'space-between',marginBottom:9},progressTitle:{color:C.ink,fontWeight:'700'},progressCount:{color:C.green,fontWeight:'800'},progressBar:{height:7,borderRadius:7,backgroundColor:'#E6EEE8',overflow:'hidden',marginBottom:17},progressFill:{height:'100%',backgroundColor:C.green},step:{borderWidth:1,borderRadius:16,padding:14,marginBottom:9},stepTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},stepNum:{fontSize:10,fontWeight:'800',color:C.subtle,letterSpacing:1},pill:{borderRadius:20,paddingHorizontal:10,paddingVertical:6,borderWidth:1},pillText:{fontSize:11,fontWeight:'800'},stepTitle:{fontSize:16,fontWeight:'800',color:C.ink,marginTop:9},stepDescription:{fontSize:12,color:C.subtle,lineHeight:19,marginTop:5},errorText:{fontSize:12,lineHeight:19,marginTop:8,fontWeight:'600'},stepAction:{color:C.green,fontWeight:'700',fontSize:12,marginTop:10},detail:{marginTop:14,borderRadius:18,padding:17,backgroundColor:C.card,borderColor:C.line,borderWidth:1},detailTop:{color:C.green,fontSize:11,fontWeight:'800',letterSpacing:.6},detailName:{fontSize:19,fontWeight:'800',color:C.ink,marginTop:8,marginBottom:15},camera:{height:320,borderRadius:14,overflow:'hidden'},hint:{fontSize:12,color:C.subtle,lineHeight:20,marginTop:12},photo:{height:230,width:'100%',borderRadius:12,backgroundColor:C.neutral},empty:{minHeight:150,alignItems:'center',justifyContent:'center',backgroundColor:C.neutral,borderRadius:14,padding:18},emptySymbol:{fontSize:34,color:C.green,marginBottom:10},emptyText:{fontSize:13,color:C.subtle,textAlign:'center',lineHeight:20},action:{borderRadius:12,paddingVertical:14,paddingHorizontal:10,marginTop:12,alignItems:'center',borderWidth:1},actionPrimary:{backgroundColor:C.green,borderColor:C.green},actionSecondary:{backgroundColor:C.greenBg,borderColor:C.greenBorder},actionDisabled:{opacity:.4},actionText:{fontSize:14,fontWeight:'800'},actionTextPrimary:{color:'#FFFFFF'},actionTextSecondary:{color:'#276B47'},inlineWarning:{marginTop:12,padding:12,backgroundColor:C.amberBg,borderColor:C.amberBorder,borderWidth:1,borderRadius:12},inlineWarningText:{color:C.amber,fontSize:12,lineHeight:18},bottom:{flexDirection:'row',justifyContent:'space-between',marginTop:20},bottomLink:{color:C.green,fontWeight:'700'},disabled:{opacity:.3},footer:{color:C.subtle,fontSize:11,lineHeight:18,marginTop:26}});
