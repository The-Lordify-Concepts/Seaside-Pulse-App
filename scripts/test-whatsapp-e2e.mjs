/**
 * End-to-end check of WhatsApp alerts and phone sign-in against a pretend Meta server.
 * Run:  npm run test:e2e   (starts its own API on port 3090; touches no real data)
 */
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { startServer } from './test-server.mjs';
const calls=[];
const DATA=path.join(os.tmpdir(),'pulse-e2e-data');
const mock=http.createServer((req,res)=>{let b='';req.on('data',d=>b+=d);req.on('end',()=>{
  calls.push({url:req.url,auth:req.headers.authorization,body:JSON.parse(b||'{}')});
  const to=calls[calls.length-1].body.to;
  if(to==='2348099999999'){res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify({error:{code:131026,message:'Message undeliverable'}}));return;}
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({messages:[{id:'wamid.'+calls.length}]}));});});
await new Promise(r=>mock.listen(4010,r));
const env={...process.env,PORT:'3090',DATA_DIR:DATA,NODE_ENV:'development',WHATSAPP_TOKEN:'tok_test_123',WHATSAPP_PHONE_NUMBER_ID:'555000111',WHATSAPP_API_BASE:'http://localhost:4010',NOTIFY_QUIET_HOURS:'off',OUTBOX_INTERVAL_MS:'700',APP_URL:'https://pulse.example',PULSE_SESSION_SECRET:'e2e-secret-e2e-secret'};
delete env.DATABASE_URL;
fs.rmSync(DATA,{recursive:true,force:true});
const srv=await startServer(env);
const B='http://localhost:3090';let pass=0,fail=0;
const t=(name,cond,extra='')=>{console.log((cond?'PASS ':'FAIL ')+name+(cond?'':'  '+extra));cond?pass++:fail++;};
const J=async(p,o={})=>{const r=await fetch(B+p,o);let b=null;try{b=await r.json()}catch{}return {s:r.status,b}};
const post=(p,body,tok)=>J(p,{method:'POST',headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:JSON.stringify(body)});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const demo=async id=>(await post('/api/auth/demo',{userId:id})).b.token;
try{
 const ta=await demo('user-admin-shaw'),tr=await demo('user-teacher-reed');
 t('methods endpoint says phone sign-in is available',(await J('/api/auth/methods')).b.phone===true);
 // admin adds a phone-only parent with consent
 const add=await post('/api/pulse/action',{action:'addParent',args:{name:'Ngozi Bennett',familyId:'fam-bennett',phone:'0803 123 4567',whatsappConsent:true,createAccount:true}},ta);
 t('admin adds phone-only parent',add.b.ok===true,JSON.stringify(add.b.message));
 const acc=add.b.state.accounts.find(a=>a.name==='Ngozi Bennett');
 t('phone stored in international format',acc?.phone==='+2348031234567',acc?.phone);
 t('office consent recorded',acc?.whatsappOptIn===true&&acc?.whatsappOptInSource==='office');
 t('duplicate phone refused',(await post('/api/pulse/action',{action:'setContact',args:{userId:'user-teacher-reed',phone:'08031234567'}},ta)).b.ok===false);
 t('teacher cannot set contacts',(await post('/api/pulse/action',{action:'setContact',args:{userId:acc.id,phone:'08031230000'}},tr)).b.ok===false);
 t('bad phone refused',(await post('/api/pulse/action',{action:'setContact',args:{userId:acc.id,phone:'12345'}},ta)).b.ok===false);
 // alerts: teacher awards points
 calls.length=0;
 const aw=await post('/api/pulse/action',{action:'awardPoints',args:{familyId:'fam-bennett',studentId:'stu-leo',categoryId:'assignments',title:'Great homework',points:5}},tr);
 t('award succeeded',aw.b.ok===true,aw.b.message);
 await sleep(2500);
 const pts=calls.find(c=>c.body.template?.name==='pulse_points_update');
 t('points alert sent to consenting parent',!!pts);
 t('alert goes to the right number (no + sign)',pts?.body.to==='2348031234567',pts?.body.to);
 t('alert uses the access token',pts?.auth==='Bearer tok_test_123');
 t('alert text carries child first name, points and reason',JSON.stringify(pts?.body.template.components[0].parameters.map(p=>p.text))===JSON.stringify(['Ngozi','Leo','5','Great homework','https://pulse.example']),JSON.stringify(pts?.body.template.components[0].parameters));
 t('original parent (no phone) gets nothing',calls.filter(c=>c.body.template?.name==='pulse_points_update').length===1);
 // message needing confirmation
 calls.length=0;
 await post('/api/pulse/action',{action:'sendMessage',args:{targetAudience:'family',recipientFamilyId:'fam-bennett',title:'Open Day Friday',body:'Please confirm',requiresAcknowledgement:true,channels:['app','whatsapp'],priority:'important'}},ta);
 await sleep(2500);
 const cf=calls.find(c=>c.body.template?.name==='pulse_confirm_request');
 t('confirmation request sent',!!cf&&cf.body.template.components[0].parameters[1].text==='Open Day Friday');
 // a teacher's assignment, and a written message from the office
 calls.length=0;
 t('a teacher cannot send a free message',(await post('/api/pulse/action',{action:'sendMessage',args:{targetAudience:'class',targetFilter:'5A',title:'x',body:'y'}},tr)).b.ok!==true);
 const hw=await post('/api/pulse/action',{action:'sendAssignment',args:{className:'5A',subject:'Maths',title:'Page 24',details:'Questions 1 to 10'}},tr);
 await sleep(2500);
 const hwc=calls.filter(c=>c.body.template?.name==='pulse_assignment');
 t('assignment forwarded once to the parent on WhatsApp',hw.b.ok===true&&hwc.length===1&&hwc[0].body.template.components[0].parameters.map(p=>p.text).slice(0,4).join('|')==='Ngozi|5A|Maths: Page 24|Questions 1 to 10',JSON.stringify(hwc[0]?.body.template.components[0].parameters));
 calls.length=0;
 await post('/api/pulse/action',{action:'sendMessage',args:{targetAudience:'section',targetFilter:'Grade School',title:'Sports day',body:'Starts at 9 am.',channels:['app','whatsapp']}},ta);
 await sleep(2500);
 const dm=calls.filter(c=>c.body.template?.name==='pulse_school_message');
 t('a section message carries its text to WhatsApp',dm.length===1&&dm[0].body.template.components[0].parameters[2].text==='Sports day. Starts at 9 am.',JSON.stringify(dm[0]?.body.template.components[0].parameters));
 // app-only message is not sent
 calls.length=0;
 await post('/api/pulse/action',{action:'sendMessage',args:{targetAudience:'family',recipientFamilyId:'fam-bennett',title:'App only note',body:'x',channels:['app']}},ta);
 await sleep(2000);
 t('app-only message sends no WhatsApp',calls.length===0);
 // sign in by phone
 calls.length=0;
 const unknown=await post('/api/auth/phone/request',{phone:'0809 000 1111'});
 await sleep(500);
 t('unknown number looks identical and sends nothing',unknown.s===200&&unknown.b.ok===true&&calls.length===0);
 const rq=await post('/api/auth/phone/request',{phone:'+234 803 123 4567'});
 await sleep(500);
 const otp=calls.find(c=>c.body.template?.name==='pulse_login_code');
 const code=otp?.body.template.components[0].parameters[0].text;
 t('code sent as authentication template with copy button',!!otp&&otp.body.template.components[1].type==='button'&&/^\d{6}$/.test(code));
 t('code is not returned to the browser when WhatsApp is live',rq.b.devCode===undefined);
 t('wrong code refused',(await post('/api/auth/phone/verify',{phone:'08031234567',code:'000000'})).s===401);
 const ok=await post('/api/auth/phone/verify',{phone:'08031234567',code});
 t('right code signs in',ok.s===200&&!!ok.b.token&&ok.b.user.name==='Ngozi Bennett'&&!ok.b.user.passwordHash);
 t('signed-in parent reaches only their family',(await J('/api/pulse/bootstrap',{headers:{authorization:'Bearer '+ok.b.token}})).b.families.length===1);
 t('code works only once',(await post('/api/auth/phone/verify',{phone:'08031234567',code})).s===401);
 t('phone-only account is not forced to change a password',ok.b.user.mustChangePassword!==true,String(ok.b.user.mustChangePassword));
 // brute force: 5 wrong guesses kill the code
 calls.length=0;await post('/api/auth/phone/request',{phone:'08031234567'});await sleep(400);
 const code2=calls.find(c=>c.body.template?.name==='pulse_login_code').body.template.components[0].parameters[0].text;
 for(let i=0;i<5;i++)await post('/api/auth/phone/verify',{phone:'08031234567',code:code2==='111111'?'222222':'111111'});
 t('after 5 wrong guesses even the right code is refused',(await post('/api/auth/phone/verify',{phone:'08031234567',code:code2})).s===401);
 // per-number request limit (3 per 15 min; we have made 2 so far)
 calls.length=0;for(let i=0;i<4;i++)await post('/api/auth/phone/request',{phone:'08031234567'});await sleep(600);
 t('no more than 3 codes per 15 minutes (1 already sent, so 2 more allowed out of 4 tries)',calls.filter(c=>c.body.template?.name==='pulse_login_code').length===2,String(calls.length));
 // administrators cannot use phone sign-in
 await post('/api/pulse/action',{action:'setContact',args:{userId:'user-admin-shaw',phone:'08055550000',whatsappConsent:false}},ta);
 calls.length=0;await post('/api/auth/phone/request',{phone:'08055550000'});await sleep(400);
 t('administrator numbers never receive sign-in codes',calls.length===0);
 // office password reset
 const pt0=ok.b.token;
 const rs=await post('/api/pulse/action',{action:'resetPassword',args:{userId:acc.id}},ta);
 const cred=rs.b.credentials?.[0];
 t('office reset returns a one-time temporary password',rs.b.ok===true&&!!cred?.tempPassword&&cred.tempPassword.length>=12,JSON.stringify(rs.b.message));
 t('temporary password is not stored in the clear',!fs.readFileSync(path.join(DATA,'pulse-db.json'),'utf8').includes(cred.tempPassword));
 t('reset signs the person out everywhere',(await J('/api/pulse/bootstrap',{headers:{authorization:'Bearer '+pt0}})).s===401);
 const em=await post('/api/auth/login',{email:'p2348031234567@phone.pulse.invalid',password:cred.tempPassword});
 t('temporary password works and forces a new one',em.s===200&&em.b.user.mustChangePassword===true,JSON.stringify(em.b).slice(0,120));
 t('a teacher cannot reset passwords',(await post('/api/pulse/action',{action:'resetPassword',args:{userId:acc.id}},tr)).b.ok===false);
 t('admin cannot reset their own password this way',(await post('/api/pulse/action',{action:'resetPassword',args:{userId:'user-admin-shaw'}},ta)).b.ok===false);
 const pt=(await post('/api/auth/login',{email:'p2348031234567@phone.pulse.invalid',password:cred.tempPassword})).b.token;
 // opt out
 const off=await post('/api/pulse/action',{action:'setNotificationPrefs',args:{whatsapp:false}},pt);
 t('parent can turn alerts off',off.b.ok===true);
 calls.length=0;
 await post('/api/pulse/action',{action:'awardPoints',args:{familyId:'fam-bennett',studentId:'stu-leo',categoryId:'assignments',title:'Another',points:3}},tr);
 await sleep(2000);
 t('no alert after opting out',calls.filter(c=>c.body.template?.name==='pulse_points_update').length===0);
 // undeliverable number is recorded as failed, not retried forever
 await post('/api/pulse/action',{action:'setContact',args:{userId:acc.id,phone:'08099999999',whatsappConsent:true}},ta);
 await post('/api/pulse/action',{action:'awardPoints',args:{familyId:'fam-bennett',studentId:'stu-leo',categoryId:'assignments',title:'Bad number',points:2}},tr);
 await sleep(2500);
 const ob=await J('/api/notifications/outbox',{headers:{authorization:'Bearer '+ta}});
 const failed=ob.b.items.find(i=>i.status==='failed');
 t('undeliverable number shows as failed with the reason',!!failed&&/131026/.test(failed.error),JSON.stringify(failed));
 t('outbox hides full phone numbers',ob.b.items.every(i=>/\*\*\*/.test(i.to)),ob.b.items[0]?.to);
 t('outbox is admin only',(await J('/api/notifications/outbox',{headers:{authorization:'Bearer '+tr}})).s===403);
 t('sign-in code never stored in plain text',!fs.readFileSync(path.join(DATA,'pulse-db.json'),'utf8').includes(code));
}catch(e){console.log('TEST ERROR',e);fail++}
console.log(`\n${pass} passed, ${fail} failed`);
srv.stop();mock.close();process.exit(fail?1:0);
