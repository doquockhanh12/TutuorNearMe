import { readFileSync } from 'node:fs';

// Only explicitly selected public/owner fields are described; never export whole ORM models.
const source=readFileSync(new URL('../prisma/schema.prisma',import.meta.url),'utf8');
const models=new Map([...source.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map(match=>[match[1],match[2]]));
const string={type:'string'},integer={type:'integer'},boolean={type:'boolean'},uuid={type:'string',format:'uuid'},date={type:'string',format:'date-time'};
const decimal={type:'string',pattern:'^-?[0-9]+$',description:'Exact decimal string; never a floating-point amount'};
const array=items=>({type:'array',items});
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const nullable=schema=>({...schema,nullable:true});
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
tutorDetail.properties.users_tutor_profiles_user_idTousers=object({id:uuid,display_name:display.properties.display_name});
const ownTutor=row('tutor_profiles','id,user_id,public_slug,university,major,bio,teaching_approach,experience_months,currency,session_minutes,availability_revision,moderation_status,submitted_at,approved_at,rejected_at,rejection_reason,created_at,updated_at,base_address_id,max_travel_distance_meters',{
  user_addresses:nullable(address),users_tutor_profiles_user_idTousers:display,tutor_formats:formats,tutor_subjects:subjects,tutor_levels:levels});
const learner=row('public_users','id,display_name,email,phone_e164,role,status,timezone,default_address_id',{
  learner_profiles:nullable(object({account_type:string})),user_addresses:array(address)});
const ownUser=object({...learner.properties,...row('public_users','username,full_name,email_verified_at,phone_verified_at,created_at,updated_at').properties});
const classListing=row('class_posts','id,title,learning_goal,discipline_id,format,session_minutes,status,moderation_status,created_at,expires_at',{
  disciplines:name,
  class_post_education_levels:levels,
  class_post_schedule_slots:array(row('class_post_schedule_slots','starts_at,ends_at')),feePerSessionMinor:decimal,currency:string});
classListing.properties.availabilityWarnings=array(warning);
classListing.properties.request_id=nullable(uuid);
const application=row('class_applications','id,class_post_id,tutor_id,offering_id,cover_note,status,submitted_at,selected_at,withdrawn_at,proposed_fee_minor,currency',{
  classPost:nullable(classListing),
  tutor_profiles:row('tutor_profiles','public_slug,university,major,experience_months',{users_tutor_profiles_user_idTousers:display})});
const request=row('tutoring_requests','id,learner_id,tutor_id,discipline_id,offering_id,goal,source_type,fee_per_session_minor,currency,status,created_at,updated_at,accepted_at,rejected_at,cancelled_at',{
  disciplines:name,users:display,tutor_profiles:object({users_tutor_profiles_user_idTousers:display}),
  request_schedule_slots:array(row('request_schedule_slots','id,starts_at,ends_at,status')),request_subjects:subjects,request_levels:levels,request_formats:formats});
const requestFunding=object({requestId:uuid,fundingStatus:{type:'string',enum:['unfunded','reserved','bound','refunded','expired']},
  amountMinor:decimal,currency:{type:'string',enum:['VND']},sessionCount:integer,expiresAt:nullable(date)});
request.properties.funding=requestFunding;
request.required.push('funding');
request.properties.availabilityWarnings=array(warning);
request.properties.completed=boolean;
const lesson=row('lessons','id,request_id,tutor_id,learner_id,discipline_id,subject_id,education_level_id,education_level_ids_snapshot,learning_title_snapshot,starts_at,ends_at,format,address_snapshot,meeting_url,fee_per_session_minor,currency,status,completed_at,created_at,updated_at',{
  users:display,tutor_profiles:object({users_tutor_profiles_user_idTousers:display}),disciplines:name,subjects:nullable(name),education_levels:nullable(name)});
const slot=row('tutor_availability_slots','id,starts_at,ends_at,status,session_minutes_snapshot,invalidated_at,invalidated_reason');
const availableSlot=row('tutor_availability_slots','id,starts_at,ends_at,session_minutes_snapshot');
const review=row('lesson_reviews','id,rating,comment,created_at');
const identitySession=object({verificationId:uuid,provider:string,status:string,currentStep:string,expiresAt:date});
const subjectIncome=object({subject:nullable(string),total:decimal,lessonCount:integer});
const incomeMonth=object({key:string,month:integer,year:integer,total:decimal,lessonCount:integer,bySubject:array(subjectIncome),topSubject:nullable(subjectIncome)});
const incomeSummary=object({currentMonth:incomeMonth,months:array(incomeMonth)});
incomeSummary.properties.stats=object({activeLessons:integer,completedLessons:integer,eligibleLessons:integer,pendingCount:integer,completionRate:nullable(integer)});
const schemas={
  CsrfToken:object({csrfToken:string}),AuthUser:object({user}),AuthSession:object({user,csrfToken:string}),
  Registration:object({user,identityVerificationRequired:boolean}),ForgotAccepted:object({message:string}),
  LogoutAll:object({localRevocation:string,operationId:uuid,generation:decimal,upstreamRevocation:object({status:string,reason:string})}),
  UserProfile:ownUser,LearnerProfile:learner,TutorProfile:ownTutor,
  TutorProfileUpdate:object({displayName:string,...row('tutor_profiles','university,major,bio,teaching_approach,experience_months,session_minutes,max_travel_distance_meters').properties,
    formats:array(string),educationLevelIds:array(uuid),dateOfBirth:nullable({type:'string',format:'date'}),address:nullable(object({id:uuid,addressLine:string})),
    identityCorrection:nullable(object({id:uuid,status:string}))},['dateOfBirth','address','identityCorrection']),
  SubjectCreated:object({subjectId:uuid,subjectName:string,createdAt:date}),Subject:object({subjectId:uuid,subjectName:string}),
  TutorAvailability:object({availability_revision:decimal,slots:array(slot)}),DiscoveryAvailability:object({slots:array(availableSlot)}),
  TutorDiscovery:page(tutorList),TutorDetail:tutorDetail,Classes:page(classListing),Class:classListing,
  CreatedClass:{oneOf:[priced,object({...priced.properties,moderation_status:string})]},PricedMutation:priced,
  StateMutation:object({id:uuid,status:string}),EditedClass:row('class_posts','id,title,learning_goal,status,moderation_status'),
  Applications:page(application),Offerings:page(ownedOffering),Offering:ownedOffering,RequestTuitionFunding:requestFunding,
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
  IdentityStart:{oneOf:[object({...identitySession.properties,resumed:boolean}),object({status:{type:'string',enum:['verified']},verificationId:nullable(uuid),currentStep:nullable(string),verifiedAt:nullable(date),resumed:boolean})]},
  IdentityStatus:object({status:string,verifiedAt:nullable(date),session:nullable(identitySession)}),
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
  AdminFinance:object({balances:array(object({account_type:string,currency:string,balance_minor:decimal})),
    reconciliation:object({unbalanced_posted:integer,empty_posted:integer}),source:string,moneyMutations:string}),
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
const tutorEarnings=object({currency:string,settledEarningsMinor:decimal,payoutPendingMinor:decimal,paidEarningsMinor:decimal,
  withdrawableEarningsMinor:decimal,awaitingConfirmationMinor:decimal,disputedMinor:decimal,unattributedBalanceMinor:decimal,source:string,sandbox:boolean});
const completionEvidence=object({id:uuid,status:string,sha256:nullable(string),size_bytes:nullable(integer),mime_type:nullable(string),uploaded_at:nullable(date),purpose:string});
const assessment=object({decision:string,assessment:string,rating:nullable(integer),created_at:date});
const dispute=object({id:uuid,lesson_id:uuid,status:string,reason:string,created_at:date});
const decision=object({outcome:string,reason:string,created_at:date});
Object.assign(schemas,{
 TutorEarnings:object({...tutorEarnings.properties,...page(object({id:uuid,lesson_id:uuid,amount_minor:decimal,created_at:date,lesson_starts_at:date,subject:nullable(string),confirmation_status:string})).properties}),
 LessonWorkflow:object({lessonId:uuid,status:nullable(string),evidenceId:nullable(uuid),evidenceStatus:nullable(string),disputeId:nullable(uuid)}),
 LessonCompletion:object({lessonId:uuid,status:string,report:nullable(string),submittedAt:nullable(date),evidence:array(completionEvidence),assessment:nullable(assessment),
  dispute:nullable(object({id:uuid,status:string,reason:string,created_at:date,decision:nullable(decision)})),escrow:nullable(object({id:uuid,status:string,amount_minor:decimal}))}),
 SignedLessonEvidence:object({id:uuid,url:string,expiresIn:integer}),LessonDisputes:page(dispute),
});
schemas.Wallet.properties.sandbox=nullable(object({held:decimal,reservationHeld:decimal,payoutPending:decimal,incoming:decimal,earnings:nullable(tutorEarnings),enabled:boolean,provider:string,warning:string}));
const groups={
  LessonWorkflow:['LessonsController_complete','CompletionController_intent','CompletionController_upload','CompletionController_submit','CompletionController_review','CompletionController_dispute','CompletionController_response','FinanceDisputesController_resolve'],
  LessonCompletion:['CompletionController_completion','CompletionController_disputes','FinanceDisputesController_detail'],
  SignedLessonEvidence:['CompletionController_evidence','FinanceDisputesController_evidence'],
  LessonDisputes:['FinanceDisputesController_list'],TutorEarnings:['WalletController_earnings'],
  SandboxOperation:['PaymentsController_create','PaymentsController_detail','PaymentsController_process','PaymentsController_refund','PayoutRequestsController_create','PayoutRequestsController_cancel','WalletEscrowsController_hold','WalletEscrowsController_settle'],
  SandboxOperations:['PaymentsController_list','PayoutRequestsController_list','WalletEscrowsController_list'],
  ProviderAcknowledgement:['PaymentsController_webhook'],WalletTransaction:['WalletController_transaction'],
  AdminDashboard:['AdminDashboardController_getDashboard'],AdminUsers:['AdminUsersController_getUsers'],AdminUser:['AdminUsersController_getUserDetails'],
  AdminHistory:['AdminUsersController_history','AdminTutorsController_history','AdminIdentityController_history','AdminReportsController_history','AdminRecordsController_audit'],
  AdminTutors:['AdminTutorsController_list'],AdminTutor:['AdminTutorsController_detail'],AdminTutorDecision:['AdminTutorsController_decide'],
  AdminIdentities:['AdminIdentityController_list'],AdminIdentity:['AdminIdentityController_detail'],AdminIdentityDecision:['AdminIdentityController_reject'],
  AdminReports:['AdminReportsController_list'],AdminReport:['AdminReportsController_detail'],
  AdminFinance:['AdminFinanceController_summary'],AdminTransactions:['AdminFinanceController_transactions'],AdminTransaction:['AdminFinanceController_transaction'],
  AdminEntries:['AdminFinanceController_entries'],AdminEscrows:['AdminFinanceController_escrows'],AdminPayouts:['AdminFinanceController_payouts'],
  AdminClasses:['AdminRecordsController_classes'],AdminReviews:['AdminRecordsController_reviews'],AdminAppeals:['AdminRecordsController_appeals'],
  SuperAdmins:['SuperAdminController_list'],CreatedAdmin:['SuperAdminController_create'],
  CsrfToken:['AuthController_getAnonymousCsrf','AuthController_getRegistrationCsrf','AuthController_getSessionCsrf'],
  AuthUser:['AuthController_getMe'],AuthSession:['AuthController_login','AuthController_refresh'],LogoutAll:['AuthController_logoutAll'],ForgotAccepted:['AuthLifecycleController_forgot'],
  Registration:['ProvisioningController_registerLearner','ProvisioningController_registerTutor'],UserProfile:['UsersController_getProfile'],
  LearnerProfile:['LearnersController_getOwnProfile','LearnersController_updateOwnProfile'],TutorProfile:['TutorsController_getProfile'],TutorProfileUpdate:['TutorsController_updateOwnProfile'],
  SubjectCreated:['TutorsController_createOwnSubject'],Subject:['TutorsController_patchOwnSubject'],TutorAvailability:['TutorsController_getOwnAvailability','TutorsController_updateOwnAvailability'],
  DiscoveryAvailability:['TutorDiscoveryController_availability'],TutorDiscovery:['TutorDiscoveryController_list'],TutorDetail:['TutorDiscoveryController_detail'],
  Classes:['ClassesReadController_list'],Class:['ClassesReadController_detail'],CreatedClass:['ClassesController_createClass'],
  PricedMutation:['ClassesController_createOffering','ClassesController_apply','ClassesController_createRequest','ClassesController_acceptApplication','ClassesController_acceptRequest','ClassesController_createOffer','ClassesController_acceptOffer','ClassManagementController_cancelRequest','ClassManagementController_rejectRequest'],
  RequestTuitionFunding:['ClassesController_fundPendingRequest'],
  StateMutation:['LearnerClassCancellationController_cancel','ClassManagementController_rejectApplication','ClassManagementController_withdrawApplication','ClassManagementController_archive','OfferingsController_publish','OfferingsController_patch','InvitationLifecycleController_reject','InvitationLifecycleController_cancel','AdminUsersController_updateUserStatus','AdminReportsController_decide','SuperAdminController_lock','SuperAdminController_unlock'],
  Offering:['OfferingsController_detail'],ConversationStarted:['MessagingController_start'],InvitationCreated:['MessagingController_invite'],
  PrivateNotes:['LessonsController_notes'],PrivateNoteUpdated:['LessonsController_updateNotes'],
  EditedClass:['ClassManagementController_edit'],Applications:['ClassManagementController_applications','ClassManagementController_ownApplications'],Offerings:['ClassManagementController_ownOfferings'],
  Requests:['RequestsController_list'],Request:['RequestsController_detail'],Lessons:['LessonsController_list'],Lesson:['LessonsController_detail'],
  Wallet:['WalletController_getWallet'],WalletTransactions:['WalletController_getTransactions'],Notifications:['NotificationsController_list'],ReadNotification:['NotificationsController_markRead'],
  SavedTutors:['SavedTutorsController_list'],IdentityStart:['IdentityController_startVerification'],IdentityStatus:['IdentityController_getVerificationStatus'],
  Conversations:['MessagingController_list'],Messages:['MessagingController_messages'],Message:['MessagingController_send'],Reviews:['ReviewsController_list','ReviewsController_own'],CreatedReview:['ReviewsController_create'],
  Health:['HealthController_check'],DatabaseHealth:['HealthController_checkDatabase'],Disciplines:['CatalogController_getDisciplines'],EducationLevels:['CatalogController_getEducationLevels'],SkillLevels:['CatalogController_getSkillLevels'],
};
const responseNames=new Map(Object.entries(groups).flatMap(([schema,operations])=>operations.map(operation=>[operation,schema])));
export function addResponseContracts(document) {
  Object.assign(document.components.schemas,schemas);
  document.components.schemas.StartIdentityDto=object({operationId:uuid});
  for(const item of Object.values(document.paths))for(const method of ['get','post','put','patch','delete']) {
    const operation=item[method];if(!operation)continue;
    if(operation.operationId==='AdminIdentityController_approve'){
      for(const status of Object.keys(operation.responses))if(/^2\d\d$/.test(status))delete operation.responses[status];
      operation.description='BLOCKED: trusted provider evidence and reviewer policy required; no identity status is changed.';
    }
    for(const [status,response] of Object.entries(operation.responses))if(/^2\d\d$/.test(status)) {
      if(status==='204'){delete response.content;response.description='No response body';continue;}
      const schema=responseNames.get(operation.operationId);
      if(!schema&&operation.operationId!=='AppController_getHello')throw new Error(`Missing success response contract ${operation.operationId}`);
      response.description='Successful source-contract response';
      response.content={[schema?'application/json':'text/html']:{schema:schema?{$ref:`#/components/schemas/${schema}`}:{type:'string'}}};
    }
  }
}
