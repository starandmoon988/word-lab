import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import Stripe from 'stripe';
import {application,features,sendTencent,sendAli} from '../server.mjs';

test('no checkout with missing configuration',()=>{
  assert.equal(features({BILLING_ENABLED:'yes'}).plan,null);
  assert.equal(features({}).auth,false);
});
test('account, consent, orders, backup and reversal',async t=>{
  const dir=mkdtempSync(tmpdir()+'/wordlab-'),origin='http://127.0.0.1:3000';
  const env={PUBLIC_ORIGIN:origin,DATA_DIR:dir,APP_SECRET:'a'.repeat(48),SMS_URL:'https://example.org/sms',SMS_TOKEN:'mock',TRIAL_ENABLED:'yes',
    BILLING_ENABLED:'yes',PRICE_MINOR:'990',CURRENCY:'cny',STRIPE_SECRET_KEY:'sk_test_mock',STRIPE_WEBHOOK_SECRET:'whsec_fake',
    TERMS_URL:'https://example.org/terms',PRIVACY_URL:'https://example.org/privacy',SUPPORT_EMAIL:'help@example.org',METRICS_ENABLED:'yes',FEEDBACK_ENABLED:'yes'};
  let otp,order;
  const stripe=new Stripe(env.STRIPE_SECRET_KEY);
  stripe.checkout.sessions.create=async params=>{order=params.client_reference_id;return {id:'cs_test',url:'https://checkout.stripe.com/test'}};
  const app=application(env,{stripe,send:async(_,code)=>{otp=code}});
  await new Promise(r=>app.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>app.close(r));rmSync(dir,{recursive:true,force:true})});
  const base='http://127.0.0.1:'+app.address().port+'/api/';
  let cookie='';
  const post=(route,data,headers={})=>fetch(base+route,{method:'POST',body:JSON.stringify(data),headers:{'Content-Type':'application/json',origin,cookie,...headers}});
  const profile=async()=>(await fetch(base+'session',{headers:{cookie}})).json();
  const phone='13800000000';
  assert.equal((await profile()).signedIn,false);
  assert.equal((await post('code',{phone},{origin:'https://other.example'})).status,403);
  assert.equal((await post('code',{phone})).status,200);
  assert.equal((await post('code',{phone})).status,429);
  assert.equal((await post('login',{phone,code:'000000'})).status,401);
  const auth=await post('login',{phone,code:otp});
  cookie=auth.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('login',{phone,code:otp})).status,401);
  assert.equal((await profile()).signedIn,true);
  assert.equal((await post('feedback',{message:'Good'})).status,200);
  assert.equal((await post('feedback',{message:''})).status,400);
  for(const kind of ['visit','full','forget'])assert.equal((await post('event',{id:'b'.repeat(32),kind})).status,200);
  const upload={previous:0,data:'a'.repeat(120)};
  assert.equal((await post('upload',upload)).status,403);
  assert.equal((await post('checkout',{})).status,409);
  assert.equal((await post('checkout',{accepted:true})).status,200);
  assert.equal((await profile()).expiry,0);
  const pay={id:'cs_test',client_reference_id:order,payment_status:'paid',mode:'payment',currency:'cny',amount_total:990,payment_intent:'pi_1'};
  const paid='checkout.session.completed';
  const signal=(type,object)=>{
    const data={type,livemode:false,data:{object}};
    return post('webhook',data,{'stripe-signature':stripe.webhooks.generateTestHeaderString({payload:JSON.stringify(data),secret:env.STRIPE_WEBHOOK_SECRET})});
  };
  assert.equal((await post('webhook',{})).status,400);
  assert.equal((await signal(paid,{...pay,amount_total:5})).status,400);
  assert.equal((await signal(paid,pay)).status,200);
  const expiry=(await profile()).expiry;
  assert.ok(expiry>Date.now());
  assert.equal((await signal(paid,pay)).status,200);
  assert.equal((await profile()).expiry,expiry);
  assert.equal((await post('upload',upload)).status,200);
  assert.equal((await post('upload',upload)).status,409);
  assert.equal((await signal('charge.refunded',{payment_intent:'pi_1',refunded:true})).status,200);
  await signal(paid,pay);
  assert.equal((await profile()).expiry,0);
  assert.equal((await (await post('download',{})).json()).data,upload.data);
  assert.equal((await post('erase',{})).status,200);
  assert.equal((await post('download',{})).status,404);
  assert.equal((await post('logout',{})).status,200);
  assert.equal((await profile()).signedIn,false);
});

