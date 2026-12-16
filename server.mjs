import AliSms from '@alicloud/dypnsapi20170525';
import OpenApi from '@alicloud/openapi-client';
import tencent from 'tencentcloud-sdk-nodejs-sms';
import {createServer} from 'node:http';
import {readFileSync, mkdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createHmac,randomInt} from 'node:crypto';
import Stripe from 'stripe';
import {pathToFileURL} from 'node:url';

const day=86400000;
const token=()=>randomBytes(32).toString('hex');
function requireThat(condition,status=400){
  if(!condition)throw Object.assign(new Error('Request rejected'),{status});
}
const hasAli=env=>['ALIYUN_ACCESS_KEY_ID','ALIYUN_ACCESS_KEY_SECRET','ALIYUN_SMS_SIGN','ALIYUN_SMS_TEMPLATE'].every(k=>!!env[k]);
export async function sendAli(client,env,to,code){
  // Word Lab generates and checks the code locally. Never log the request or response.
  const request=new AliSms.SendSmsVerifyCodeRequest({
    countryCode:'86',phoneNumber:to.slice(3),signName:env.ALIYUN_SMS_SIGN,
    templateCode:env.ALIYUN_SMS_TEMPLATE,templateParam:JSON.stringify({code,min:'5'}),
    autoRetry:0,interval:60,validTime:300,codeLength:6,returnVerifyCode:false
  });
  const {body}=await client.sendSmsVerifyCode(request);
  requireThat(body?.code==='OK'&&body.success===true,502);
}
const hasTencent=env=>['TENCENT_SECRET_ID','TENCENT_SECRET_KEY','SMS_APP_ID','SMS_SIGN','SMS_TEMPLATE_ID'].every(k=>!!env[k]);
export async function sendTencent(client,env,to,code){
  const result=await client.SendSms({
    SmsSdkAppId:env.SMS_APP_ID,SignName:env.SMS_SIGN,TemplateId:env.SMS_TEMPLATE_ID,
    PhoneNumberSet:[to],TemplateParamSet:env.SMS_INCLUDE_MINUTES==='yes'?[code,'5']:[code]
  });
  requireThat(result?.SendStatusSet?.[0]?.Code==='Ok',502);
}
export function features(env){
  const auth=!!(env.APP_SECRET?.length>=32 && (hasAli(env)||hasTencent(env)||env.SMS_URL?.startsWith('https://') && env.SMS_TOKEN));
  const price=Number(env.PRICE_MINOR);
  const billing=auth&&env.BILLING_ENABLED==='yes'&&!!env.STRIPE_SECRET_KEY&&!!env.STRIPE_WEBHOOK_SECRET
    &&Number.isSafeInteger(price)&&price>=100&&price<=999999&&['usd','cny'].includes(env.CURRENCY)
    &&env.TERMS_URL?.startsWith('https://')&&env.PRIVACY_URL?.startsWith('https://')&&!!env.SUPPORT_EMAIL
    &&(env.STRIPE_SECRET_KEY.startsWith('sk_test_')||(env.STRIPE_SECRET_KEY.startsWith('sk_live_')&&env.LIVE_APPROVED==='yes'&&env.PUBLIC_ORIGIN?.startsWith('https://')&&env.DATA_DIR&&new Set(env.APP_SECRET).size>=12&&['ACCESS_REVIEWED','BACKUP_VERIFIED','PILOT_VERIFIED'].every(k=>env[k]==='yes')));
  return {trialEnabled:auth&&env.TRIAL_ENABLED==='yes',assets:true,auth,feedback:env.FEEDBACK_ENABLED==='yes',metrics:env.METRICS_ENABLED==='yes'&&!!env.APP_SECRET&&env.APP_SECRET.length>=32,
    plan:billing?{price,currency:env.CURRENCY,days:30,sandbox:env.STRIPE_SECRET_KEY.startsWith('sk_test_')}:null,
    terms:env.TERMS_URL?.startsWith('https://')?env.TERMS_URL:null,privacy:env.PRIVACY_URL?.startsWith('https://')?env.PRIVACY_URL:null,support:env.SUPPORT_EMAIL||null};
}

