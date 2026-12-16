const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const noop=()=>{},els=new Map(),el=()=>({value:'',textContent:'',innerHTML:'',parentElement:{},style:{},dataset:{},classList:{add:noop,remove:noop,toggle:noop,contains:()=>false},insertAdjacentHTML:noop,focus:noop,append:noop,addEventListener:noop,setAttribute:noop,querySelectorAll:()=>[],querySelector:()=>null,children:[],options:[],scrollIntoView:noop});
const document={documentElement:el(),body:el(),createElement:el,addEventListener:noop,querySelector:()=>null,querySelectorAll:()=>[],getElementById(id){if(!els.has(id))els.set(id,el());return els.get(id)}};
const ctx=vm.createContext({assert,document,window:{scrollTo:noop,addEventListener:noop},localStorage:{getItem:()=>null,setItem:noop,removeItem:noop},console,setInterval:noop,setTimeout:noop,clearTimeout:noop,clearInterval:noop,navigator:{},location:{},URL,TextEncoder,AbortSignal});
for(const m of fs.readFileSync('index.html','utf8').matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(m[1],ctx);
vm.runInContext(`(async()=>{
speak=()=>{};
function play(){
 const size=quiz.length;
 for(let j=0;j<size;j++){
  const q=quiz[j],i=[...evidence.keys()].indexOf(q.w);
  const miss=stage===1?j===0:stage===2?[1,3].includes(i):stage===3?[2,3].includes(i):false;
  $('unsure').checked=stage===1&&j===4;
  if(q.type==='spell')$('spell').value=miss?'zzz':q.a;
  else{const a=q.type==='tf'?(q.a?0:1):q.a;choose(miss?(a+1)%q.opts.length:a)}
  submit();assert(locked);idx++;render();
 }
}
startUnifiedTest('fast');play();
assert($('main').innerHTML.includes('仅测了词义'));
extendQuickTest();play();advanceQueue();play();
console.log([...evidence].map(([w,r])=>[w,diagnosis(r)]));
assert.equal([...evidence.values()].map(diagnosis).slice(0,5).join(), 'meaning,spell,use,both,unsure');
goHome();startUnifiedTest('full');assert.equal(evidence.size,0);
for(let i=0;i<3;i++){play();if(activeQueuePos+1<activeQueue.length)advanceQueue()}
if(quiz.length&&idx<quiz.length&&$('main').innerHTML.includes('id="submit"'))play();
assert($('main').innerHTML.includes('本次新词诊断'));
goHome();$('fb-message').value='test';await submitFeedback();
assert(feedbackNotice.msg.includes('反馈仅保存在'));
assert.equal(diagnosis({scores:[true,undefined,undefined,true]}),'partial');
assert.equal(diagnosis({scores:[true,true,true],unsure:true}),'unsure');
assert.equal(diagnosis({scores:[true,true,true]}),'pass');
assert.equal(db.srs["index"].next,later(1));
assert.equal(db.errors.indefinite.pending,settings.retestRequired);
for(const lang of ["ko","en","zh"]){settings.lang=lang;assert(diagnosticReport().html.includes(diagnosticCopy().title))}
assert.equal(reviewQuestions('collective')[0].type,'spell');
assert.equal(reviewQuestions('giant')[0].skill,'context');
assert.deepEqual(reviewQuestions('enquiry').map(q=>q.skill).sort(),['audio','context']);
assert(gradeSkill('collective','meaning',true,false)>0);
assert(gradeSkill('collective','audio',true,false)>0);
db.skills.collective.audio.last=later(-1);
const remain=gradeSkill('collective','audio',true,false);
assert.equal(remain,settings.retestRequired-1);
assert.equal(gradeSkill('collective','audio',true,false),remain);
assert(gradeSkill('collective','audio',true,true)>0);
studyStore.setItem=()=>{throw Error("quota")};
const before=db.feedbacks.length;await submitFeedback();assert.equal(db.feedbacks.length,before);assert.equal($("fb-warn").textContent,diagnosticCopy().storage);
assert(!diagnosticReport().html.includes("全部掌握"));
let questions=0;
for(const lang of ['zh','ko','en']){
 settings.lang=lang;
 for(const id of LOCALE_META[lang].examOrder){
  settings.examType=id;
  for(const [i,it] of currentExam().words.entries()){
   for(const q of [makeSetMeaning(it,i),exerciseContext(it,i)]){
    assert(!q.posOnly && q.q);
    if(q.type==='single'){
      assert(q.opts[q.a]);
      assert.equal(new Set(q.opts).size,4);
    }
    questions++;
   }
  }
 }
}
console.log('Validated built-in questions',questions);
})()`,ctx)
