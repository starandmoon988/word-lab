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
export function features(env){
  const auth=!!(env.APP_SECRET?.length>=32 && env.RESEND_API_KEY && env.MAIL_FROM);
  const price=Number(env.PRICE_MINOR);
  const billing=auth&&env.BILLING_ENABLED==='yes'&&!!env.STRIPE_SECRET_KEY&&!!env.STRIPE_WEBHOOK_SECRET
    &&Number.isSafeInteger(price)&&price>=100&&price<=999999&&['usd','cny'].includes(env.CURRENCY)
    &&env.TERMS_URL?.startsWith('https://')&&env.PRIVACY_URL?.startsWith('https://')&&!!env.SUPPORT_EMAIL
    &&(env.STRIPE_SECRET_KEY.startsWith('sk_test_')||(env.STRIPE_SECRET_KEY.startsWith('sk_live_')&&env.LIVE_APPROVED==='yes'&&env.PUBLIC_ORIGIN?.startsWith('https://')&&env.DATA_DIR&&new Set(env.APP_SECRET).size>=12&&['ACCESS_REVIEWED','BACKUP_VERIFIED','PILOT_VERIFIED'].every(k=>env[k]==='yes')));
  return {assets:true,auth,feedback:env.FEEDBACK_ENABLED==='yes',metrics:env.METRICS_ENABLED==='yes'&&!!env.APP_SECRET&&env.APP_SECRET.length>=32,
    plan:billing?{price,currency:env.CURRENCY,days:30,sandbox:env.STRIPE_SECRET_KEY.startsWith('sk_test_')}:null,
    terms:env.TERMS_URL?.startsWith('https://')?env.TERMS_URL:null,privacy:env.PRIVACY_URL?.startsWith('https://')?env.PRIVACY_URL:null,support:env.SUPPORT_EMAIL||null};
}

export function application(env=process.env,services={}){
  const origin=env.PUBLIC_ORIGIN||'http://127.0.0.1:3000';
  if(new URL(origin).origin!==origin||!/^https:\/\//.test(origin)&&!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin))throw Error('Set PUBLIC_ORIGIN to an exact HTTPS origin');
  const flags=features(env);
  if(env.BILLING_ENABLED==='yes'&&!flags.plan)throw Error('Incomplete checkout configuration');
  const stripe=services.stripe||(env.STRIPE_SECRET_KEY?new Stripe(env.STRIPE_SECRET_KEY,{timeout:10000}):null);
  const send=services.send|| (async (to,code)=>{
    const r=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({from:env.MAIL_FROM,to:[to],subject:'Word Lab 登录验证码 / Sign-in code',text:code+'\n10 分钟内有效，请勿转发。Valid for 10 minutes. Do not share.'})});
    requireThat(r.ok,502);
  });
  const dir=env.DATA_DIR||'./data';
  mkdirSync(dir,{recursive:true,mode:0o700});
  const db=new DatabaseSync(dir+'/lab.sqlite');
  db.exec(`PRAGMA journal_mode=WAL;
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
    const now=Date.now();
    let b=buckets.get(key);
    if(!b||b.until<=now)b={count:0,until:now+ms};
    buckets.set(key,b);requireThat(++b.count<=limit,429);
  }
  const until=uid=>one('SELECT max(until) AS expiry FROM orders WHERE uid=? AND revoked=0',uid)?.expiry||0;
  function cleanup(){
    const now=Date.now();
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
  const server=createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; media-src 'self' blob: https://api.dictionaryapi.dev; connect-src 'self' blob: data: https://api.dictionaryapi.dev https://api.datamuse.com https://translate.googleapis.com https://api.mymemory.translated.net");
    res.setHeader('Cache-Control','no-store');
    const reply=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
    try{
      const path=req.url.split('?')[0],now=Date.now();
      if(req.method==='GET'&&assets.has(path)){
        const asset=readFileSync(assets.get(path));
        res.writeHead(200,{'Content-Type':path.endsWith('.gz')?'application/gzip':'text/javascript','Cache-Control':'public,max-age=86400'});
        return res.end(asset);
      }
      if(req.method==='GET'&&['/','/index.html'].includes(path)){
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(page);
      }
      const sid=hash(req.headers.cookie?.match(/(?:^|; *)wl=([a-f0-9]{64})(?:;|$)/)?.[1]||'');
      const uid=one('SELECT uid FROM sessions WHERE id=? AND expires>?',sid,now)?.uid;
      const info=()=>({...flags,signedIn:Boolean(uid),expiry:uid?until(uid):0,backupAt:uid?one('SELECT at FROM backups WHERE uid=?',uid)?.at||0:0});
      if(path==='/api/session'&&req.method==='GET')return reply(info());
      requireThat(req.method==='POST'&&path.startsWith('/api/'),404);
      requireThat(req.headers['content-type']?.split(';')[0]==='application/json',415);
      const webhook=path==='/api/webhook';
      if(!webhook)requireThat(req.headers.origin===origin,403);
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
        const email=String(body.email||'').trim().toLowerCase();
        requireThat(email.length<=254&&/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(email));
        const id=hash('user:'+email);
        if(path==='/api/code'){
          rate('mail:'+ip,10,3600000);rate(id,1,60000);rate('send',100,3600000);
          const code=String(randomInt(100000,1000000));
          run('INSERT OR REPLACE INTO codes VALUES(?,?,?,0)',id,hash(id+code),now+600000);
          try{await send(email,code)}catch{run('DELETE FROM codes WHERE uid=? AND digest=?',id,hash(id+code));requireThat(false,502)}
          return reply({ok:true});
        }
        const row=one('SELECT * FROM codes WHERE uid=?',id);
        requireThat(row&&row.expires>now&&row.attempts<5,401);
        run('UPDATE codes SET attempts=attempts+1 WHERE uid=?',id);
        requireThat(row.digest===hash(id+String(body.code)),401);
        run('DELETE FROM codes WHERE uid=?',id);
        const key=token();run('INSERT INTO sessions VALUES(?,?,?)',hash(key),id,now+14*day);
        cookie(key,14*86400);return reply({ok:true});
      }
      requireThat(uid,401);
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
