import {features} from './server.mjs';
import {mkdirSync,accessSync,constants} from 'node:fs';
const env=process.env, cfg=features(env);
const live=process.argv.includes('--live'),billing=live||env.BILLING_ENABLED==='yes';
function check(ok,name){
  console.log((ok?'PASS ':'MISSING ')+name);
  if(!ok)process.exitCode=1;
}
check(Number(process.versions.node.split('.')[0])>=24,'Node 24+');
const dir=env.DATA_DIR||'./data';
mkdirSync(dir,{recursive:true,mode:0o700});accessSync(dir,constants.W_OK);
check(true,'writable data path');
for(const file of ['index.html','node_modules/pdfjs-dist/build/pdf.min.mjs','node_modules/tesseract.js/dist/worker.min.js','node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'])accessSync(file,constants.R_OK);
check(true,'frontend, PDF and OCR assets');
if(live){
  check(/^https:\/\/[a-z0-9.-]+(:[0-9]+)?$/i.test(env.PUBLIC_ORIGIN||''),'PUBLIC_ORIGIN HTTPS');
  check(env.DATA_DIR,'explicit persistent DATA_DIR');
  check(env.ACCESS_REVIEWED==='yes','operator review of permissions, content, payment, privacy and data flows');
  check(env.BACKUP_VERIFIED==='yes','backup and restore drill');
  check(env.PILOT_VERIFIED==='yes','device and merchant sandbox acceptance');
}
if(cfg.auth||billing||env.METRICS_ENABLED==='yes')check(env.APP_SECRET?.length>=32&&new Set(env.APP_SECRET).size>=12,'APP_SECRET');
if(billing||env.ALIYUN_ACCESS_KEY_ID||env.SMS_URL||env.TENCENT_SECRET_ID||env.TRIAL_ENABLED==='yes'||process.argv.includes('--pilot'))check(cfg.auth,'SMS login settings');
if(billing){
  check(cfg.terms&&cfg.privacy&&cfg.support,'terms, privacy and support');
  check(cfg.plan,'billing parameters');
  if(live)check(cfg.plan&&!cfg.plan.sandbox&&env.LIVE_APPROVED==='yes','live merchant configuration');
}
console.log('Local readiness check only. No credentials transmitted.');
