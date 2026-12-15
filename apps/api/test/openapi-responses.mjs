import { readFileSync } from 'node:fs';

// Only explicitly selected public/owner fields are described; never export whole ORM models.
const source=readFileSync(new URL('../prisma/schema.prisma',import.meta.url),'utf8');
const models=new Map([...source.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map(match=>[match[1],match[2]]));
const string={type:'string'},integer={type:'integer'},boolean={type:'boolean'},uuid={type:'string',format:'uuid'},date={type:'string',format:'date-time'};
const decimal={type:'string',pattern:'^-?[0-9]+$',description:'Exact decimal string; never a floating-point amount'};
const array=items=>({type:'array',items});
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const nullable=schema=>({...schema,nullable:true});
const rating={type:'number',minimum:1,maximum:10};
const tutorRankCode={type:'string',enum:['standard','elite','inspiring','tutor_of_the_year']};
const rankBadgeState={type:'string',enum:['passed','failed','no_data','pending']};
const tutorRankProjection=object({tutorUserId:uuid,persisted:boolean,rankCode:tutorRankCode,qualifyingWeeks:integer,
  projectedRankCode:nullable(tutorRankCode),projectedQualifyingWeeks:nullable(integer),totalQualifiedWeeks:integer,
  teachingWeeks:integer,projectedTotalQualifiedWeeks:nullable(integer),projectedTeachingWeeks:nullable(integer),
  reconciliationRequired:boolean,policyTimezone:nullable(string),unresolvedPolicies:array(string),
  periods:array(object({index:integer,startsAt:date,endsAt:date,requestIds:array(uuid),evaluationIds:array(nullable(uuid)),
    status:{type:'string',enum:['qualified','failed','pending']},reason:nullable(string),official:boolean})),
  history:array(object({id:uuid,eventKey:string,eventType:{type:'string',enum:['promoted','demoted','requalified','qualified_period','streak_reset','failed_period']},
    rankCode:tutorRankCode,qualifyingWeeks:integer,sourceEvaluationId:nullable(uuid),occurredAt:date,periodSnapshot:{type:'object'}}))});
const rewardStatus={type:'string',enum:['waiting_for_review','awaiting_settlement','held','reconciliation_required','payout_unknown','completed','revoked']};
const rewardDistribution=object({standardProbabilityBps:integer,highProbabilityBps:integer,minimumRateBps:integer,splitRateBps:integer,
  maximumRateBps:integer,stepBps:integer});
const rewardCycleFields={cycleId:uuid,policyVersion:string,legalPolicyVersion:string,qualifiedAt:date,nextReviewAt:date,status:rewardStatus,
  statusReason:nullable(string),closedAt:nullable(date),sandbox:boolean};
const rewardCycle=object({...rewardCycleFields,result:object({feeHundredths:decimal,currency:{type:'string',enum:['VND']},
  rateBps:nullable(integer),drawGroup:{type:'string',enum:['standard','high','zero_fee']},rewardHundredths:decimal,
  donationHundredths:decimal,retainedHundredths:decimal,recordedAt:date}),
  reconciliation:object({resolution:{type:'string',enum:['sandbox_internal_credit','zero_obligation','revoked']},resolvedAt:date,
    ledgerTransactionId:nullable(uuid),grossHundredths:nullable(decimal),withholdingHundredths:nullable(decimal),netHundredths:nullable(decimal)}),
  evidence:object({eventIds:array(uuid),periodIds:array(string),courseIds:array(uuid),ledgerRefs:array(object({requestId:uuid,
    ledgerTransactionId:uuid,platformFeeHundredths:decimal,platformFeeEntryIds:array(uuid),sandbox:boolean})),priorCycleIds:array(uuid),
    drawOriginCycleId:nullable(uuid),algorithm:nullable(string),procedureReference:nullable(string),
    maximumObligationHundredths:nullable(decimal),rankEventKey:string,decisionId:nullable(uuid),reservedAt:nullable(date)})
},Object.keys(rewardCycleFields));
const rewardDecisionState={type:'string',enum:['hold','cleared','ineligible']};
const skillLevels=array(object({skill_level_id:uuid,skill_levels:object({name:string})}));
const weeklySchedule=object({timezone:string,weeklySlots:array(object({id:uuid,weekday:{type:'integer',minimum:1,maximum:7},startsAt:{type:'string',pattern:'^([01][0-9]|2[0-3]):[0-5][0-9]$'},sessionMinutes:integer}))});
const schedulingReceipt=object({requestId:uuid,batchId:uuid,openedAt:date,closesAt:date,
  status:{type:'string',enum:['queued','processing','completed','failed']},winnerIds:nullable(array(uuid)),errorCode:nullable(string)},
  ['requestId','batchId','openedAt','closesAt','status']);
const row=(name,columns,nested={})=>object({...Object.fromEntries(columns.split(',').filter(Boolean).map(column=>{
  const field=models.get(name)?.match(new RegExp(`^\\s+${column}\\s+(\\w+)(\\?|\\[\\])?([^\\n]*)$`,'m'));
  if(!field)throw new Error(`Unknown response field ${name}.${column}`);
  const kind=field[1];const schema=kind==='BigInt'?decimal:kind==='Int'?integer:kind==='Boolean'?boolean:kind==='DateTime'?date
    :kind==='String'?field[3].includes('@db.Uuid')?uuid:string:undefined;
  if(!schema)throw new Error(`Response field must be explicitly selected: ${name}.${column}`);
  return[column,field[2]==='?'?nullable(schema):field[2]==='[]'?array(schema):schema];
})),...nested});
const page=item=>object({data:array(item),meta:object({page:integer,limit:integer,hasMore:boolean})});
const name=object({name:string}),display=object({display_name:string});
const address=row('user_addresses','id,label,address_line');
const subjects=array(object({subject_id:uuid,subjects:name})),formats=array(object({format:string}));
const levels=array(object({education_level_id:uuid,education_levels:name}));
const user=object({id:uuid,role:{type:'string',enum:['learner','tutor','admin']}});
const warning=object({slotId:uuid,startsAt:date,endsAt:date,code:string,message:string,
  lessonStartsAt:date,lessonEndsAt:date},['slotId','startsAt','endsAt','code','message']);
const priced=object({id:uuid,status:string,feePerSessionMinor:decimal,currency:string,availabilityWarnings:array(warning)},
  ['id','status','feePerSessionMinor','currency']);
const price=object({fee_per_session_minor:decimal,currency:string});
const offeringSummary=row('tutor_offerings','id,title,description,discipline_id,session_minutes',{
  disciplines:name,tutor_offering_formats:formats,tutor_offering_education_levels:levels,class_listing_prices:nullable(price)});
const ownedOffering=row('tutor_offerings','id,title,description,discipline_id,session_minutes,status,created_at,updated_at',{
  disciplines:name,tutor_offering_formats:formats,tutor_offering_education_levels:levels,feePerSessionMinor:nullable(decimal),currency:nullable(string)});
const invitation=row('commercial_offers','id,status,class_post_id,offering_id,format,sessions_count,fee_per_session_minor,currency',{
  offer_session_slots:array(row('offer_session_slots','starts_at,ends_at'))});
const transcript=row('messages','id,conversation_id,sender_id,type,body,created_at',{invitation:nullable(invitation)});
const tutorList=row('tutor_profiles','id,public_slug,experience_months',{users_tutor_profiles_user_idTousers:display,
  tutor_subjects:subjects,tutor_formats:formats,tutor_levels:levels,tutor_offerings:array(offeringSummary)});
const tutorDetail=object({...tutorList.properties,...row('tutor_profiles','university,major,bio,teaching_approach,session_minutes').properties});
const tutorDiscoveryRow=object({...tutorList.properties,offeringId:uuid,tutor_offerings:{...array(offeringSummary),minItems:1,maxItems:1}});
const offeringDetail=object({id:uuid,tutorId:uuid,title:string,description:nullable(string),
  discipline:object({id:uuid,name:string}),educationLevels:array(object({id:uuid,name:string})),
  topics:array(object({id:uuid,name:string})),skillLevels:array(object({id:uuid,name:string})),
  formats:array({type:'string',enum:['online','in_person']}),sessionMinutes:nullable(integer),
  feePerSessionMinor:decimal,currency:string,minAge:nullable(integer),maxAge:nullable(integer),schedule:nullable(weeklySchedule),
  tutor:object({id:uuid,publicSlug:string,displayName:string,bio:nullable(string),university:nullable(string),major:nullable(string),
    teachingApproach:nullable(string),experienceMonths:nullable(integer),rating:object({average:nullable(rating),count:integer})})});
tutorDetail.properties.users_tutor_profiles_user_idTousers=object({id:uuid,display_name:display.properties.display_name});
const ownTutor=row('tutor_profiles','id,user_id,public_slug,university,major,bio,teaching_approach,experience_months,currency,session_minutes,availability_revision,moderation_status,submitted_at,approved_at,rejected_at,rejection_reason,created_at,updated_at,base_address_id,max_travel_distance_meters',{
  user_addresses:nullable(address),users_tutor_profiles_user_idTousers:display,tutor_formats:formats,tutor_subjects:subjects,tutor_levels:levels});
ownTutor.properties.tutorLegalName={...nullable(string),description:'Verified legal name visible only in the owning Tutor profile.'};
const learner=row('public_users','id,display_name,email,phone_e164,role,status,timezone,default_address_id',{
  learner_profiles:nullable(object({account_type:string})),user_addresses:array(address)});
const ownUser=object({...learner.properties,...row('public_users','username,full_name,email_verified_at,phone_verified_at,created_at,updated_at').properties});
const classListing=row('class_posts','id,title,learning_goal,discipline_id,format,session_minutes,status,moderation_status,created_at,expires_at',{
  disciplines:name,
  class_post_education_levels:levels,
  class_post_skill_levels:skillLevels,
  class_post_schedule_slots:array(row('class_post_schedule_slots','starts_at,ends_at')),feePerSessionMinor:decimal,currency:string});
classListing.properties.availabilityWarnings=array(warning);
classListing.properties.request_id=nullable(uuid);
classListing.properties.schedule=nullable(weeklySchedule);
const application=row('class_applications','id,class_post_id,tutor_id,offering_id,cover_note,status,submitted_at,selected_at,withdrawn_at,proposed_fee_minor,currency',{
  classPost:nullable(classListing),
  tutor_profiles:row('tutor_profiles','public_slug,university,major,experience_months',{users_tutor_profiles_user_idTousers:display})});
const request=row('tutoring_requests','id,learner_id,tutor_id,discipline_id,offering_id,goal,source_type,fee_per_session_minor,currency,status,created_at,updated_at,accepted_at,rejected_at,cancelled_at',{
  disciplines:name,users:display,tutor_profiles:object({users_tutor_profiles_user_idTousers:display}),
  request_schedule_slots:array(row('request_schedule_slots','id,starts_at,ends_at,status')),request_subjects:subjects,request_levels:levels,request_formats:formats});
const requestFunding=object({requestId:uuid,fundingStatus:{type:'string',enum:['unfunded','reserved','bound','refunded','expired','cancelled','rejected','schedule_conflict']},
  amountMinor:decimal,currency:{type:'string',enum:['VND']},sessionCount:integer,expiresAt:nullable(date),
  consentStatus:nullable({type:'string',enum:['awaiting_tutor','approved']}),consentDeadline:nullable(date),
  fundingRequestedAt:nullable(date),fundingDeadline:nullable(date)},
['requestId','fundingStatus','amountMinor','currency','sessionCount','expiresAt']);
request.properties.funding=requestFunding;
request.required.push('funding');
request.properties.completed=boolean;
request.properties.offering_title=nullable(string);
const lesson=row('lessons','id,request_id,tutor_id,learner_id,discipline_id,subject_id,education_level_id,education_level_ids_snapshot,learning_title_snapshot,starts_at,ends_at,format,address_snapshot,meeting_url,fee_per_session_minor,currency,status,completed_at,created_at,updated_at',{
  users:display,tutor_profiles:object({users_tutor_profiles_user_idTousers:display}),disciplines:name,subjects:nullable(name),education_levels:nullable(name)});
const attendanceRevision={...string,minLength:64,maxLength:64,pattern:'^[0-9a-f]{64}$'};
lesson.properties.teachingOutcome=nullable(object({outcome:{type:'string',enum:['completed','not_completed']},recordedAt:date}));
lesson.properties.attendanceGroup=nullable(object({groupLessonIds:array(uuid),groupRevision:attendanceRevision,startsAt:date,endsAt:date}));
const slot=row('tutor_availability_slots','id,starts_at,ends_at,status,session_minutes_snapshot,invalidated_at,invalidated_reason');
const availableSlot=row('tutor_availability_slots','id,starts_at,ends_at,session_minutes_snapshot');
const review=row('lesson_reviews','id,rating,comment,created_at');
const chipChecks=object(Object.fromEntries(['pa','aa','ca'].map(key=>[key,{type:'string',enum:['passed','failed','not_supported','unverified']}])));
const identitySession=object({verificationId:uuid,provider:string,status:string,currentStep:string,expiresAt:date,resumed:boolean,
  documentCompleted:boolean,nfcCompleted:boolean,chipChecks:nullable(chipChecks),faceCompleted:boolean,docTransactionId:nullable(uuid),faceTransactionId:nullable(uuid)});
const ekycChecks=object(Object.fromEntries(['documentAuthenticity','nfc','documentDataConsistency','liveness','binding','ownership','noReplay'].map(key=>[key,boolean])));
const subjectIncome=object({subject:nullable(string),total:decimal,lessonCount:integer});
const incomeMonth=object({key:string,month:integer,year:integer,total:decimal,lessonCount:integer,bySubject:array(subjectIncome),topSubject:nullable(subjectIncome)});
const incomeSummary=object({currentMonth:incomeMonth,months:array(incomeMonth)});
incomeSummary.properties.stats=object({activeLessons:integer,completedLessons:integer,eligibleLessons:integer,pendingCount:integer,completionRate:nullable(integer)});
const credentialMime={...string,enum:['application/pdf','image/png','image/jpeg']};
const deliveryVideoMime={...string,enum:['video/mp4','video/webm']};
const mediaValidation={...string,enum:['pending','passed']};
const mediaModeration={...string,enum:['awaiting_checks','pending_review','approved','rejected','removed']};
const credentialAuthenticity={...string,enum:['unverified','authenticated']};
const mediaDecision={...string,enum:['approved','rejected']};
const videoFields={id:uuid,mimeType:{...string,enum:[...deliveryVideoMime.enum,'video/quicktime']},
  sizeBytes:{...integer,minimum:1,maximum:50000000},durationSeconds:nullable({type:'number',minimum:0,exclusiveMinimum:true,maximum:300}),
  status:{...string,enum:['pending_upload','processing','pending_review','approved','rejected','deletion_requested','deleted']},createdAt:date,
  replacesVideoId:nullable(uuid),technicalValidationStatus:mediaValidation,contentModerationStatus:mediaModeration,published:boolean};
const tutorVideo=object({...videoFields,fileName:string,title:nullable(string),canPublish:boolean,canRemove:boolean});
const reviewTaskFields={taskId:uuid,leaseToken:uuid,expiresAt:date,contentModerationStatus:{...string,enum:['pending_review']},evidenceViewed:boolean};
const mediaChecks={sha256:{...string,pattern:'^[a-f0-9]{64}$'},formatValid:boolean,sizeValid:boolean};
const schemas={
  TutorCredential:object({id:uuid,documentType:{type:'string',enum:['certificate'],description:'Chứng chỉ tutor; legacy upload categories are normalized'},fileName:string,
    issuer:nullable(string),status:{type:'string',enum:['pending_upload','pending_review','verified','rejected','removed','deletion_requested','purging']},
    reviewStatus:nullable({type:'string',enum:['pending','verified','rejected']}),sizeBytes:nullable(integer),mimeType:nullable(string),createdAt:date,canRemove:boolean,
    technicalValidationStatus:mediaValidation,contentModerationStatus:mediaModeration,authenticityStatus:credentialAuthenticity,published:boolean,canPublish:boolean,
    retryAfter:{type:'integer',minimum:0},retryRequired:boolean},['id','documentType','fileName','issuer','status','reviewStatus','sizeBytes','mimeType','createdAt','canRemove']),
  TutorCredentialIntent:object({id:uuid,status:{type:'string',enum:['pending_upload']},upload:object({url:string,token:string,expiresAt:date})}),
  TutorCredentialAccess:object({id:uuid,url:string,expiresIn:{type:'integer',enum:[60]}}),
  TutorCredentialDeletion:object({id:uuid,status:{type:'string',enum:['deletion_requested','purging','deleted']},canRemove:{type:'boolean',enum:[false]},retryAfter:{type:'integer',minimum:0},retryRequired:boolean},['id','status','canRemove']),
  TutorCredentials:object({data:array({$ref:'#/components/schemas/TutorCredential'}),meta:object({page:integer,limit:integer,hasMore:boolean})}),
  PublishedTutorCredentials:page(object({id:uuid,documentType:{...string,enum:['certificate']},mimeType:credentialMime,sizeBytes:integer,
    issuer:nullable(string),contentModerationStatus:{...string,enum:['approved']},authenticityStatus:credentialAuthenticity})),
  CredentialReviewTask:object({...reviewTaskFields,kind:{...string,enum:['credential']},checks:object(mediaChecks,[]),
    document:object({id:uuid,mimeType:nullable(credentialMime),sizeBytes:nullable(integer),documentType:{...string,enum:['certificate']}})}),
  CredentialReviewDecision:object({taskId:uuid,status:mediaDecision,cleanupPending:boolean},['taskId','status']),
  TutorVideo:tutorVideo,
  TutorVideos:page({$ref:'#/components/schemas/TutorVideo'}),
  TutorVideoIntent:object({id:uuid,status:{...string,enum:['pending_upload']},upload:object({url:string,token:string,expiresAt:date})}),
  TutorVideoRemoval:object({...tutorVideo.properties,status:{...string,enum:['deletion_requested','deleted']},cleanupPending:boolean},tutorVideo.required),
  PublishedTutorVideos:page(object({...videoFields,title:nullable(string),mimeType:deliveryVideoMime,status:{...string,enum:['approved']},
    technicalValidationStatus:{...string,enum:['passed']},contentModerationStatus:{...string,enum:['approved']},published:{type:'boolean',enum:[true]}})),
  TutorVideoReviewTask:object({...reviewTaskFields,kind:{...string,enum:['video']},checks:object({...mediaChecks,durationValid:boolean},[]),
    video:object({...videoFields,mimeType:deliveryVideoMime,canPublish:boolean,canRemove:boolean})}),
  TutorVideoReviewDecision:object({taskId:uuid,assetId:uuid,videoId:uuid,status:mediaDecision,cleanupPending:boolean},['taskId','assetId','videoId','status']),
  Avatar:object({id:uuid,status:{type:'string',enum:['active']},mimeType:{type:'string',enum:['image/png','image/jpeg']},sizeBytes:{type:'integer',minimum:1,maximum:10485760},createdAt:date}),
  AvatarAccess:object({userId:uuid,avatar:nullable(object({id:uuid,status:{type:'string',enum:['active']},mimeType:{type:'string',enum:['image/png','image/jpeg']},sizeBytes:integer,createdAt:date,url:string,expiresIn:{type:'integer',enum:[60]}}))}),
  AvatarIntent:object({id:uuid,status:{type:'string',enum:['pending_upload']},upload:object({url:string,token:string,expiresAt:date})}),
  AvatarDeletion:object({id:nullable(uuid),status:{type:'string',enum:['deletion_requested','purging','deleted']},retryAfter:{type:'integer',minimum:0},retryRequired:boolean},['id','status']),
  CsrfToken:object({csrfToken:string}),AuthUser:object({user}),AuthSession:object({user,csrfToken:string}),
  Registration:object({user,identityVerificationRequired:boolean}),ForgotAccepted:object({message:string}),
  LogoutAll:object({localRevocation:string,operationId:uuid,generation:decimal,upstreamRevocation:object({status:string,reason:string})}),
  UserProfile:ownUser,LearnerProfile:learner,TutorProfile:ownTutor,
  TutorProfileUpdate:object({displayName:string,...row('tutor_profiles','university,major,bio,teaching_approach,experience_months,session_minutes,max_travel_distance_meters').properties,
    formats:array(string),educationLevelIds:array(uuid),dateOfBirth:nullable({type:'string',format:'date'}),address:nullable(object({id:uuid,addressLine:string})),
    identityCorrection:nullable(object({id:uuid,status:string}))},['dateOfBirth','address','identityCorrection']),
  SubjectCreated:object({subjectId:uuid,subjectName:string,createdAt:date}),Subject:object({subjectId:uuid,subjectName:string}),
  TutorAvailability:object({availability_revision:decimal,slots:array(slot)}),DiscoveryAvailability:object({slots:array(availableSlot)}),
  TutorDiscovery:page(tutorDiscoveryRow),TutorDetail:tutorDetail,OfferingDetail:offeringDetail,Classes:page(classListing),Class:classListing,
  CreatedClass:object({...priced.properties,moderation_status:string},['id','status','feePerSessionMinor','currency','moderation_status']),PricedMutation:priced,
  SchedulingReceipt:schedulingReceipt,OfferAcceptance:{oneOf:[schedulingReceipt,priced]},
  StateMutation:object({id:uuid,status:string}),EditedClass:row('class_posts','id,title,learning_goal,status,moderation_status'),
  Applications:page(application),Offerings:page(ownedOffering),Offering:object({...ownedOffering.properties,
    tutor_offering_skill_levels:skillLevels,schedule:nullable(weeklySchedule)}),
  RequestTuitionFunding:object({...requestFunding.properties,scheduling:schedulingReceipt},[...requestFunding.required,'scheduling']),
  ConversationStarted:row('conversations','id,kind,class_post_id'),InvitationCreated:object({messageId:uuid,offerId:uuid,status:string,feePerSessionMinor:decimal,currency:string}),
  PrivateNotes:object({lessonId:uuid,privateNote:string,revision:decimal,updatedAt:nullable(date)}),
  PrivateNoteUpdated:object({lessonId:uuid,revision:decimal,updatedAt:date}),
  LessonCompleted:object({id:uuid,status:string,completedAt:date,feePerSessionMinor:decimal,currency:string}),
  Requests:page(request),Request:request,Lessons:page(lesson),Lesson:lesson,
  Wallet:object({data:array(object({financial_account_id:uuid,account_type:string,currency:string,status:string,balance_minor:decimal}))}),
  WalletTransactions:page(object({id:uuid,transaction_id:uuid,amount_minor:decimal,currency:string,transaction_type:string,status:string,created_at:date,posted_at:nullable(date)})),
  Notifications:page(row('notifications','id,type,title,body,action_url,read_at,created_at')),ReadNotification:row('notifications','id,read_at'),
  SavedTutors:page(row('saved_tutors','tutor_id,created_at',{tutor_profiles:row('tutor_profiles','id,public_slug,university,major,experience_months',{
    users_tutor_profiles_user_idTousers:display,tutor_subjects:subjects,tutor_formats:formats})})),
  SavedOfferings:page(object({offeringId:uuid,savedAt:date,tutorId:uuid,title:string,description:nullable(string),
    discipline:object({id:uuid,name:string}),displayName:string,feePerSessionMinor:decimal,currency:string,sessionMinutes:nullable(integer)})),
  IdentityStart:identitySession,
  IdentityStatus:object({status:string,verifiedAt:nullable(date),verificationStatus:string,session:nullable(identitySession)}),
  IdentityChallenge:object({verificationId:uuid,challengeNonce:uuid,expiresAt:date}),
  IdentityCapture:object({verificationId:uuid,challengeNonce:uuid,expiresAt:date,serviceUrl:{type:'string',format:'uri'},httpHeaders:object({'X-Kyc-Verification-Id':uuid})}),
  IdentityDocumentCapture:object({verificationId:uuid,challengeNonce:uuid,expiresAt:date,serviceUrl:{type:'string',format:'uri'},
    grantExpiresAt:date,httpHeaders:object({'X-Kyc-Verification-Id':uuid,Authorization:{type:'string',pattern:'^Bearer [A-Za-z0-9._~-]+$',description:'Short-lived scoped upload grant. Sensitive; never log or persist.'}})}),
  IdentityCaptureComplete:object({verificationId:uuid,captured:{type:'boolean',enum:[true]},completed:{type:'boolean',enum:[true]},verified:{type:'boolean',enum:[false]}}),
  IdentityNfcStart:object({verificationId:uuid,challenge:{type:'string',pattern:'^[a-f0-9]{16}$'},expiresAt:date,completed:boolean,
    checks:nullable(chipChecks),aaChallengeInjectionRequired:{type:'boolean',enum:[true]},clientStatusIsNotProof:{type:'boolean',enum:[true]}},
    ['verificationId','challenge','expiresAt','completed','aaChallengeInjectionRequired','clientStatusIsNotProof']),
  IdentityNfcComplete:object({verificationId:uuid,captured:{type:'boolean',enum:[true]},completed:{type:'boolean',enum:[true]},verified:{type:'boolean',enum:[false]},
    checks:chipChecks,antiCloningVerified:boolean}),
  IdentityDecision:object({success:{type:'boolean',enum:[true]},status:{type:'string',enum:['verified','pending_review','retry_required']},
    decision:{type:'string',enum:['AUTO_APPROVED','MANUAL_REVIEW_REQUIRED','RETRY_REQUIRED']},verificationId:uuid,
    reasonCode:{type:'string',enum:['KYC_NFC_ANTI_CLONING_UNVERIFIED']}},['success','status','decision','verificationId']),
  IdentityReview:nullable(object({assignmentId:uuid,verificationId:uuid,expiresAt:date,similarityPercent:{type:'number',minimum:75,exclusiveMaximum:true,maximum:90},
    checks:ekycChecks,hybridProofReady:boolean,evidenceKinds:array({type:'string',enum:['document_front','document_back','nfc_portrait','liveness_selfie']})})),
  IdentityReviewDecision:object({success:{type:'boolean',enum:[true]},status:{type:'string',enum:['verified','rejected']},decision:{type:'string',enum:['MANUAL_APPROVED','MANUAL_REJECTED']},verificationId:uuid,assignmentId:uuid}),
  Conversations:page(row('conversations','id,kind,class_post_id,created_at,last_message_at,closed_at')),
  Messages:page(transcript),Message:row('messages','id,conversation_id,sender_id,type,body,created_at'),
  Reviews:page(review),CreatedReview:row('lesson_reviews','id,lesson_id,rating,comment,created_at,moderation_status'),
  Health:object({status:string,service:string,timestamp:date}),DatabaseHealth:object({status:string,database:string,timestamp:date}),
  Disciplines:array(row('disciplines','id,name,slug,level_scheme,supports_age_filter')),EducationLevels:array(row('education_levels','id,parent_id,code,name,sort_order,is_selectable')),
  SkillLevels:array(row('skill_levels','id,code,name,sort_order')),
};
schemas.Lessons.properties.summary=incomeSummary;
schemas.WalletTransactions.properties.summary=object({currency:string,timezone:string,total:decimal,
  months:array(object({key:string,label:string,amount:decimal})),depositMonths:array(object({key:string,label:string,amount:decimal}))});
Object.assign(schemas.Wallet.properties,{held_balance_minor:nullable(decimal),pending_balance_minor:nullable(decimal),balance_source:string,other_balances:string});
const adminUser=row('public_users','id,username,full_name,role,status,identity_verification_status,created_at');
const adminTutor=row('tutor_profiles','id,user_id,university,major,bio,experience_months,moderation_status,submitted_at,approved_at,rejected_at,rejection_reason,created_at',{
  users_tutor_profiles_user_idTousers:row('public_users','id,display_name,full_name,status,identity_verification_status')});
const adminIdentity=row('user_identity_documents','id,user_id,document_type,verification_status,verification_method,uploaded_at,verified_at,rejection_reason,created_at');
const adminReport=row('issues','id,code,reporter_id,target_user_id,category,priority,status,assigned_admin_id,created_at,updated_at,resolved_at');
const adminTransaction=row('ledger_transactions','id,transaction_type,currency,status,reference_type,reference_id,created_at,posted_at');
Object.assign(schemas,{
  AdminUsers:page(adminUser),AdminUser:row('public_users','id,username,full_name,display_name,role,status,identity_verification_status,created_at,updated_at'),
  AdminHistory:page(object({id:uuid,action:string,created_at:date,actor_user_id:nullable(uuid),reason:nullable(string)})),
  AdminTutors:page(adminTutor),AdminTutor:adminTutor,AdminTutorDecision:object({id:uuid,moderation_status:string}),
  AdminIdentities:page(adminIdentity),AdminIdentity:adminIdentity,AdminIdentityDecision:object({id:uuid,verification_status:string}),
  AdminReports:page(adminReport),AdminReport:object({...adminReport.properties,...row('issues','description,resolution_action,resolution_note,request_id,lesson_id,review_id').properties}),
  AdminDashboard:object({counts:object(Object.fromEntries(['learners','tutors','active','suspended','pending_tutors','pending_identity','open_reports','requests','classes','lessons'].map(k=>[k,integer]))),
    months:array(object({month:string,learners:integer,tutors:integer})),source:string,timezone:string}),
  AdminFinance:object({balances:array(object({account_type:string,currency:string,balance_minor:decimal,balance_exact:string})),
    reconciliation:object({unbalanced_posted:integer,empty_posted:integer}),platformFeeBps:nullable({...integer,minimum:0,maximum:10000}),source:string,moneyMutations:string}),
  AdminTransactions:page(adminTransaction),AdminTransaction:adminTransaction,
  AdminEntries:page(row('ledger_entries','id,transaction_id,financial_account_id,amount_minor',{
    financial_accounts:row('financial_accounts','account_type,currency,owner_user_id')})),
  AdminEscrows:page(row('escrows','id,learner_id,tutor_id,currency,total_amount_minor,status,created_at,funded_at,settled_at')),
  AdminPayouts:page(row('payout_requests','id,tutor_id,amount_minor,currency,status,requested_at,reviewed_at,processed_at')),
  AdminClasses:page(row('class_posts','id,title,learner_id,status,moderation_status,created_at')),
  AdminReviews:page(row('lesson_reviews','id,lesson_id,reviewer_id,reviewee_id,rating,comment,moderation_status,created_at')),
  AdminAppeals:page(row('appeals','id,issue_id,appellant_id,reason,status,reviewed_at,created_at')),
  SuperAdmins:page(row('public_users','id,full_name,display_name,email,username,role,status,created_at')),
  CreatedAdmin:object({id:uuid,email:string,full_name:string,role:string,status:string}),
  SuperAdminSettings:object({platformFeeBps:{...integer,minimum:0,maximum:10000},revision:string,updatedAt:date,
    accountSafety:object({editable:{type:'boolean',enum:[false]}})}),
  SuperAdminAudit:object({items:array(object({id:uuid,actorId:nullable(uuid),actorRole:nullable(string),action:string,
    entityType:nullable(string),entityId:nullable(uuid),correlationId:nullable(uuid),createdAt:date,result:string,
    before:nullable(object({platformFeeBps:integer,revision:string})),after:nullable(object({platformFeeBps:integer,revision:string}))})),
    meta:object({page:integer,limit:integer,hasNext:boolean})}),
});
schemas.AdminUsers.properties.meta.properties.total=integer;
schemas.AdminTutors.properties.meta.properties.total=integer;
schemas.SuperAdmins.properties.meta.properties.total=integer;
const sandboxOperation=object({id:uuid,kind:{type:'string',enum:['deposit','escrow','payout']},status:string,amountMinor:decimal,currency:string,
  lessonId:nullable(uuid),sandbox:boolean,namespace:string,createdAt:date},['id','kind','status','amountMinor','currency','lessonId','sandbox','namespace']);
Object.assign(schemas,{
  SandboxOperation:sandboxOperation,SandboxOperations:page(sandboxOperation),
  ProviderAcknowledgement:object({received:boolean,duplicate:boolean,status:string,processing:string},['received','duplicate','status']),
  WalletTransaction:object({id:uuid,transaction_type:string,currency:string,amount_minor:decimal,posted_at:date}),
});
const exactVnd={type:'string',pattern:'^[0-9]+\\.[0-9]{2}$'};
const tutorEarnings=object({currency:string,settledEarningsMinor:decimal,payoutPendingMinor:decimal,paidEarningsMinor:decimal,
  withdrawableEarningsMinor:decimal,awaitingConfirmationMinor:decimal,disputedMinor:decimal,unattributedBalanceMinor:decimal,source:string,sandbox:boolean,
  classSettlements:object({currency:string,settledTeachingIncomeExact:exactVnd,settledCompensationExact:exactVnd,
    payoutPendingExact:exactVnd,paidExact:exactVnd,payoutEligibleExact:exactVnd,payoutStatus:string,sandbox:boolean})});
const completionEvidence=object({id:uuid,status:string,sha256:nullable(string),size_bytes:nullable(integer),mime_type:nullable(string),uploaded_at:nullable(date),purpose:string});
const assessment=object({decision:string,assessment:string,rating:nullable({...rating,type:'integer'}),created_at:date});
const dispute=object({id:uuid,lesson_id:uuid,status:string,reason:string,created_at:date});
const decision=object({outcome:string,reason:string,created_at:date});
const attendanceEvent=object({attendanceId:uuid,eventType:{type:'string',enum:['check_in','check_out']},evidenceId:uuid,
  recordedAt:date,verificationResult:{type:'string',enum:['verified','review_required','rejected']},distanceM:nullable({type:'number'}),anomalyFlags:array(string)});
const attendanceGpsAttempt=object({attemptNumber:integer,outcome:{type:'string',enum:['measured','timeout','unavailable']},latitude:nullable({type:'number'}),longitude:nullable({type:'number'}),accuracyM:nullable({type:'number'}),distanceM:nullable({type:'number'}),passed:boolean,receivedAt:date});
const attendanceCaptureResult=object({lessonId:uuid,captureId:uuid,evidenceId:uuid,...attendanceEvent.properties,
  accuracyM:nullable({type:'number'}),status:{type:'string',enum:['pending','verified']},watermarkVersion:{type:'integer',enum:[1]},evidenceStatus:{type:'string',enum:['ready']}});
const attendanceCapture=object({captureId:uuid,lessonId:uuid,evidenceId:uuid,eventType:{type:'string',enum:['check_in','check_out']},expiresAt:date,
  state:{type:'string',enum:['open','processing','completed','expired']},attemptCount:{type:'integer',minimum:0,maximum:3},gpsReady:boolean,geofencePassed:boolean,gpsAttempts:array(attendanceGpsAttempt),
  captureNonce:{...uuid,description:'Sensitive, one capture only, expires after five minutes. Returned only by intent; send in X-Capture-Nonce for photo/status.'},result:attendanceCaptureResult},
  ['captureId','lessonId','evidenceId','eventType','expiresAt','state','attemptCount','gpsReady','geofencePassed','gpsAttempts']);
const attendanceAdminCapture=object({captureId:uuid,processingStatus:string,attemptCount:integer,watermarkVersion:integer,originalSha256:string,watermarkSha256:string,originalSizeBytes:integer,watermarkSizeBytes:integer,gpsAttempts:array(attendanceGpsAttempt)});
const attendanceSummary=object({format:{type:'string',enum:['online','in_person']},startsAt:date,endsAt:date,
  events:array(attendanceEvent),lateSeconds:nullable(integer),actualSeconds:nullable(integer),missingSeconds:nullable(integer)});
const adjudicationDecision={type:'string',enum:['verified','rejected']};
const appealRecord=object({id:uuid,reason:string,createdAt:date});
const adjudicationRecord=object({...appealRecord.properties,revision:integer,decision:adjudicationDecision});
const appealEvidence=object({id:uuid,kind:string,url:nullable({type:'string',format:'uri'}),description:string,createdAt:date});
const createdAppealEvidence=object({kind:string,url:{type:'string',format:'uri'},description:string});
const appealResponse=object({id:uuid,accountId:uuid,content:string,createdAt:date,evidence:array(appealEvidence)});
const appeal=object({id:uuid,issueId:uuid,issueCode:string,issueCategory:string,accountId:uuid,reason:string,content:string,
  status:string,reviewNote:nullable(string),reviewedAt:nullable(date),createdAt:date,evidence:array(appealEvidence),responses:array(appealResponse)});
const lessonRating=nullable(object({canWrite:boolean,review:nullable(object({id:uuid,rating:{...rating,type:'integer'},
  comment:nullable(string),moderationStatus:string}))}));
Object.assign(schemas,{
 TutorEarnings:object({...tutorEarnings.properties,...page(object({id:uuid,lesson_id:uuid,amount_minor:decimal,created_at:date,lesson_starts_at:date,subject:nullable(string),confirmation_status:string})).properties}),
 LessonWorkflow:object({lessonId:uuid,status:nullable(string),evidenceId:nullable(uuid),evidenceStatus:nullable(string),disputeId:nullable(uuid)},['lessonId']),
 LessonAttendance:attendanceCaptureResult,
 AttendanceCapture:attendanceCapture,
 AttendancePhotoUpload:object({lessonId:uuid,captureId:uuid,evidenceId:uuid,evidenceStatus:{type:'string',enum:['pending']},processingStatus:{type:'string',enum:['original_uploaded']}}),
 LessonEvidenceUpload:{oneOf:[{$ref:'#/components/schemas/LessonWorkflow'},{$ref:'#/components/schemas/AttendancePhotoUpload'}]},
 LessonAttendanceSummary:attendanceSummary,
 LessonCompletion:object({lessonId:uuid,status:string,report:nullable(string),submittedAt:nullable(date),evidence:array(completionEvidence),assessment:nullable(assessment),
  dispute:nullable(object({id:uuid,status:string,reason:string,created_at:date,decision:nullable(decision)})),escrow:nullable(object({id:uuid,status:string,amount_minor:decimal})),
  financialWindow:nullable(object({classTeachingEndedAt:nullable(date),disputeDeadline:nullable(date),settlementPolicy:{type:'string',enum:['class_end_plus_24_hours']}})),
  attendance:nullable(attendanceSummary),lessonRating},
  ['lessonId','status','report','submittedAt','evidence','assessment','dispute','escrow','financialWindow','attendance']),
 SignedLessonEvidence:object({id:uuid,url:string,expiresIn:integer}),LessonDisputes:page(dispute),
 LessonNoShowEvidenceIntent:object({lessonId:uuid,evidenceId:uuid,objectPath:string,status:string}),
 LessonNoShowSummary:object({lessonId:uuid,decisions:array(object({...adjudicationRecord.properties,evidenceIds:nullable(array(uuid))})),appeals:array(appealRecord)}),
 LessonNoShowAdjudication:object({lessonId:uuid,recordId:uuid,decision:nullable(adjudicationDecision),revision:nullable(integer)}),
 LessonAttendanceAdjudication:object({lessonId:uuid,attendanceId:uuid,recordId:uuid,decision:nullable(adjudicationDecision),revision:nullable(integer)}),
 AdminAttendanceReviewQueue:page(object({lessonId:uuid,eventId:uuid,eventType:{type:'string',enum:['check_in','check_out']},recordedAt:date,title:string})),
 AdminLessonAttendanceCase:object({lessonId:uuid,requestId:uuid,noShowEvidence:array(object({id:uuid,status:string})),
   noShowDecisions:array(adjudicationRecord),noShowAppeals:array(appealRecord),
   events:array(object({id:uuid,eventType:{type:'string',enum:['check_in','check_out']},evidenceId:uuid,recordedAt:date,
     latitude:nullable({type:'number'}),longitude:nullable({type:'number'}),accuracyM:nullable({type:'number'}),distanceM:nullable({type:'number'}),
     capturedResult:{type:'string',enum:['verified','review_required','rejected']},anomalyFlags:array(string),
     decisions:array(adjudicationRecord),appeals:array(appealRecord),capture:nullable(attendanceAdminCapture)}))}),
 TutorClassEvaluation:object({requestId:uuid,evaluationId:nullable(uuid),revision:integer,persisted:boolean,teachingEnded:boolean,
   rankProjection:tutorRankProjection,
   totalLessons:integer,earlyLessons:integer,lateLessons:integer,materialsPoints:integer,materialsMaxPoints:integer,
   averageRating:nullable(rating),ratedLessons:integer,ratingSource:{type:'string',enum:['approved_lesson_reviews']},
   friendlyBadge:boolean,orderlyBadge:boolean,dedicatedBadge:boolean,badgeAssessment:object({orderly:rankBadgeState,friendly:rankBadgeState,dedicated:rankBadgeState}),
   finalLateWarning:boolean,verifiedNoShowLessons:integer,
   evaluationComplete:boolean,assessmentStatus:{type:'string',enum:['pending_financial_closeout','pending_class_maturity','pending_evidence_review','ready_for_admin','finalized']},
   rankEligible:nullable(boolean),newClassAllowed:boolean,
   noShowPenaltyTotalRateBps:{type:'integer',enum:[0,1000,5000]},noShowPenaltyNumeratorMinor:decimal,
   noShowPenaltyBaseMinor:decimal,noShowPenaltyBasis:{type:'string',enum:['posted_tutor_earnings']},
   noShowPenaltyBeneficiaryUserId:uuid,noShowPenaltyExactAmountMinor:nullable(decimal),
   rankPolicy:object({contractWeeks:{type:'integer',enum:[4]},allCoursesRequireAllBadges:{type:'boolean',enum:[true]},permitsNeutralFriendlyRating:{type:'boolean',enum:[true]},
     failureWithProgress:{type:'string',enum:['reset_progress']},failureWithoutProgress:{type:'string',enum:['demote_one_tier']}}),
   noShowPenaltyDenominator:{type:'string',enum:['10000']},penaltyPosted:{type:'boolean',enum:[false]},
   accountRestrictionDeferred:boolean,ratingEvidenceComplete:boolean,unresolvedPolicies:array(string)}),
 TutorRewardsCycle:rewardCycle,
 TutorRewardsStatus:object({tutorAccountId:uuid,pool:object({totalQualifiedWeeks:integer,legacyQualifiedWeeksAwaitingEvidence:integer,legacyEntitlementReconciliationRequired:boolean,
   reconciliationRequired:boolean,eligibleQualifiedWeeks:integer,reservedQualifiedWeeks:integer,consumedQualifiedWeeks:integer,availableQualifiedWeeks:integer}),
   cycle:nullable(rewardCycle),recentCycles:array(object({cycleId:uuid,status:rewardStatus,qualifiedAt:date,closedAt:nullable(date)})),
   policy:object({policyId:string,policyVersion:string,consumptionPoolId:string,programStatus:{type:'string',enum:['unpublished']},
     sandboxEnabled:boolean,livePayoutEnabled:{type:'boolean',enum:[false]},currency:{type:'string',enum:['VND']},moneyScale:integer,
     requiredQualifiedWeeks:integer,firstCycleRank:tutorRankCode,effectiveAt:nullable(date),feeBasis:string,wholeCoursesOnly:boolean,
     rewardCapVnd:decimal,donationReferenceBps:integer,timezone:string,reviewSchedule:array(string),distribution:rewardDistribution})}),
 TutorRewardsQueue:array(object({cycleId:uuid,tutorAccountId:uuid,status:rewardStatus,statusReason:nullable(string),qualifiedAt:date,nextReviewAt:date})),
 TutorRewardsDecision:object({decisionId:uuid,state:rewardDecisionState,decidedAt:date}),
 CharityFundBalance:object({currency:{type:'string',enum:['VND']},
   balanceExact:{...string,pattern:'^-?[0-9]+\\.[0-9]{2}$',example:'1250000.50'}}),
 EligibleAppealIssues:page(row('issues','id,code,category,created_at')),
 Appeals:page(appeal),Appeal:appeal,
 CreatedAppeal:object({id:uuid,issueId:uuid,accountId:uuid,reason:string,content:string,status:string,createdAt:date,evidence:array(createdAppealEvidence)}),
 CreatedAppealResponse:object({...appealResponse.properties,evidence:array(createdAppealEvidence)}),
});
schemas.Wallet.properties.sandbox=nullable(object({held:decimal,reservationHeld:decimal,payoutPending:decimal,incoming:decimal,earnings:nullable(tutorEarnings),enabled:boolean,provider:string,warning:string}));
const routeEstimate={distanceKm:nullable({type:'number',minimum:0}),travelMinutes:nullable({...integer,minimum:0}),distanceStatus:{type:'string',enum:['available','missing_coordinates','unavailable','unreachable','online']}};
Object.assign(schemas.TutorDiscovery.properties.data.items.properties,routeEstimate);
Object.assign(classListing.properties,routeEstimate);
schemas.Classes=page({...classListing,properties:{
  ...classListing.properties,
  viewerHasActiveApplication:{type:'boolean',description:'Present for Tutor sessions only. True when the current Tutor has a submitted or selected application for this class.'},
}});
schemas.LearnerProfile.properties.geocodingStatus={type:'string',enum:['resolved']};
schemas.TutorProfileUpdate.properties.geocodingStatus={type:'string',enum:['resolved','unresolved']};
const learnerStudentProfile=object({fullName:string,ageCategory:{type:'string',enum:['adult','minor']},
  schoolAttendance:{type:'string',enum:['enrolled','not_enrolled']},educationLevelId:nullable(uuid),educationLevelName:nullable(string),
  schoolId:nullable(uuid),schoolName:nullable(string),schoolStatus:nullable(string),schoolCatalogRevision:nullable(integer),
  authorizedToEnroll:boolean,voluntaryParticipation:boolean,guardianConsent:nullable(boolean),revision:integer});
schemas.LearnerProfile.properties.studentProfile=nullable(learnerStudentProfile);
schemas.LearnerProfile.required.push('studentProfile');
schemas.LearnerProfile.properties.registrantName={...nullable(string),description:'Verified legal name of the active Learner account.'};
const policyKind={type:'string',enum:['terms_and_policy','role_commitment']};
const contentHash={type:'string',pattern:'^[a-f0-9]{64}$'};
schemas.CurrentRolePolicies=object({role:{type:'string',enum:['learner','tutor']},hasAllRequiredDocuments:boolean,
  documents:array(object({kind:policyKind,version:string,content:string,contentHash,officialSourceRefs:array(string),
    effectiveAt:date,acceptedAt:nullable(date)}))});
schemas.AcceptedRolePolicy=object({acceptanceId:uuid,kind:policyKind,version:string,contentHash,acceptedAt:date});
schemas.AcceptRolePolicyDto=object({operationId:uuid,kind:policyKind,version:string,contentHash,accepted:{type:'boolean',enum:[true]}});
schemas.AdminClassReconciliation=page(object({request_id:uuid,failure_count:integer,updated_at:date,
  platform_fee_bps_snapshot:nullable({...integer,minimum:0,maximum:10000})}));
const renewalRole={type:'string',enum:['learner','tutor']};
const renewalProposal=object({proposalId:uuid,originalRequestId:uuid,
  terms:object({format:{type:'string',enum:['online','in_person']},feePerSessionMinor:decimal,addressId:uuid,
    sessions:array(object({startsAt:date,endsAt:date}))},['format','feePerSessionMinor','sessions']),
  originalTerms:object({sourceType:string,classPostId:nullable(uuid),classApplicationId:nullable(uuid),
    commercialOfferId:nullable(uuid),offeringId:nullable(uuid),disciplineId:nullable(uuid),goal:nullable(string),
    feePerSessionMinor:decimal,currency:string,originalCycleEnd:date,educationLevelIds:array(uuid),skillLevelIds:array(uuid)}),
  notifiedAt:date,consentDeadline:date,acceptedAt:nullable(date),addressConfirmed:nullable(boolean),
  proposerRole:renewalRole,responderRole:renewalRole,status:{type:'string',enum:['pending','expired','counterparty_consented','rejected']},
  requestId:nullable(uuid),fundingDeadline:nullable(date),
  fundingStatus:{type:'string',enum:['unavailable','unfunded','reserved','bound','refunded','expired','cancelled','rejected','schedule_conflict']},
  classCreated:{type:'boolean'}});
schemas.RenewalProposal=renewalProposal;
schemas.RenewalProposals=array(renewalProposal);
const terminationEvidenceRefs={...array(uuid),uniqueItems:true,maxItems:10};
const terminationRevision={...integer,minimum:1,maximum:3};
const terminationDecision=object({id:uuid,requestedRole:{type:'string',enum:['learner','tutor','admin']},reason:string,evidenceRefs:terminationEvidenceRefs,
  requestedAt:date,responseDeadlineAt:date,voluntaryCutoffAt:date,respondedAt:nullable(date),agreed:nullable(boolean),
  terminationEffectiveAt:nullable(date),revision:terminationRevision,source:{type:'string',enum:['voluntary','legal']},
  status:{type:'string',enum:['effective','expired','awaiting_confirmation','awaiting_response']}});
schemas.ClassTermination=object({requestId:uuid,termination:nullable(terminationDecision)});
schemas.ClassTerminationAudit=object({requestId:uuid,terminationId:uuid,auditedAt:date,exempt:boolean,reason:string,
  evidenceIds:terminationEvidenceRefs});
schemas.RequestTerminationDto=object({operationId:uuid,reason:{...string,minLength:1,maxLength:2000},
  evidenceRefs:terminationEvidenceRefs},['operationId','reason']);
schemas.ConfirmTerminationDto=object({operationId:uuid,expectedRevision:terminationRevision});
schemas.RespondTerminationDto=object({operationId:uuid,expectedRevision:terminationRevision,agreed:boolean});
schemas.AuditTerminationDto=object({operationId:uuid,exempt:boolean,reason:{...string,minLength:10,maxLength:2000},
  evidenceIds:terminationEvidenceRefs},['operationId','exempt','reason']);
schemas.VerifyLegalTerminationDto=object({operationId:uuid,
  decisionReference:{...string,minLength:1,maxLength:160},issuingAuthority:{...string,minLength:1,maxLength:300},
  legalBasis:{...string,minLength:10,maxLength:2000},evidenceIds:{...terminationEvidenceRefs,minItems:1}});
schemas.VerifiedLegalTermination=object({requestId:uuid,decisionId:uuid,verifiedAt:date,terminationEffectiveAt:nullable(date),
  effect:{type:'string',enum:['applied','already_ended','recorded_only']}});
const classPostModerationRevision={...string,pattern:'^[0-9]{1,20}$'};
const listingModerationState=nullable({type:'string',enum:['pending','approved','rejected']});
schemas.Class=object({...classListing.properties,publicRevision:classPostModerationRevision,
  editRevision:{...classPostModerationRevision,description:'Class Post edit revision returned only to its Learner owner. Send it in X-Class-Revision when editing the displayed text.'},
  studentDeclaration:{allOf:[{$ref:'#/components/schemas/LearnerStudentProfileDto'}],description:'Private declaration returned only to the Learner who owns this Class Post.'},
  registrantName:{...string,description:'Verified legal name returned only to the Learner who owns this Class Post.'},
},[...Object.keys(classListing.properties),'publicRevision']);
schemas.OfferingDetail=object({...offeringDetail.properties,publicRevision:classPostModerationRevision});
schemas.CreatedOffering=object({...priced.properties,moderation_status:listingModerationState});
schemas.Offering.properties.moderation_status=listingModerationState;
schemas.Offering.required.push('moderation_status');
schemas.PublishedOffering=object({id:uuid,status:string,moderation_status:listingModerationState});
schemas.ClassPostReportDto=object({operationId:uuid,expectedRevision:{...string,pattern:'^[1-9][0-9]{0,19}$'}});
schemas.ClassPostReportReceipt=object({classId:uuid,revision:classPostModerationRevision,state:{type:'string',enum:['queued','hidden']}});
schemas.OfferingReportDto=schemas.ClassPostReportDto;
schemas.OfferingReportReceipt=object({offeringId:uuid,revision:classPostModerationRevision,state:{type:'string',enum:['queued','hidden']}});
const classPostModeration=object({id:uuid,title:string,learning_goal:string,format:string,discipline_id:uuid,status:string,
  moderation_status:{type:'string',enum:['pending','approved','rejected']},revision:classPostModerationRevision,
  queued_at:nullable(date),review_due_at:nullable(date),overdue:boolean,moderated_by:nullable(uuid),
  moderated_at:nullable(date),moderation_note:nullable(string),risk_codes:array(string),rules_version:string});
const {learning_goal,format,...offeringModerationFields}=classPostModeration.properties;
const offeringModeration=object({...offeringModerationFields,description:nullable(string),moderation_status:listingModerationState,
  public_revision:nullable(classPostModerationRevision),reported_revision:nullable(classPostModerationRevision),
  reported_content:nullable(object({title:string,description:nullable(string)}))});
schemas.OfferingModeration=offeringModeration;
schemas.OfferingModerationQueue=page(offeringModeration);
Object.assign(classPostModeration.properties, { public_revision: nullable(classPostModerationRevision),
  reported_revision: nullable(classPostModerationRevision),reported_content:nullable(object({title:string,learning_goal:string})) });
classPostModeration.required.push('public_revision','reported_revision','reported_content');
schemas.ClassPostModeration=classPostModeration;
schemas.ClassPostModerationQueue=page(classPostModeration);
schemas.ClassPostModerationDecisionDto=object({operationId:uuid,action:{type:'string',enum:['approve','reject','flag']},
  expectedRevision:classPostModerationRevision,reason:{...string,minLength:10,maxLength:500}});
const schoolLevel={type:'string',enum:['PRIMARY','LOWER_SECONDARY','UPPER_SECONDARY','UNIVERSITY','COLLEGE']};
const schoolEditable={schoolCode:nullable({...string,minLength:1,maxLength:80}),schoolName:{...string,minLength:1,maxLength:250},
  schoolLevels:{...array(schoolLevel),minItems:1,maxItems:3,uniqueItems:true},schoolType:{type:'string',enum:['PUBLIC','PRIVATE']},
  administrativeArea:{...string,minLength:1,maxLength:160}};
const schoolRevision={...integer,minimum:1,maximum:2147483647};
const schoolLeaf={schoolId:uuid,...schoolEditable,revision:schoolRevision};
const schoolSource={...string,format:'uri',pattern:'^https://',maxLength:2048};
const adminSchool={...schoolLeaf,status:{type:'string',enum:['active','archived']},sourceRef:schoolSource,
  aliases:array(string),successorId:nullable(uuid)};
const schoolGroups=array(object({id:schoolLevel,name:string,isSelectable:{...boolean,enum:[false]}}));
schemas.SchoolCatalogPage=object({...page(object({...schoolLeaf,isSelectable:{...boolean,enum:[true]}})).properties,groups:schoolGroups});
schemas.AdminSchoolCatalogEntry=object(adminSchool);
schemas.AdminSchoolCatalogPage=object({...page(object({...adminSchool,isSelectable:boolean})).properties,groups:schoolGroups});
const educationContentKind={type:'string',enum:['general_curriculum','arts','sports','life_skills','other_permitted']};
const educationContent={disciplineId:uuid,classification:educationContentKind,sourceRef:{...string,format:'uri'},revision:{...integer,minimum:1}};
schemas.AdminEducationContent=object(educationContent);
schemas.AdminEducationContentList=object({data:array(object({...educationContent,name:string,slug:string,
  classification:nullable(educationContentKind),sourceRef:nullable(educationContent.sourceRef),revision:{...integer,minimum:0}}))});
schemas.UpdateEducationContentDto=object({operationId:uuid,expectedRevision:{...integer,minimum:0,maximum:2147483646},
  classification:educationContentKind,sourceRef:{...educationContent.sourceRef,maxLength:2048},reason:{...string,minLength:10,maxLength:500}});
const schoolChange={operationId:uuid,reason:{...string,minLength:10,maxLength:500}};
const schoolCreate={...schoolChange,...schoolEditable,sourceRef:schoolSource};
schemas.CreateSchoolCatalogDto=object(schoolCreate,Object.keys(schoolCreate).filter(key=>key!=='schoolCode'));
schemas.EditSchoolCatalogDto=object({...schoolCreate,expectedRevision:schoolRevision},['operationId','reason','expectedRevision']);
schemas.ArchiveSchoolCatalogDto=object({...schoolChange,expectedRevision:schoolRevision,successorId:uuid,sourceRef:schoolSource},
  ['operationId','reason','expectedRevision']);
schemas.UpdatedLessonMeetingUrl=object({lessonId:uuid,updatedAt:date});
schemas.UpdateLessonMeetingUrlDto=object({operationId:uuid,meetingUrl:{...string,format:'uri',pattern:'^https?://',maxLength:2048}});
const absenceRevision={...integer,minimum:1,maximum:2147483647};
const absenceReasonCode={...string,pattern:'^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'};
const absenceEvidence={...array(uuid),maxItems:10,uniqueItems:true};
const absenceNotice=object({noticeId:uuid,actorRole:renewalRole,serverReportedAt:date,isTimely:boolean,reasonCode:absenceReasonCode,
  note:nullable(string),evidenceRefs:absenceEvidence,revision:absenceRevision,status:{type:'string',enum:['reported','withdrawn']},
  response:nullable(object({agreed:boolean,respondedAt:date})),withdrawnAt:nullable(date)});
const absenceNotices={lessonId:uuid,lessonStatus:string,cancellationStatus:{type:'string',enum:['none','pending','cancelled']},
  notices:array(absenceNotice)};
schemas.LessonAbsenceNotices=object(absenceNotices);
schemas.WithdrawnLessonAbsenceNotice=object({...absenceNotices,withdrawal:object({noticeId:uuid,
  restorationStatus:{type:'string',enum:['not_restored','not_required']},scheduleRestored:{...boolean,enum:[false]},
  quota:object({windowOpenedAt:date,windowEndsAt:date,timezone:string,withdrawals:integer})})});
schemas.ReportAbsenceDto=object({operationId:uuid,reasonCode:absenceReasonCode,note:{...string,maxLength:2000},evidenceRefs:absenceEvidence},
  ['operationId','reasonCode']);
const reviseAbsenceNotice={operationId:uuid,expectedRevision:absenceRevision};
schemas.ReviseAbsenceNoticeDto=object(reviseAbsenceNotice);
schemas.RespondToAbsenceDto=object({...reviseAbsenceNotice,agreed:boolean});
const absenceDecision={type:'string',enum:['verified_absence','not_verified','force_majeure']};
schemas.ClassAbsenceResolution=object({lessonId:uuid,resolutionId:uuid,subjectRole:renewalRole,decision:absenceDecision,
  revision:absenceRevision,decidedAt:date});
schemas.DecideClassAbsenceDto=object({operationId:uuid,subjectRole:renewalRole,decision:absenceDecision,
  expectedRevision:{...integer,minimum:0,maximum:999999999},reason:{...string,minLength:10,maxLength:2000},
  evidenceIds:{...absenceEvidence,minItems:1}});
const lessonMaterialKind={type:'string',enum:['lesson_material','homework','reference']};
const binaryFile={type:'string',format:'binary'};
const lessonMaterial=object({id:uuid,kind:lessonMaterialKind,originalName:string,sizeBytes:integer,readyAt:nullable(date),
  deadlineAt:nullable(date),onTime:nullable(boolean),submissionDeadlineAt:nullable({...date,
    description:'Learner deadline set by the Tutor for this homework. Null for other materials and legacy homework without a deadline.'})});
schemas.LessonMaterial=lessonMaterial;
schemas.LessonMaterials=object({items:array(lessonMaterial)});
schemas.UploadLessonMaterialDto=object({operationId:uuid,kind:lessonMaterialKind,originalName:{...string,minLength:1,maxLength:255},file:binaryFile,
  submissionDeadlineAt:{...date,description:'Required for new homework only. Future timestamp including time zone.'}},
  ['operationId','kind','originalName','file']);
schemas.UploadHomeworkSubmissionDto=object({operationId:uuid,originalName:{...string,minLength:1,maxLength:255},file:binaryFile});
const homeworkRevision={...integer,minimum:1,maximum:2147483646};
const attemptKind={...string,enum:['initial','resubmission']};
schemas.ReplaceHomeworkSubmissionDto=object({...schemas.UploadHomeworkSubmissionDto.properties,expectedRevision:homeworkRevision});
schemas.DeleteHomeworkSubmissionDto=object({operationId:uuid,expectedRevision:homeworkRevision});
schemas.HomeworkSubmissionDeleted=object({id:uuid,deletedAt:date});
const homeworkScore={type:'number',minimum:0,maximum:10,multipleOf:0.01};
const homeworkFeedback={...string,minLength:1,maxLength:2000};
schemas.HomeworkGrade=object({score:homeworkScore,feedback:homeworkFeedback,gradedAt:date,revision:{...integer,minimum:1}});
schemas.HomeworkSubmission=object({id:uuid,originalName:string,sizeBytes:integer,
  submittedAt:{...date,description:'Time when Supabase Storage committed the immutable submission object.'},
  readyAt:{...date,description:'Time when the verified submission became available.'},
  attemptKind,attemptNumber:{...integer,minimum:1},contentRevision:homeworkRevision,tutorDownloadRequestedAt:nullable(date),
  grade:nullable(schemas.HomeworkGrade),canEdit:boolean,canDelete:boolean,canGrade:boolean});
schemas.SaveHomeworkGradeDto=object({operationId:uuid,expectedRevision:{...integer,minimum:0,maximum:2147483646},
  score:homeworkScore,feedback:homeworkFeedback});
schemas.HomeworkSubmissionPage=object({items:array(schemas.HomeworkSubmission),page:integer,limit:integer,hasMore:boolean,
  submissionState:object({canSubmit:boolean,kind:{...attemptKind,enum:['initial','resubmission',null],nullable:true},awaitingGrade:boolean})});
schemas.AcceptAppealDecisionDto=object({operationId:uuid,decisionId:uuid});
schemas.AttendanceCaptureIntentDto=object({operationId:uuid,eventType:{type:'string',enum:['check_in','check_out']},
  groupRevision:{...attendanceRevision,description:'The group revision returned by Lesson detail. A stale revision returns 409 ATTENDANCE_GROUP_CHANGED.'}},
  ['operationId','eventType']);
schemas.AcceptedAppealDecision=object({caseId:uuid,finalizedAt:nullable(date),decisionAcceptance:object({decisionId:uuid,
  acceptedRoles:array(renewalRole),canAccept:boolean,finalizedByAgreement:boolean})});
const supportOperationId={...uuid,pattern:'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$',
  description:'UUIDv4. Retry the same operation ID with the original content for an identical receipt.'};
const supportContent={...string,minLength:1,maxLength:2000};
const supportReceipt=object({id:uuid,requestId:uuid,status:{...string,enum:['received']},receivedAt:date});
const supportCaseSummary=object({...supportReceipt.properties,accountId:uuid,content:supportContent});
const supportEvidenceReceipt=object({id:uuid,sha256:{...string,pattern:'^[0-9a-f]{64}$'},
  sizeBytes:{...integer,minimum:8,maximum:5242880},receivedAt:date});
const legalAuthority={...string,minLength:1,maxLength:200};
const legalNote={...string,minLength:10,maxLength:2000};
const legalKind={...string,enum:['record_only','wallet_transfer']};
const legalRole={...string,enum:['learner','tutor']};
const legalAmount={...string,pattern:'^[1-9][0-9]{0,18}$'};
const legalStatus={...string,enum:['proposed','approved','rejected']};
const legalProposal=object({id:uuid,caseId:uuid,requestId:uuid,status:{...string,enum:['proposed']},
  authority:legalAuthority,decisionReference:legalAuthority,effectiveAt:date,kind:legalKind,
  fromRole:nullable(legalRole),amountMinor:nullable(legalAmount),proposedAt:date});
const legalReview=object({instructionId:uuid,status:{...string,enum:['approved','rejected']},
  ledgerTransactionId:nullable(uuid),reviewedAt:date});
const supportLegalInstruction=object({...legalProposal.properties,status:legalStatus,
  ledgerTransactionId:nullable(uuid),reviewedAt:nullable(date),verificationNote:legalNote,evidenceId:uuid,
  proposedBy:uuid,reviewedBy:nullable(uuid),reviewReason:nullable(legalNote)},
  [...legalProposal.required,'ledgerTransactionId','reviewedAt']);
schemas.CreateSupportCaseDto=object({operationId:supportOperationId,requestId:uuid,content:supportContent});
schemas.UploadSupportEvidenceDto=object({file:{...binaryFile,description:'RGB/RGBA non-interlaced PNG, at most 5 MiB and 4 million pixels.'}});
schemas.ProposeLegalInstructionDto=object({operationId:supportOperationId,authority:legalAuthority,
  decisionReference:legalAuthority,effectiveAt:date,evidenceId:uuid,verificationNote:legalNote,
  kind:legalKind,fromRole:legalRole,amountMinor:legalAmount},
  ['operationId','authority','decisionReference','effectiveAt','evidenceId','verificationNote','kind']);
schemas.ReviewLegalInstructionDto=object({operationId:supportOperationId,
  decision:{...string,enum:['approve','reject']},reason:legalNote});
schemas.PostSettlementSupportReceipt=supportReceipt;
schemas.PostSettlementSupportCases=page(supportCaseSummary);
schemas.PostSettlementSupportCase=object({...supportCaseSummary.properties,evidence:array(supportEvidenceReceipt),
  legalInstructions:array(supportLegalInstruction)});
schemas.PostSettlementSupportEvidence=supportEvidenceReceipt;
schemas.PostSettlementLegalProposal=legalProposal;
schemas.PostSettlementLegalReview=legalReview;
schemas.AuthOnboardingActivation=object({status:{...string,enum:['active']},reloginRequired:{type:'boolean',enum:[true]}});
schemas.PaymentTopup=object({id:uuid,provider:{...string,enum:['payos']},kind:{...string,enum:['deposit']},
  status:string,amountMinor:{...string,pattern:'^[1-9][0-9]{0,7}$'},currency:{...string,enum:['VND']},
  orderCode:{...string,pattern:'^[1-9][0-9]*$'},checkoutUrl:nullable({...string,format:'uri'}),
  checkoutState:{...string,enum:['creating','available','closed']},expiresAt:date,
  providerStatus:nullable(string),reviewCode:nullable(string),createdAt:date,paidAt:nullable(date),
  ledgerTransactionId:nullable(uuid),sandbox:{...boolean,enum:[false]}});
schemas.PaymentTopups=page({$ref:'#/components/schemas/PaymentTopup'});
schemas.PayOsAcknowledgement=object({received:{...boolean,enum:[true]}});
schemas.PayOsMerchantWebhook=object({code:string,desc:string,success:boolean,signature:string,data:object({
  orderCode:{...integer,minimum:1},amount:{...integer,minimum:1},description:string,accountNumber:string,
  reference:string,transactionDateTime:string,currency:string,paymentLinkId:string,code:string,desc:string,
  counterAccountBankId:nullable(string),counterAccountBankName:nullable(string),counterAccountName:nullable(string),
  counterAccountNumber:nullable(string),virtualAccountName:nullable(string),virtualAccountNumber:nullable(string),
},['orderCode','amount','description','accountNumber','reference','transactionDateTime','currency','paymentLinkId','code','desc'])});
const classLifecycleRequests=new Map([
  ['AppealsController_acceptDecision','AcceptAppealDecisionDto'],
  ['CompletionController_attendanceIntent','AttendanceCaptureIntentDto'],
  ['ClassTerminationController_request','RequestTerminationDto'],['ClassTerminationController_confirm','ConfirmTerminationDto'],
  ['ClassTerminationController_respond','RespondTerminationDto'],['ClassTerminationAuditController_audit','AuditTerminationDto'],
  ['ClassTerminationAuditController_verifyLegal','VerifyLegalTerminationDto'],
  ['AdminRecordsController_decideClassPostModeration','ClassPostModerationDecisionDto'],
  ['AdminRecordsController_decideOfferingModeration','ClassPostModerationDecisionDto'],
  ['ClassPostReportsController_report','ClassPostReportDto'],
  ['OfferingReportsController_report','OfferingReportDto'],
  ['AdminSchoolCatalogController_create','CreateSchoolCatalogDto'],['AdminSchoolCatalogController_update','EditSchoolCatalogDto'],
  ['AdminSchoolCatalogController_archive','ArchiveSchoolCatalogDto'],['LessonsController_updateMeetingUrl','UpdateLessonMeetingUrlDto'],
  ['AdminEducationContentController_update','UpdateEducationContentDto'],
  ['AbsenceNoticesController_report','ReportAbsenceDto'],['AbsenceNoticesController_respond','RespondToAbsenceDto'],
  ['AbsenceNoticesController_withdraw','ReviseAbsenceNoticeDto'],['ClassAbsenceAdjudicationController_decide','DecideClassAbsenceDto'],
  ['LessonMaterialsController_upload','UploadLessonMaterialDto'],
  ['LessonMaterialsController_submitHomework','UploadHomeworkSubmissionDto'],
  ['LessonMaterialsController_replaceHomework','ReplaceHomeworkSubmissionDto'],
  ['LessonMaterialsController_deleteHomework','DeleteHomeworkSubmissionDto'],
  ['LessonMaterialsController_saveHomeworkGrade','SaveHomeworkGradeDto'],
  ['PostSettlementSupportController_create','CreateSupportCaseDto'],['PostSettlementSupportController_append','UploadSupportEvidenceDto'],
  ['AdminPostSettlementSupportController_proposeLegal','ProposeLegalInstructionDto'],
  ['AdminPostSettlementSupportController_reviewLegal','ReviewLegalInstructionDto'],
  ['PaymentsController_payosWebhook','PayOsMerchantWebhook'],
]);
const multipartOperations=new Set(['LessonMaterialsController_upload','LessonMaterialsController_submitHomework','LessonMaterialsController_replaceHomework','PostSettlementSupportController_append']);
const groups={
  TutorCredentials:['TutorDocumentsController_list'],
  TutorCredentialIntent:['TutorDocumentsController_createUploadIntent'],
  TutorCredential:['TutorDocumentsController_confirm','CredentialPublicationController_publish'],
  TutorCredentialDeletion:['TutorDocumentsController_remove'],
  TutorCredentialAccess:['TutorDocumentsController_access'],
  AvatarAccess:['AvatarsController_own','AvatarsController_read'],
  AvatarIntent:['AvatarsController_intent'],Avatar:['AvatarsController_confirm'],AvatarDeletion:['AvatarsController_remove'],
  CredentialReviewTask:['CredentialReviewController_claim','CredentialReviewController_current'],
  CredentialReviewDecision:['CredentialReviewController_decide'],
  PublishedTutorCredentials:['PublishedCredentialsController_list'],
  TutorVideos:['TutorVideosController_list'],TutorVideoIntent:['TutorVideosController_createUploadIntent'],
  TutorVideo:['TutorVideosController_confirm','TutorVideosController_publish'],TutorVideoRemoval:['TutorVideosController_remove'],
  PublishedTutorVideos:['TutorPublishedVideosController_list'],
  TutorVideoReviewTask:['TutorVideoReviewsController_claim','TutorVideoReviewsController_current'],
  TutorVideoReviewDecision:['TutorVideoReviewsController_decide'],
  LessonWorkflow:['LessonsController_complete','CompletionController_intent','CompletionController_submit','CompletionController_review','CompletionController_dispute','CompletionController_response','FinanceDisputesController_resolve'],
  LessonAttendance:['CompletionController_attendance'],
  AttendanceCapture:['CompletionController_attendanceIntent','CompletionController_gps','CompletionController_capture'],LessonEvidenceUpload:['CompletionController_upload'],
  LessonCompletion:['CompletionController_completion','CompletionController_disputes','FinanceDisputesController_detail'],
  SignedLessonEvidence:['CompletionController_evidence','FinanceDisputesController_evidence','AttendanceDecisionsController_noShowEvidence','AttendanceDecisionsController_evidence'],
  LessonNoShowEvidenceIntent:['AttendanceAppealsController_intent'],LessonNoShowSummary:['AttendanceAppealsController_noShowRead'],
  LessonNoShowAdjudication:['AttendanceAppealsController_noShowAppeal','AttendanceDecisionsController_noShow'],
  LessonAttendanceAdjudication:['AttendanceAppealsController_appeal','AttendanceDecisionsController_decide'],
  AdminAttendanceReviewQueue:['AttendanceDecisionsController_reviewQueue'],
  AdminLessonAttendanceCase:['AttendanceDecisionsController_read'],
  TutorClassEvaluation:['TutorClassEvaluationController_read','AdminClassEvaluationController_evaluate'],
  TutorRewardsStatus:['TutorRewardsController_status','AdminTutorRewardsController_status'],TutorRewardsCycle:['TutorRewardsController_cycle'],
  TutorRewardsQueue:['AdminTutorRewardsController_queue'],TutorRewardsDecision:['AdminTutorRewardsController_decide'],
  CharityFundBalance:['CharityFundController_balance'],
  EligibleAppealIssues:['AppealsController_eligibleIssues'],Appeals:['AppealsController_list'],Appeal:['AppealsController_detail'],
  CreatedAppeal:['AppealsController_create'],CreatedAppealResponse:['AppealsController_respond'],
  AcceptedAppealDecision:['AppealsController_acceptDecision'],
  PostSettlementSupportReceipt:['PostSettlementSupportController_create'],
  PostSettlementSupportCases:['PostSettlementSupportController_list','AdminPostSettlementSupportController_list'],
  PostSettlementSupportCase:['PostSettlementSupportController_detail','AdminPostSettlementSupportController_detail'],
  PostSettlementSupportEvidence:['PostSettlementSupportController_append'],
  PostSettlementLegalProposal:['AdminPostSettlementSupportController_proposeLegal'],
  PostSettlementLegalReview:['AdminPostSettlementSupportController_reviewLegal'],
  AuthOnboardingActivation:['AuthOnboardingController_activate'],
  LessonDisputes:['FinanceDisputesController_list'],TutorEarnings:['WalletController_earnings'],
  SandboxOperation:['PaymentsController_create','PaymentsController_detail','PaymentsController_process','PaymentsController_refund','PayoutRequestsController_create','PayoutRequestsController_cancel','WalletEscrowsController_hold','WalletEscrowsController_settle'],
  SandboxOperations:['PaymentsController_list','PayoutRequestsController_list','WalletEscrowsController_list'],
  ProviderAcknowledgement:['PaymentsController_webhook'],WalletTransaction:['WalletController_transaction'],
  PayOsAcknowledgement:['PaymentsController_payosWebhook'],
  AdminDashboard:['AdminDashboardController_getDashboard'],AdminUsers:['AdminUsersController_getUsers'],AdminUser:['AdminUsersController_getUserDetails'],
  AdminHistory:['AdminUsersController_history','AdminTutorsController_history','AdminIdentityController_history','AdminReportsController_history'],
  AdminTutors:['AdminTutorsController_list'],AdminTutor:['AdminTutorsController_detail'],AdminTutorDecision:['AdminTutorsController_decide'],
  AdminIdentities:['AdminIdentityController_list'],AdminIdentity:['AdminIdentityController_detail'],AdminIdentityDecision:['AdminIdentityController_reject'],
  AdminReports:['AdminReportsController_list'],AdminReport:['AdminReportsController_detail'],
  AdminFinance:['AdminFinanceController_summary'],AdminTransactions:['AdminFinanceController_transactions'],AdminTransaction:['AdminFinanceController_transaction'],
  AdminClassReconciliation:['AdminFinanceController_classReconciliation'],
  AdminEntries:['AdminFinanceController_entries'],AdminEscrows:['AdminFinanceController_escrows'],AdminPayouts:['AdminFinanceController_payouts'],
  AdminClasses:['AdminRecordsController_classes'],AdminReviews:['AdminRecordsController_reviews'],AdminAppeals:['AdminRecordsController_appeals'],
  SuperAdmins:['SuperAdminController_list'],CreatedAdmin:['SuperAdminController_create'],
  SuperAdminSettings:['SuperAdminController_settings','SuperAdminController_updateSettings'],SuperAdminAudit:['SuperAdminController_audit'],
  CsrfToken:['AuthController_getAnonymousCsrf','AuthController_getRegistrationCsrf','AuthController_getSessionCsrf'],
  AuthUser:['AuthController_getMe'],AuthSession:['AuthController_login','AuthController_refresh'],LogoutAll:['AuthController_logoutAll'],ForgotAccepted:['AuthLifecycleController_forgot'],
  CurrentRolePolicies:['RolePoliciesController_current'],AcceptedRolePolicy:['RolePoliciesController_accept'],
  Registration:['ProvisioningController_registerLearner','ProvisioningController_registerTutor'],UserProfile:['UsersController_getProfile'],
  LearnerProfile:['LearnersController_getOwnProfile','LearnersController_updateOwnProfile'],TutorProfile:['TutorsController_getProfile'],TutorProfileUpdate:['TutorsController_updateOwnProfile'],
  SubjectCreated:['TutorsController_createOwnSubject'],Subject:['TutorsController_patchOwnSubject'],TutorAvailability:['TutorsController_getOwnAvailability','TutorsController_updateOwnAvailability'],
  DiscoveryAvailability:['TutorDiscoveryController_availability'],TutorDiscovery:['TutorDiscoveryController_list'],TutorDetail:['TutorDiscoveryController_detail'],OfferingDetail:['TutorDiscoveryController_offeringDetail'],
  Classes:['ClassesReadController_list'],Class:['ClassesReadController_detail'],CreatedClass:['ClassesController_createClass'],
  PricedMutation:['ClassesController_apply','ClassesController_createRequest','ClassesController_createOffer','ClassManagementController_cancelRequest','ClassManagementController_rejectRequest'],
  CreatedOffering:['ClassesController_createOffering'],PublishedOffering:['OfferingsController_publish'],
  ClassPostReportReceipt:['ClassPostReportsController_report'],
  OfferingReportReceipt:['OfferingReportsController_report'],
  SchedulingReceipt:['ClassesController_acceptApplication','ClassesController_acceptRequest','ClassesController_schedulingStatus'],
  OfferAcceptance:['ClassesController_acceptOffer'],
  RequestTuitionFunding:['ClassesController_fundPendingRequest'],
  RenewalProposal:['ClassesController_createRenewal','ClassesController_readRenewal','ClassesController_acceptRenewal','ClassesController_rejectRenewal'],
  RenewalProposals:['ClassesController_listRenewals'],
  ClassTermination:['ClassTerminationController_read','ClassTerminationController_request','ClassTerminationController_respond','ClassTerminationController_confirm'],
  ClassTerminationAudit:['ClassTerminationAuditController_audit'],
  VerifiedLegalTermination:['ClassTerminationAuditController_verifyLegal'],
  ClassPostModeration:['AdminRecordsController_classPostModeration','AdminRecordsController_decideClassPostModeration'],
  ClassPostModerationQueue:['AdminRecordsController_classPostModerationQueue'],
  OfferingModeration:['AdminRecordsController_offeringModeration','AdminRecordsController_decideOfferingModeration'],
  OfferingModerationQueue:['AdminRecordsController_offeringModerationQueue'],
  SchoolCatalogPage:['CatalogController_getSchools'],AdminSchoolCatalogPage:['AdminSchoolCatalogController_list'],
  AdminSchoolCatalogEntry:['AdminSchoolCatalogController_create','AdminSchoolCatalogController_update','AdminSchoolCatalogController_archive'],
  AdminEducationContentList:['AdminEducationContentController_list'],AdminEducationContent:['AdminEducationContentController_update'],
  UpdatedLessonMeetingUrl:['LessonsController_updateMeetingUrl'],
  LessonAbsenceNotices:['AbsenceNoticesController_list','AbsenceNoticesController_report','AbsenceNoticesController_respond'],
  WithdrawnLessonAbsenceNotice:['AbsenceNoticesController_withdraw'],ClassAbsenceResolution:['ClassAbsenceAdjudicationController_decide'],
  LessonMaterials:['LessonMaterialsController_list'],LessonMaterial:['LessonMaterialsController_upload'],
  HomeworkSubmission:['LessonMaterialsController_submitHomework','LessonMaterialsController_replaceHomework'],HomeworkSubmissionPage:['LessonMaterialsController_listHomework'],
  HomeworkSubmissionDeleted:['LessonMaterialsController_deleteHomework'],
  HomeworkGrade:['LessonMaterialsController_saveHomeworkGrade'],
  StateMutation:['LearnerClassCancellationController_cancel','ClassManagementController_rejectApplication','ClassManagementController_withdrawApplication','ClassManagementController_archive','OfferingsController_patch','InvitationLifecycleController_reject','InvitationLifecycleController_cancel','AdminUsersController_updateUserStatus','AdminReportsController_decide','SuperAdminController_lock','SuperAdminController_unlock'],
  Offering:['OfferingsController_detail'],ConversationStarted:['MessagingController_start'],InvitationCreated:['MessagingController_invite'],
  PrivateNotes:['LessonsController_notes'],PrivateNoteUpdated:['LessonsController_updateNotes'],
  EditedClass:['ClassManagementController_edit'],Applications:['ClassManagementController_applications','ClassManagementController_ownApplications'],Offerings:['ClassManagementController_ownOfferings'],
  Requests:['RequestsController_list'],Request:['RequestsController_detail'],Lessons:['LessonsController_list'],Lesson:['LessonsController_detail'],
  Wallet:['WalletController_getWallet'],WalletTransactions:['WalletController_getTransactions'],Notifications:['NotificationsController_list'],ReadNotification:['NotificationsController_markRead'],
  SavedTutors:['SavedTutorsController_list'],SavedOfferings:['SavedOfferingsController_list'],IdentityStart:['IdentityController_startVerification'],IdentityStatus:['IdentityController_getVerificationStatus'],
  IdentityChallenge:['IdentityController_getChallenge'],IdentityCapture:['IdentityController_faceStart'],
  IdentityDocumentCapture:['IdentityController_documentStart','IdentityController_documentTransportGrant'],
  IdentityCaptureComplete:['IdentityController_documentComplete','IdentityController_faceComplete'],IdentityDecision:['IdentityController_submitProviderEvidence'],
  IdentityNfcStart:['IdentityController_nfcStart'],IdentityNfcComplete:['IdentityController_nfcComplete'],
  IdentityReview:['AdminIdentityController_claimNext','AdminIdentityController_current'],IdentityReviewDecision:['AdminIdentityController_approve','AdminIdentityController_reject'],
  Conversations:['MessagingController_list'],Messages:['MessagingController_messages'],Message:['MessagingController_send'],Reviews:['ReviewsController_list','ReviewsController_own'],CreatedReview:['ReviewsController_create'],
  Health:['HealthController_check'],DatabaseHealth:['HealthController_checkDatabase'],Disciplines:['CatalogController_getDisciplines'],EducationLevels:['CatalogController_getEducationLevels'],SkillLevels:['CatalogController_getSkillLevels'],
};
const responseNames=new Map(Object.entries(groups).flatMap(([schema,operations])=>operations.map(operation=>[operation,schema])));
const avatarContentOperations=new Set(['AvatarsController_ownContent','AvatarsController_content']);
const credentialContentOperations=new Set(['TutorDocumentsController_content','CredentialReviewController_evidence','PublishedCredentialsController_content']);
const videoContentOperations=new Set(['TutorVideosController_access','TutorPublishedVideosController_access','TutorVideoReviewsController_access']);
const reviewAssignmentOperations=new Set(['CredentialReviewController_claim','CredentialReviewController_current',
  'TutorVideoReviewsController_claim','TutorVideoReviewsController_current']);
const privateMediaSchemas=new Set(['TutorCredential','PublishedTutorCredentials','CredentialReviewTask','CredentialReviewDecision',
  'TutorVideo','TutorVideos','TutorVideoIntent','TutorVideoRemoval','PublishedTutorVideos','TutorVideoReviewTask','TutorVideoReviewDecision']);
const noStoreHeader={schema:{...string,enum:['private, no-store']}};
const apiErrorContent={'application/json':{schema:{$ref:'#/components/schemas/ApiError'}}};

function mediaBytes(mimeTypes,description,headers) {
  return {description,headers,content:Object.fromEntries(mimeTypes.map(mime=>[mime,{schema:binaryFile}]))};
}

function addMediaContentContract(operation, operationId) {
  const inlineHeaders={'Cache-Control':noStoreHeader,'Content-Disposition':{schema:{...string,enum:['inline']}},
    'X-Content-Type-Options':{schema:{...string,enum:['nosniff']}},'Content-Length':{schema:{...integer,minimum:1}}};
  if(avatarContentOperations.has(operationId)){
    operation.responses['200']=mediaBytes(['image/png','image/jpeg'],'Verified avatar bytes for an authenticated caller',inlineHeaders);
    return;
  }
  if(operationId==='CredentialReviewController_evidence'||operationId==='TutorVideoReviewsController_access'){
    operation.parameters=(operation.parameters??[]).filter(p=>p.in!=='query'||p.name!=='leaseToken');
    operation.parameters.push({name:'leaseToken',in:'query',required:true,schema:uuid,description:'Active lease belonging to the assigned Admin'});
  }
  if(credentialContentOperations.has(operationId)){
    operation.responses['200']=mediaBytes(credentialMime.enum,'Verified certificate bytes under owner, publication or active review authorization',
      {...inlineHeaders,'Content-Security-Policy':{schema:{...string,enum:["default-src 'none'; sandbox"]}}});
    return;
  }
  operation.parameters=(operation.parameters??[]).filter(p=>p.in!=='header'||p.name.toLowerCase()!=='range');
  operation.parameters.push({name:'Range',in:'header',required:false,schema:{...string,example:'bytes=0-1023'},
    description:'Single byte range. Closed, open-ended and suffix ranges are supported.'});
  const headers={...inlineHeaders,'Accept-Ranges':{schema:{...string,enum:['bytes']}},ETag:{schema:string}};
  operation.responses['200']=mediaBytes(deliveryVideoMime.enum,'Complete authorized video',headers);
  operation.responses['206']=mediaBytes(deliveryVideoMime.enum,'Partial authorized video',
    {...headers,'Content-Range':{schema:{...string,example:'bytes 0-1023/4096'}}});
  operation.responses['416']={description:'VIDEO_RANGE_INVALID',
    headers:{'Content-Range':{schema:{...string,example:'bytes */4096'}}},content:apiErrorContent};
}

for(const item of [review,schemas.CreatedReview,schemas.AdminReviews.properties.data.items])item.properties.rating={...rating,type:'integer'};
export function addResponseContracts(document) {
  Object.assign(document.components.schemas,schemas);
  const missingContracts=new Set();
  const classInput=document.components.schemas.CreateClassDto?.properties;
  if(classInput?.studentDeclaration?.$ref)classInput.studentDeclaration={
    allOf:[classInput.studentDeclaration],
    description:'Actual student declaration for this post. Website supplies it. Older clients may use the saved account declaration.',
  };
  const legacyCategory=document.components.schemas.TutorDocumentUploadIntentDto?.properties?.documentType;
  if(legacyCategory)Object.assign(legacyCategory,{deprecated:true,default:'certificate',description:'Compatibility input only. All accepted legacy categories are stored and returned as certificate (Chứng chỉ tutor). Omit this field in new clients.'});
  document.components.schemas.StartIdentityDto=object({operationId:uuid,restart:boolean},['operationId']);
  for(const item of Object.values(document.paths))for(const method of ['get','post','put','patch','delete']) {
    const operation=item[method];if(!operation)continue;
    const operationId=operation.operationId.replace(/\[\d+\]$/,'');
    if(operationId==='SuperAdminController_updateSettings')operation.requestBody={required:true,content:{'application/json':{
      schema:object({platformFeeBps:{...integer,minimum:0,maximum:10000},revision:{...string,description:'Opaque revision from GET settings'},
        reason:{...string,minLength:10,maxLength:500}})}}};
    if(operationId==='SuperAdminController_audit'){
      const filters={page:{...integer,minimum:1,maximum:10000,default:1},limit:{...integer,minimum:1,maximum:50,default:20},
        actorId:uuid,actorRole:{...string,enum:['learner','tutor','admin','super_admin','system']},action:{...string,maxLength:100},
        entityType:{...string,maxLength:80},entityId:uuid,from:date,to:date};
      operation.parameters=[...(operation.parameters??[]).filter(p=>p.in!=='query'),
        ...Object.entries(filters).map(([name,schema])=>({name,in:'query',required:false,schema}))];
    }
    if(operationId==='AdminTutorRewardsController_decide')operation.requestBody={required:true,content:{'application/json':{
      schema:object({operationId:uuid,state:rewardDecisionState,reason:{...string,minLength:1,maxLength:2000},evidence:{...string,minLength:1,maxLength:250}})}}};
    if(['LessonMaterialsController_submitHomework','LessonMaterialsController_replaceHomework','LessonMaterialsController_deleteHomework'].includes(operationId)){
      operation.responses['409']={description:'HOMEWORK_SUBMISSION_CLOSED when Storage has not saved the file before its deadline. A closed lesson may also reject the submission.',
        content:{'application/json':{schema:{$ref:'#/components/schemas/ApiError'}}}};
    }
    const classLifecycleRequest=classLifecycleRequests.get(operationId);
    const requestContentType=multipartOperations.has(operationId)?'multipart/form-data':'application/json';
    if(classLifecycleRequest)operation.requestBody={required:true,content:{[requestContentType]:{
      schema:{$ref:`#/components/schemas/${classLifecycleRequest}`},
    }}};
    if(operationId==='AuthOnboardingController_activate'){
      delete operation.requestBody;
      operation.description=[operation.description,'Requires an onboarding App Session. Activates only the bound role after verifying current requirements and revokes its onboarding sessions. Reload role policies and retry if requirements changed.'].filter(Boolean).join('\n\n');
    }
    if(operationId==='AuthRealtimeController_stream'){
      operation.description=[operation.description,'Business App Session only. SSE emits ready or notifications.changed with an empty JSON object. Consumers reload notifications through the owner API. The service rechecks the session every five seconds and limits streams to five minutes.'].filter(Boolean).join('\n\n');
      operation.responses['200']={description:'Account-scoped change signal',headers:{'Cache-Control':{schema:{...string,enum:['private, no-store']}}},
        content:{'text/event-stream':{schema:string}}};
      continue;
    }
    if(/^(?:Admin)?PostSettlementSupportController_/.test(operationId)){
      const description='Separate support and legal intake for a class with posted settlement. This channel preserves internal appeal status and the posted Ledger.';
      const scope=operationId.endsWith('_proposeLegal')?'An Admin proposes a verified decision anchored to evidence on the same case.':
        operationId.endsWith('_reviewLegal')?'Another Admin with a distinct Auth subject reviews the instruction. An approved transfer appends a Ledger entry pair.':
        operationId.startsWith('Admin')?'Admin read access to the support queue.':'The owning Learner or Tutor can use a business or limited session.';
      if(!operation.description?.includes(description))operation.description=[operation.description,description,scope].filter(Boolean).join('\n\n');
      operation.parameters=(operation.parameters??[]).map(parameter=>{
        if(parameter.in==='path')return {...parameter,schema:uuid};
        if(parameter.in==='query'&&['page','limit','order'].includes(parameter.name))return {...parameter,required:false};
        return parameter;
      });
      if(operationId==='PostSettlementSupportController_append'){
        operation.parameters=operation.parameters.filter(p=>p.in!=='query'||p.name!=='operationId');
        operation.parameters.push({name:'operationId',in:'query',required:true,schema:supportOperationId});
        operation.requestBody.content['multipart/form-data'].encoding={file:{contentType:'image/png'}};
      }
      if(operationId.endsWith('_download')){
        operation.responses['200']={description:'Private PNG attachment, streamed to the authorized caller',headers:{
          'Cache-Control':{schema:{...string,example:'private, no-store'}},
          'Content-Disposition':{schema:{...string,example:'attachment; filename="evidence.png"'}},
          'X-Content-Type-Options':{schema:{...string,enum:['nosniff']}},
        },content:{'image/png':{schema:binaryFile}}};
        continue;
      }
    }
    if(/^(?:IdentityController|AdminIdentityController)_/.test(operationId))
      operation.responses['422']={description:'Required server-verified evidence is invalid; never a score mismatch fallback',content:{'application/json':{schema:{$ref:'#/components/schemas/ApiError'}}}};
    if(['AdminIdentityController_legacyRead','AdminIdentityController_legacyDecision','IdentityController_submitVerification'].includes(operationId)){
      for(const status of Object.keys(operation.responses))if(/^2\d\d$/.test(status))delete operation.responses[status];
      operation.description='Retired arbitrary verification route. Use server-verified evidence and the current blind review assignment.';
    }
    if(operation.operationId==='AdminIdentityController_evidence'){
      operation.responses['200']={description:'Assigned private evidence; lease is checked again after decrypting; no-store',
        content:{'image/png':{schema:{type:'string',format:'binary'}},'image/jpeg':{schema:{type:'string',format:'binary'}}}};
      continue;
    }
    if(avatarContentOperations.has(operationId)||credentialContentOperations.has(operationId)||videoContentOperations.has(operationId)){
      addMediaContentContract(operation,operationId);
      continue;
    }
    if(operationId==='TutorVideosController_confirm'){
      operation.responses['422']={description:'VIDEO_CONTENT_INVALID: the uploaded video did not pass content validation',content:apiErrorContent};
      operation.responses['503']={description:'Video processing is pending or unavailable. Retry a pending confirmation with the same operationId.',
        headers:{'Retry-After':{schema:{...integer,minimum:1},description:'Present when processing is pending'}},content:apiErrorContent};
    }
    if(['LessonMaterialsController_download','LessonMaterialsController_downloadHomework'].includes(operationId)){
      operation.responses['200']={description:'Private file attachment for an authorized class participant',
        content:{'application/octet-stream':{schema:binaryFile}}};
      continue;
    }
    if(/^EkycFaceGatewayController_/.test(operation.operationId)){
      for(const status of Object.keys(operation.responses))if(/^2\d\d$/.test(status))delete operation.responses[status];
      operation.description='BLOCKED: private Face SDK upload protocol lacks a verified pre-upload ownership contract. Returns 503 KYC_SDK_PROTOCOL_UNVERIFIED; no provider mutation is forwarded.';
      continue;
    }
    for(const [status,response] of Object.entries(operation.responses))if(/^2\d\d$/.test(status)) {
      if(status==='204'){delete response.content;response.description='No response body';continue;}
      if(/^(?:Auth(?:Lifecycle)?Controller|SupabaseSmsHookController)_/.test(operationId)&&response.content?.['application/json']?.schema){response.description='Auth V5 source-contract response';continue;}
      const schema=responseNames.get(operationId);
      if(!schema&&operation.operationId!=='AppController_getHello'){
        missingContracts.add(operation.operationId);
        continue;
      }
      response.description=reviewAssignmentOperations.has(operationId)
        ? 'Assigned review task. If no task is available for this Admin, the response body is empty.'
        : 'Successful source-contract response';
      if(privateMediaSchemas.has(schema))response.headers={...response.headers,'Cache-Control':noStoreHeader};
      const base={$ref:`#/components/schemas/${schema}`};
      const realTopup=operationId==='PaymentsController_list'?'PaymentTopups':
        /^PaymentsController_(create|detail|process)$/.test(operationId)?'PaymentTopup':undefined;
      const contract=realTopup?{anyOf:[base,{$ref:`#/components/schemas/${realTopup}`}]}:base;
      response.content={[schema?'application/json':'text/html']:{schema:schema?contract:string}};
    }
  }
  if(missingContracts.size)throw new Error(`Missing success response contracts: ${[...missingContracts].join(', ')}`);
}
