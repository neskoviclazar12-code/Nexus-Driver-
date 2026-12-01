import { createHash } from 'node:crypto';
const INBOX = 'info@nexusdrivers.com';
const EMAIL = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;
const FIELDS = {
  driver_application: ['name','email','phone','zip','cdl_class','experience','team','position','trailer','home_time','weekly_miles','notes','call_consent','sms_consent','terms'],
  driver_referral: ['d_name','d_phone','d_email','r_name','r_phone','perm','cdl_file_name','cdl_file_type'],
  carrier_inquiry: ['company','contact_name','mc_number','dot_number','email','phone','drivers_needed','trailer','positions','notes'],
  general_message: ['name','email','phone','role','message','call_consent','sms_consent'],
  call_request: ['company','dot_number','mc_number','fmcsa_location','fmcsa_power_units','fmcsa_status','fleet_size','pay_type','cpm_rate','gross_rate','trailers','escrow','truck_year','positions','drivers_needed','call_date','call_time','timezone','contact_name','phone','email','notes','call_consent','sms_consent'],
};
const REQUIRED = {
  driver_application: ['name','email','phone','zip','cdl_class','experience','terms'],
  driver_referral: ['d_name','d_phone','r_name','r_phone','perm'],
  carrier_inquiry: ['company','contact_name','dot_number','email','phone','drivers_needed','trailer'],
  general_message: ['name','email','role','message'],
  call_request: ['company','dot_number','fleet_size','pay_type','trailers','escrow','truck_year','positions','drivers_needed','call_date','call_time','timezone','contact_name','phone','email'],
};
// Referral CDL upload: sent to the inbox as an email attachment, never stored.
const FILE_TYPES = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic','image/heif':'heif','application/pdf':'pdf'};
const MAX_FILE_B64 = 4200000; // ~3 MB file
const digits = v => v.replace(/\D/g,'').length;
const json = (status, body) => Response.json(body, {status, headers:{'Cache-Control':'no-store'}});

export default {
 async fetch(request) {
  if(request.method!=='POST') return json(405,{error:'Method not allowed.'});
  const origin=request.headers.get('origin');
  const allowed=new Set(['https://nexusdrivers.com','https://www.nexusdrivers.com',new URL(request.url).origin]);
  if(origin && !allowed.has(origin)) return json(403,{error:'Request not allowed.'});
  if(!request.headers.get('content-type')?.includes('application/json')) return json(415,{error:'JSON required.'});
  let raw,d;
  try {raw=await request.text();if(raw.length>MAX_FILE_B64+20000)return json(413,{error:'Request too large.'});d=JSON.parse(raw);}catch{return json(400,{error:'Invalid request.'});}
  if(d?.form!=='driver_referral' && raw.length>16000)return json(413,{error:'Request too large.'});
  if(!d || typeof d!=='object' || Array.isArray(d) || !Object.hasOwn(FIELDS,d.form)) return json(400,{error:'Invalid form.'});
  if(d.company_website) return json(400,{error:'Unable to submit this request.'});
  if(!/^[a-f0-9-]{36}$/i.test(d.submission_id||'')) return json(400,{error:'Please reload the page and try again.'});
  const values={};
  for(const key of FIELDS[d.form]) {
   const value=d[key]??'';
   if(typeof value!=='string' || value.length>(key==='notes'||key==='message'?3000:250) || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value))return json(400,{error:'Please check your form fields.'});
   values[key]=value.trim();
  }
  if(d.form==='driver_referral') return referral(d,values);
  if(d.form==='driver_application' && values.terms!=='yes')return json(400,{error:'Please agree to the Privacy Policy and SMS Terms.'});
  if(REQUIRED[d.form].some(k=>!values[k]) || !EMAIL.test(values.email) || /[\r\n]/.test(values.email) || (d.form!=='general_message'||values.phone) && (values.phone.replace(/\D/g,'').length<10 || values.phone.replace(/\D/g,'').length>15)) return json(400,{error:'Please enter valid contact details and complete all required fields.'});
  if(d.form==='driver_application' && !/^\d{5}$/.test(values.zip))return json(400,{error:'Please check your ZIP code.'});
  for(const k of ['call_consent','sms_consent','terms'])if(k in values)values[k]=values[k]==='yes'?'yes':'no';
  const key=process.env.RESEND_API_KEY;
  const from=process.env.RESEND_FROM_EMAIL || 'Nexus Driver Solutions <info@nexusdrivers.com>';
  if(!key)return json(503,{error:'Online submissions are temporarily unavailable. Please email info@nexusdrivers.com.'});
  if(d.form==='call_request' && !/^\d{4}-\d{2}-\d{2}$/.test(values.call_date))return json(400,{error:'Please pick a date for the call.'});
  const driver=d.form==='driver_application';
  const call=d.form==='call_request';
  const general=d.form==='general_message';
  const subject=driver?'New driver application — Nexus':call?`New call request: ${values.company} — ${values.call_date} ${values.call_time} ${values.timezone}`:general?`New message (${values.role}) — Nexus`:'New carrier inquiry — Nexus';
  const details=Object.entries(values).map(([k,v])=>`${k.replaceAll('_',' ')}: ${v||'Not provided'}`).join('\n');
  const receipt=driver
   ? "Thank you for applying with Nexus Driver Solutions. We have received your application. Our recruiting team will review your information and contact you about the next steps. This confirms receipt of your application, not approval for a position."
   : general
   ? 'Thank you for contacting Nexus Driver Solutions. We have received your message and will get back to you.'
   : call
   ? `Thank you for requesting a call with Nexus Driver Solutions. You asked for a call on ${values.call_date}, ${values.call_time} (${values.timezone}). We will confirm the time with you before the call. If something changes, reply to this email.`
   : "Thank you for contacting Nexus Driver Solutions. We have received your driver recruiting inquiry. Our team will review your hiring needs and get in touch about the next steps.";
  const batch=[
   {from,to:[INBOX],reply_to:values.email,subject,text:`${subject}\n\n${details}\n\nReference: ${d.submission_id}`},
   {from,to:[values.email],reply_to:INBOX,subject:driver?'We received your application | Nexus Driver Solutions':call?'We received your call request | Nexus Driver Solutions':general?'We received your message | Nexus Driver Solutions':'We received your inquiry | Nexus Driver Solutions',text:`Hello,\n\n${receipt}\n\nIf you need to update your information, reply to this email.\n\nNexus Driver Solutions\ninfo@nexusdrivers.com\nhttps://www.nexusdrivers.com\n\nReference: ${d.submission_id}`},
  ];
  // Identical payload + submission ID reuse the provider key after a network retry.
  const id=createHash('sha256').update(d.submission_id+JSON.stringify(batch)).digest('hex');
  try {
   const response=await fetch('https://api.resend.com/emails/batch',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json','Idempotency-Key':`nexus-${id}`},body:JSON.stringify(batch),signal:AbortSignal.timeout(12000)});
   const result=await response.json();
   if(!response.ok || !Array.isArray(result.data) || result.data.length!==2 || result.data.some(x=>!x.id))return json(502,{error:'We could not confirm your submission. Please retry or email info@nexusdrivers.com.'});
   return json(200,{ok:true,message:driver?'Application received. A confirmation email is on its way. Our team will contact you about the next steps.':call?'Call request received. A confirmation email is on its way, and we will confirm the time with you.':general?'Message received. A confirmation email is on its way.':'Inquiry received. A confirmation email is on its way. Our team will be in touch.'});
  } catch {return json(502,{error:'We could not confirm your submission. Please retry or email info@nexusdrivers.com.'});}
 }
};

