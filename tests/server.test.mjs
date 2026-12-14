import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import Stripe from 'stripe';
import {application,features} from '../server.mjs';

test('no checkout with missing configuration',()=>{
  assert.equal(features({BILLING_ENABLED:'yes'}).plan,null);
  assert.equal(features({}).auth,false);
});
test('account, consent, orders, backup and reversal',async t=>{
  const dir=mkdtempSync(tmpdir()+'/wordlab-'),origin='http://127.0.0.1:3000';
  const env={PUBLIC_ORIGIN:origin,DATA_DIR:dir,APP_SECRET:'a'.repeat(48),RESEND_API_KEY:'mock',MAIL_FROM:'no-reply@example.org',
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
  const email='tester@example.org';
  assert.equal((await profile()).signedIn,false);
  assert.equal((await post('code',{email},{origin:'https://other.example'})).status,403);
  assert.equal((await post('code',{email})).status,200);
  assert.equal((await post('code',{email})).status,429);
  assert.equal((await post('login',{email,code:'000000'})).status,401);
  const auth=await post('login',{email,code:otp});
  cookie=auth.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('login',{email,code:otp})).status,401);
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