export function application(env=process.env,services={}){
  const origin=env.PUBLIC_ORIGIN||'http://127.0.0.1:3000';
  if(new URL(origin).origin!==origin||!/^https:\/\//.test(origin)&&!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin))throw Error('Set PUBLIC_ORIGIN to an exact HTTPS origin');
  const flags=features(env);
  if(env.BILLING_ENABLED==='yes'&&!flags.plan)throw Error('Incomplete checkout configuration');
  const stripe=services.stripe||(env.STRIPE_SECRET_KEY?new Stripe(env.STRIPE_SECRET_KEY,{timeout:10000}):null);
  const ali=hasAli(env)?new AliSms.default(new OpenApi.Config({
    accessKeyId:env.ALIYUN_ACCESS_KEY_ID,accessKeySecret:env.ALIYUN_ACCESS_KEY_SECRET,
    endpoint:'dypnsapi.aliyuncs.com',connectTimeout:4000,readTimeout:10000
  })):null;
  const client=hasTencent(env)?new tencent.sms.v20210111.Client({
    credential:{secretId:env.TENCENT_SECRET_ID,secretKey:env.TENCENT_SECRET_KEY},
    region:'ap-guangzhou',profile:{httpProfile:{reqTimeout:10}}
  }):null;
  const send=services.send|| (async (to,code)=>{
    if(ali)return sendAli(ali,env,to,code);
    if(client)return sendTencent(client,env,to,code);
    const r=await fetch(env.SMS_URL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+env.SMS_TOKEN,'Content-Type':'application/json'},
      body:JSON.stringify({to,code,ttl:300})});
    requireThat(r.ok&&(await r.json()).ok===true,502);
  });
  const dir=env.DATA_DIR||'./data';
  mkdirSync(dir,{recursive:true,mode:0o700});
  const db=new DatabaseSync(dir+'/lab.sqlite');
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS sends(uid TEXT,at INT);
    CREATE TABLE IF NOT EXISTS sms_budget(at INT);
    CREATE TABLE IF NOT EXISTS enrollment(uid TEXT PRIMARY KEY,start INT);
    CREATE TABLE IF NOT EXISTS trials(uid TEXT PRIMARY KEY,expiry INT);
    CREATE TABLE IF NOT EXISTS checks(uid TEXT,d INT,passed TEXT,PRIMARY KEY(uid,d));
    CREATE TABLE IF NOT EXISTS codes(uid TEXT PRIMARY KEY,digest TEXT,expires INT,attempts INT);
    CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,uid TEXT,expires INT);
    CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY,at INT,category TEXT,message TEXT,contact TEXT);
    CREATE TABLE IF NOT EXISTS events(day TEXT,visitor TEXT,kind TEXT,PRIMARY KEY(day,visitor,kind));
    CREATE TABLE IF NOT EXISTS backups(uid TEXT PRIMARY KEY,at INT,data TEXT);
    CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,uid TEXT,amount INT,currency TEXT,created INT,checkout TEXT UNIQUE,payment TEXT UNIQUE,until INT,revoked INT DEFAULT 0);
    CREATE TABLE IF NOT EXISTS reversals(payment TEXT PRIMARY KEY);`);
  const run=(q,...v)=>db.prepare(q).run(...v),one=(q,...v)=>db.prepare(q).get(...v);
  const secret=env.APP_SECRET||token();
  const hash=s=>createHmac('sha256',secret).update(s).digest('hex');
  const buckets=new Map();
  function rate(key,limit,ms){
    const now=services.now?.()??Date.now();
    let b=buckets.get(key);
    if(!b||b.until<=now)b={count:0,until:now+ms};
    buckets.set(key,b);requireThat(++b.count<=limit,429);
  }
  const until=uid=>Math.max(one('SELECT expiry FROM trials WHERE uid=?',uid)?.expiry||0,one('SELECT max(until) AS expiry FROM orders WHERE uid=? AND revoked=0',uid)?.expiry||0);
  const dateIndex=t=>Math.floor((t+8*3600000)/day);
  function progress(uid,now){
    if(!flags.trialEnabled)return null;
    const d=dateIndex(now);
    const used=!!one('SELECT expiry FROM trials WHERE uid=?',uid);
    const entries=db.prepare('SELECT d,passed FROM checks WHERE uid=? AND d BETWEEN ? AND ? ORDER BY d').all(uid,d-29,d);
    const valid=entries.map(e=>JSON.parse(e.passed)).filter(v=>v.length>=3);
    const seen=new Set(),verified=new Set();
    for(const list of valid)for(const id of list){if(seen.has(id))verified.add(id);seen.add(id)}
    const since=one('SELECT start FROM enrollment WHERE uid=?',uid)?.start??d;
    const eligible=!used&&since<=d-29&&valid.length>=20&&verified.size>=30&&until(uid)<=now;
    return {days:valid.length,words:verified.size,done:entries.at(-1)?.d===d,eligible,used};
  }
  // Five distinct words each day, rotated through a fixed, per-account permutation.
  function questions(uid,d){
    const bank=checkBank;
    const ordered=bank.map((x,i)=>({...x,id:i,key:hash(uid+':'+x.w)})).sort((a,b)=>a.key.localeCompare(b.key));
    return Array.from({length:5},(_,i)=>ordered[(d*5+i)%ordered.length]);
  }
  function cleanup(){
    run('DELETE FROM sends WHERE at<?',Date.now()-day);
    run('DELETE FROM sms_budget WHERE at<?',Date.now()-30*day);
    run('DELETE FROM checks WHERE d<?',dateIndex(Date.now())-29);
    run('DELETE FROM enrollment WHERE uid NOT IN (SELECT uid FROM checks)');
    const now=services.now?.()??Date.now();
    for(const [k,b] of buckets)if(b.until<now)buckets.delete(k);
    for(const t of ['codes','sessions'])run('DELETE FROM '+t+' WHERE expires<?',now);
    run('DELETE FROM feedback WHERE at<?',now-90*day);
    run('DELETE FROM events WHERE day<?',new Date(now-90*day).toISOString().slice(0,10));
    run('DELETE FROM orders WHERE until IS NULL AND created<?',now-90*day);
  }
  cleanup();
  const timer=setInterval(cleanup,3600000);timer.unref();
  const assets=new Map();
  for(const [folder,files] of [
    ['pdfjs-dist/build',['pdf.min.mjs','pdf.worker.min.mjs']],
    ['tesseract.js/dist',['tesseract.min.js','worker.min.js']],
    ['@tesseract.js-data/eng/4.0.0_best_int',['eng.traineddata.gz']],
    ['tesseract.js-core',['tesseract-core-simd-lstm.wasm.js','tesseract-core-lstm.wasm.js','tesseract-core-simd.wasm.js','tesseract-core.wasm.js']]
  ])for(const name of files)assets.set('/assets/'+name,new URL('node_modules/'+folder+'/'+name,import.meta.url));
  const page=readFileSync(new URL('index.html',import.meta.url),'utf8').replace('<html lang=', '<html data-local-assets="1" lang=');
  const checkBank=JSON.parse(page.split('const WORDS=')[1].split('];')[0]+']');
  const [front,rest]=page.split('<template id="signed-app">');
  const gate=front+'</body></html>';
  const study=front.split('<section id="gate"')[0]+rest.replace('</template>','');
  const server=createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; media-src 'self' blob: https://api.dictionaryapi.dev; connect-src 'self' blob: data: https://api.dictionaryapi.dev https://api.datamuse.com https://translate.googleapis.com https://api.mymemory.translated.net");
    res.setHeader('Cache-Control','no-store');
    const reply=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
    try{
      const path=req.url.split('?')[0],now=services.now?.()??Date.now();
      if(req.method==='GET'&&assets.has(path)){
        const asset=readFileSync(assets.get(path));
        res.writeHead(200,{'Content-Type':path.endsWith('.gz')?'application/gzip':'text/javascript','Cache-Control':'public,max-age=86400'});
        return res.end(asset);
      }
      const sid=hash(req.headers.cookie?.match(/(?:^|; *)wl=([a-f0-9]{64})(?:;|$)/)?.[1]||'');
      const uid=flags.auth&&one('SELECT uid FROM sessions WHERE id=? AND expires>?',sid,now)?.uid;
      const profile=uid?hash('local:'+uid):'';
      if(req.method==='GET'&&['/','/index.html'].includes(path)){
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
        if(!uid)return res.end(gate);
        return res.end(study.replace('<html ', '<html data-profile="'+profile+'" '));
      }
      const info=()=>({...flags,profile,trial:uid?progress(uid,now):null,signedIn:Boolean(uid),expiry:uid?until(uid):0,backupAt:uid?one('SELECT at FROM backups WHERE uid=?',uid)?.at||0:0});
      if(path==='/api/session'&&req.method==='GET')return reply(uid?info():{auth:flags.auth,privacy:flags.privacy,terms:flags.terms,signedIn:false});
      requireThat(req.method==='POST'&&path.startsWith('/api/'),404);
      requireThat(req.headers['content-type']?.split(';')[0]==='application/json',415);
      const webhook=path==='/api/webhook';
      if(!webhook)requireThat(req.headers.origin===origin,403);
      if(!webhook&&!['/api/code','/api/login'].includes(path))requireThat(uid,401);
      const ip=env.TRUST_PROXY==='yes'?req.headers['x-real-ip']||req.socket.remoteAddress:req.socket.remoteAddress;
      if(!webhook)rate('ip:'+ip,180,60000);
      const limit=path==='/api/upload'&&uid?4000000:webhook?512000:16000;
      let size=0;const chunks=[];
      for await(const part of req){size+=part.length;requireThat(size<=limit,413);chunks.push(part)}
      const raw=Buffer.concat(chunks);
      if(webhook){
        requireThat(stripe&&env.STRIPE_WEBHOOK_SECRET,404);
        let event;
        try{event=stripe.webhooks.constructEvent(raw,req.headers['stripe-signature'],env.STRIPE_WEBHOOK_SECRET)}catch{requireThat(false)}
        requireThat(event.livemode===env.STRIPE_SECRET_KEY.startsWith('sk_live_'));
        const obj=event.data.object;
        if(['charge.refunded','charge.dispute.created'].includes(event.type)&&obj.payment_intent){
          if(event.type==='charge.dispute.created'||obj.refunded){
            run('INSERT OR IGNORE INTO reversals VALUES(?)',obj.payment_intent);
            run('UPDATE orders SET revoked=1 WHERE payment=?',obj.payment_intent);
          }
        }
        if(['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)&&obj.payment_status==='paid'){
          const order=one('SELECT * FROM orders WHERE id=?',obj.client_reference_id||'');
          if(!order)return reply({ignored:true});
          requireThat(obj.id===order.checkout&&obj.mode==='payment'&&obj.currency===order.currency&&obj.amount_total===order.amount&&!!obj.payment_intent);
          run('UPDATE orders SET payment=?,until=?,revoked=EXISTS(SELECT 1 FROM reversals WHERE payment=?) WHERE id=? AND until IS NULL',
            obj.payment_intent,Math.max(now,until(order.uid))+30*day,obj.payment_intent,order.id);
        }
        return reply({ok:true});
      }
      let body;try{body=JSON.parse(raw)}catch{requireThat(false)}
      requireThat(body&&typeof body==='object'&&!Array.isArray(body));
      if(path==='/api/feedback'&&flags.feedback){
        rate('fb:'+ip,12,3600000);
        const message=String(body.message||'').trim();
        requireThat(message.length>0&&message.length<=3000);
        run('INSERT INTO feedback(at,category,message,contact) VALUES(?,?,?,?)',now,String(body.categoryLabel||'').slice(0,64),message,String(body.contact||'').slice(0,180));
        return reply({ok:true});
      }
      if(path==='/api/event'&&flags.metrics){
        requireThat(/^[a-f0-9]{32}$/.test(body.id)&&['visit','import','start','quick','full','offer','checkout','forget'].includes(body.kind));
        const visitor=hash('visitor:'+body.id);
        if(body.kind==='forget')run('DELETE FROM events WHERE visitor=?',visitor);
        else run('INSERT OR IGNORE INTO events VALUES(?,?,?)',new Date(now).toISOString().slice(0,10),visitor,body.kind);
        return reply({ok:true});
      }
      requireThat(flags.auth,404);
      const cookie=(v,age)=>res.setHeader('Set-Cookie','wl='+v+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(origin.startsWith('https:')?'; Secure':''));
      if(path==='/api/code'||path==='/api/login'){
        const phone=String(body.phone||'').trim().replace(/^(?:\+86)?(1[3-9]\d{9})$/,'+86$1');
        requireThat(/^\+861[3-9]\d{9}$/.test(phone));
        const id=hash('phone:'+phone);
        if(path==='/api/code'){
          rate('sms:'+ip,12,3600000);rate(id,1,60000);
          const cutoff=now-day;
          requireThat(one('SELECT COUNT(*) AS n FROM sends WHERE at>?',cutoff).n<Number(env.SMS_DAILY_CAP||120),429);
          requireThat(one('SELECT COUNT(*) AS n FROM sends WHERE at>? AND uid=?',cutoff,id).n<3,429);
          requireThat(one('SELECT COUNT(*) AS n FROM sms_budget WHERE at>?',now-30*day).n<Number(env.SMS_30D_CAP||300),429);
          run('INSERT INTO sms_budget VALUES(?)',now);
          run('INSERT INTO sends VALUES(?,?)',id,now);
          const code=String(randomInt(100000,1000000));
          run('INSERT OR REPLACE INTO codes VALUES(?,?,?,0)',id,hash(id+code),now+300000);
          try{await send(phone,code)}catch{run('DELETE FROM codes WHERE uid=? AND digest=?',id,hash(id+code));requireThat(false,502)}
          return reply({ok:true});
        }
        const row=one('SELECT * FROM codes WHERE uid=?',id);
        requireThat(row&&row.expires>now&&row.attempts<5,401);
        run('UPDATE codes SET attempts=attempts+1 WHERE uid=?',id);
        requireThat(row.digest===hash(id+String(body.code)),401);
        run('DELETE FROM codes WHERE uid=?',id);
        const key=token();run('INSERT INTO sessions VALUES(?,?,?)',hash(key),id,now+30*day);
        cookie(key,30*86400);return reply({ok:true});
      }
      requireThat(uid,401);
      if(flags.trialEnabled&&path==='/api/check'){
        const d=dateIndex(now),state=progress(uid,now);
        requireThat(!state.used&&!state.done&&until(uid)<=now,409);
        const items=questions(uid,d);
        if(!body.answers)return reply({d,prompts:items.map(x=>({meaning:x.zh,first:x.w[0],length:x.w.length}))});
        requireThat(body.d===d&&Array.isArray(body.answers)&&body.answers.length===5);
        const correct=items.filter((q,i)=>q.w===String(body.answers[i]).trim().toLowerCase()).map(q=>q.id);
        run('INSERT OR IGNORE INTO enrollment VALUES(?,?)',uid,d);
        run('INSERT INTO checks VALUES(?,?,?)',uid,d,JSON.stringify(correct));
        return reply({correct:correct.length,words:items.map(x=>x.w),trial:progress(uid,now)});
      }
      if(flags.trialEnabled&&path==='/api/trial'){
        requireThat(progress(uid,now).eligible,409);
        run('INSERT INTO trials VALUES(?,?)',uid,now+7*day);
        run('DELETE FROM checks WHERE uid=?',uid);run('DELETE FROM enrollment WHERE uid=?',uid);
        return reply(info());
      }
      if(path==='/api/logout'){run('DELETE FROM sessions WHERE id=?',sid);cookie('',0);return reply({ok:true})}
      if(path==='/api/erase'){run('DELETE FROM backups WHERE uid=?',uid);return reply({ok:true})}
      if(path==='/api/download'){
        const record=one('SELECT data FROM backups WHERE uid=?',uid);
        requireThat(record,404);return reply(record);
      }
      if(path==='/api/upload'){
        requireThat(until(uid)>now,403);
        requireThat(typeof body.data==='string'&&body.data.length>60&&/^[A-Za-z0-9+/=]+$/.test(body.data));
        const old=one('SELECT at FROM backups WHERE uid=?',uid);
        requireThat((old?.at||0)===body.previous,409);
        run('INSERT OR REPLACE INTO backups VALUES(?,?,?)',uid,now,body.data);return reply({ok:true});
      }
      if(path==='/api/checkout'&&flags.plan){
        requireThat(until(uid)<=now&&body.accepted===true,409);
        rate('pay:'+uid,5,600000);
        const {price,currency}=flags.plan;
        let order=one('SELECT * FROM orders WHERE uid=? AND created>? AND amount=? AND currency=? AND until IS NULL ORDER BY created DESC LIMIT 1',uid,now-1800000,price,currency);
        const id=order?.id||token();
        if(!order)run('INSERT INTO orders(id,uid,amount,currency,created) VALUES(?,?,?,?,?)',id,uid,price,currency,now);
        const session=await stripe.checkout.sessions.create({mode:'payment',client_reference_id:id,
          success_url:origin+'/?payment=return',cancel_url:origin+'/?payment=cancel',
          line_items:[{quantity:1,price_data:{currency,unit_amount:price,product_data:{name:'Word Lab Pro · 30 days'}}}]},
          {idempotencyKey:id});
        run('UPDATE orders SET checkout=? WHERE id=?',session.id,id);
        return reply({url:session.url});
      }
      requireThat(false,404);
    }catch(e){reply({ok:false},e.status||500)}
  });
  server.on('close',()=>{clearInterval(timer);db.close()});
  return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  application().listen(Number(process.env.PORT||3000),process.env.BIND||'127.0.0.1');
}