async function referral(d,values){
 if(REQUIRED.driver_referral.some(k=>!values[k]) || values.perm!=='yes' || digits(values.d_phone)<10 || digits(values.d_phone)>15 || digits(values.r_phone)<10 || digits(values.r_phone)>15 || (values.d_email && (!EMAIL.test(values.d_email)||/[\r\n]/.test(values.d_email))))
  return json(400,{error:'Please enter valid contact details and complete all required fields.'});
 let attachments;
 if(d.cdl_file){
  const ext=FILE_TYPES[values.cdl_file_type];
  if(typeof d.cdl_file!=='string' || !ext || d.cdl_file.length>MAX_FILE_B64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(d.cdl_file))return json(400,{error:'The CDL file must be a photo or PDF under 3 MB.'});
  attachments=[{filename:`driver-cdl.${ext}`,content:d.cdl_file}];
 }
 const key=process.env.RESEND_API_KEY;
 const from=process.env.RESEND_FROM_EMAIL || 'Nexus Driver Solutions <info@nexusdrivers.com>';
 if(!key)return json(503,{error:'Online submissions are temporarily unavailable. Please email info@nexusdrivers.com.'});
 const subject=`New driver referral: ${values.d_name} (from ${values.r_name}) — Nexus`;
 const labels={d_name:'driver name',d_phone:'driver phone',d_email:'driver email',r_name:'referred by',r_phone:'referrer phone',perm:'driver permission',cdl_file_name:'CDL file'};
 const details=Object.entries(labels).map(([k,l])=>`${l}: ${(k==='cdl_file_name'&&!attachments)?'Not provided':values[k]||'Not provided'}`).join('\n');
 const email={from,to:[INBOX],subject,text:`${subject}\n\n${details}\n\nReference: ${d.submission_id}`,...(values.d_email?{reply_to:values.d_email}:{}),...(attachments?{attachments}:{})};
 const id=createHash('sha256').update(d.submission_id+JSON.stringify(email)).digest('hex');
 try{
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json','Idempotency-Key':`nexus-${id}`},body:JSON.stringify(email),signal:AbortSignal.timeout(15000)});
  const result=await response.json();
  if(!response.ok || !result.id)return json(502,{error:'We could not confirm your referral. Please retry or email info@nexusdrivers.com.'});
  return json(200,{ok:true,message:'Referral received. Thank you! A Nexus recruiter will reach out to the driver.'});
 }catch{return json(502,{error:'We could not confirm your referral. Please retry or email info@nexusdrivers.com.'});}
}
