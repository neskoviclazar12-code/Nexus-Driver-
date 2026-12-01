import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/contact.js';
const driver={form:'driver_application',submission_id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',name:'Test Driver',email:'driver@example.com',phone:'2025550100',zip:'60601',cdl_class:'Class A',experience:'5+ years',position:'Company',terms:'yes',sms_consent:'no'};
const req=d=>new Request('https://nexusdrivers.com/api/contact',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://nexusdrivers.com'},body:JSON.stringify(d)});
test('validation, routing, confirmation, retry and failure without sending real mail',async()=>{
 const original=globalThis.fetch;const old=process.env.RESEND_API_KEY;let calls=[];
 globalThis.fetch=async(url,options)=>{calls.push({url,options,body:JSON.parse(options.body)});return Response.json({data:[{id:'admin-id'},{id:'receipt-id'}]});};
 try{
 delete process.env.RESEND_API_KEY;assert.equal((await handler.fetch(req(driver))).status,503);assert.equal(calls.length,0);
 process.env.RESEND_API_KEY='test-placeholder';
 assert.equal((await handler.fetch(req({...driver,email:'invalid'}))).status,400);
 assert.equal((await handler.fetch(req({...driver,company_website:'spam'}))).status,400);assert.equal(calls.length,0);
 let response=await handler.fetch(req(driver));assert.equal(response.status,200);assert.equal((await response.json()).ok,true);
 assert.deepEqual(calls[0].body[0].to,['info@nexusdrivers.com']);assert.deepEqual(calls[0].body[1].to,['driver@example.com']);assert.equal(calls[0].body[0].reply_to,'driver@example.com');assert.equal(calls[0].body[1].reply_to,'info@nexusdrivers.com');assert.match(calls[0].body[0].text,/sms consent: no/);
 await handler.fetch(req(driver));assert.equal(calls[0].options.headers['Idempotency-Key'],calls[1].options.headers['Idempotency-Key']);
 const carrier={form:'carrier_inquiry',submission_id:driver.submission_id,company:'Test Fleet',contact_name:'Test Contact',dot_number:'123456',email:'fleet@example.com',phone:'2025550101',drivers_needed:'1–5',trailer:'Dry Van'};
 assert.equal((await handler.fetch(req(carrier))).status,200);assert.match(calls[2].body[1].subject,/inquiry/);
 globalThis.fetch=async()=>Response.json({message:'failure'},{status:422});assert.equal((await handler.fetch(req(driver))).status,502);
 globalThis.fetch=async()=>Response.json({data:[{id:'only-one'}]});assert.equal((await handler.fetch(req(driver))).status,502);
 globalThis.fetch=async()=>{throw new Error('timeout')};assert.equal((await handler.fetch(req(driver))).status,502);
 }finally{globalThis.fetch=original;if(old===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=old;}
});

test('application requires the privacy/terms box',async()=>{
 const original=globalThis.fetch;const old=process.env.RESEND_API_KEY;let calls=0;
 globalThis.fetch=async()=>{calls++;return Response.json({data:[{id:'a'},{id:'b'}]});};
 process.env.RESEND_API_KEY='test-placeholder';
 try{
  assert.equal((await handler.fetch(req({...driver,terms:'no'}))).status,400);
  assert.equal((await handler.fetch(req({...driver,zip:'123'}))).status,400);
  assert.equal(calls,0);
 }finally{globalThis.fetch=original;if(old===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=old;}
});
test('referral goes only to the inbox, with the CDL attached',async()=>{
 const original=globalThis.fetch;const old=process.env.RESEND_API_KEY;let calls=[];
 globalThis.fetch=async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return Response.json({id:'mail-id'});};
 process.env.RESEND_API_KEY='test-placeholder';
 const ref={form:'driver_referral',submission_id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',d_name:'Jane Driver',d_phone:'2025550111',r_name:'Joe Ref',r_phone:'2025550122',perm:'yes',cdl_file_name:'cdl.png',cdl_file_type:'image/png',cdl_file:'iVBORw0KGgo='};
 try{
  assert.equal((await handler.fetch(req({...ref,perm:'no'}))).status,400);
  assert.equal((await handler.fetch(req({...ref,cdl_file_type:'text/html'}))).status,400);
  assert.equal((await handler.fetch(req({...ref,d_email:'bad'}))).status,400);
  assert.equal(calls.length,0);
  const r=await handler.fetch(req(ref));assert.equal(r.status,200);assert.equal((await r.json()).ok,true);
  assert.equal(calls[0].url,'https://api.resend.com/emails');
  assert.deepEqual(calls[0].body.to,['info@nexusdrivers.com']);
  assert.equal(calls[0].body.attachments[0].filename,'driver-cdl.png');
  const noFile={...ref};delete noFile.cdl_file;
  assert.equal((await handler.fetch(req(noFile))).status,200);assert.equal(calls[1].body.attachments,undefined);
 }finally{globalThis.fetch=original;if(old===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=old;}
});