test('one opt-in trial, server calendar, cross-day words and no same-day replay',async t=>{
  const dir=mkdtempSync(tmpdir()+'/wordlab-'),origin='http://127.0.0.1:3000';
  const day=86400000;
  let now=Date.now(),otp,cookie='';
  const app=application({PUBLIC_ORIGIN:origin,DATA_DIR:dir,APP_SECRET:'x'.repeat(40),SMS_URL:'https://example.org',SMS_TOKEN:'mock',TRIAL_ENABLED:'yes'},
    {send:async(number,code)=>{assert.equal(number,'+8613800000000');otp=code},now:()=>now});
  await new Promise(r=>app.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>app.close(r));rmSync(dir,{recursive:true,force:true})});
  const base='http://127.0.0.1:'+app.address().port;
  const post=(route,data={})=>fetch(base+'/api/'+route,{method:'POST',body:JSON.stringify(data),headers:{'Content-Type':'application/json',origin,cookie}});
  const html=await (await fetch(base)).text();
  assert(!html.includes('const WORDS='));assert(html.includes('id="signin"'));
  let bank;
  const phone='13800000000';
  assert.equal((await post('code',{phone:'bad'})).status,400);
  assert.equal((await post('trial')).status,401);
  for(let i=0;i<30;i++){
    if(i%12===0){
      await post('code',{phone});
      cookie=(await post('login',{phone,code:otp})).headers.get('set-cookie').split(';')[0];
      assert.match(await (await fetch(base,{headers:{cookie}})).text(),/data-profile="[a-f0-9]{64}"/);
    }
    if(!bank)bank=JSON.parse((await (await fetch(base,{headers:{cookie}})).text()).split('const WORDS=')[1].split('];')[0]+']');
    if(i===28)assert.equal((await post('trial')).status,409);
    const q=await (await post('check')).json();
    const answers=q.prompts.map(p=>bank.find(x=>x.zh===p.meaning).w);
    const body={answers:i===0?answers.map(()=>'?'):answers,d:q.d};
    const result=await (await post('check',body)).json();
    assert.equal(result.trial.days,Math.min(i,30));
    if(i===0)assert.equal((await post('check',body)).status,409);
    if(i<29)now+=day;
  }
  const status=await (await post('trial')).json();
  assert.equal(status.expiry,now+7*day);
  assert.equal((await post('trial')).status,409);
  now+=8*day;
  assert.equal((await post('trial')).status,409);
});

test('Tencent SMS adapter validates delivery request status without sending',async()=>{
  const env={SMS_APP_ID:'test',SMS_TEMPLATE_ID:'demo',SMS_SIGN:'Test',SMS_INCLUDE_MINUTES:'yes'};
  const mock={SendSms:async req=>{
    assert.deepEqual(req.PhoneNumberSet,['+8613800000000']);
    assert.deepEqual(req.TemplateParamSet,['123456','5']);
    return {SendStatusSet:[{Code:'Ok'}]};
  }};
  await sendTencent(mock,env,'+8613800000000','123456');
  await assert.rejects(sendTencent({SendSms:async()=>({SendStatusSet:[{Code:'Error'}]})},env,'',''));
});

test('personal PNVS template and rolling pilot budget, no network calls',async t=>{
  const dir=mkdtempSync(tmpdir()+'/wordlab-'),origin='http://127.0.0.1:3000';
  const env={PUBLIC_ORIGIN:origin,DATA_DIR:dir,APP_SECRET:'a'.repeat(40),ALIYUN_ACCESS_KEY_ID:'mock',ALIYUN_ACCESS_KEY_SECRET:'test',ALIYUN_SMS_SIGN:'demo',ALIYUN_SMS_TEMPLATE:'100001',SMS_30D_CAP:'1'};
  assert.equal(features(env).auth,true);
  const fake={sendSmsVerifyCode:async r=>{
    assert.equal(r.phoneNumber,'13800000000');assert.equal(r.countryCode,'86');
    assert.deepEqual(JSON.parse(r.templateParam),{code:'123456',min:'5'});
    assert.equal(r.templateCode,'100001');assert.equal(r.validTime,300);assert.equal(r.autoRetry,0);
    return {body:{success:true,code:'OK'}};
  }};
  await sendAli(fake,env,'+8613800000000','123456');
  await assert.rejects(sendAli({sendSmsVerifyCode:async()=>({body:{success:false}})},env,'+8613800000000','123456'));
  let now=Date.now();
  const app=application(env,{send:async()=>{},now:()=>now});
  await new Promise(r=>app.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>app.close(r));rmSync(dir,{recursive:true,force:true})});
  const request=()=>fetch('http://127.0.0.1:'+app.address().port+'/api/code',{method:'POST',body:JSON.stringify({phone:'13800000000'}),headers:{'Content-Type':'application/json',origin}});
  assert.equal((await request()).status,200);
  now+=2*86400000;
  assert.equal((await request()).status,429);
  now+=29*86400000;
  assert.equal((await request()).status,200);
});
