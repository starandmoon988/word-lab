const fs=require('fs'),vm=require('vm'),assert=require('assert');
const target=process.argv[2]||'free/index.html';
const html=fs.readFileSync(require('path').resolve(__dirname,'..',target),'utf8');
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]);scripts.forEach(s=>new vm.Script(s));
const elements={},storage={},spoken=[];let currentIds=new Set(),optionNodes=[],mainButtons=[];
function element(id){
 if(elements[id])return elements[id];
 const classes=new Set();let markup='';
 const e={id,parentElement:{},style:{},tagName:'DIV',type:'',value:'',textContent:'',disabled:false,dataset:{},get innerHTML(){return markup},set innerHTML(v){markup=v;if(id==='main'){currentIds=new Set([...v.matchAll(/id="([^"]+)"/g)].map(x=>x[1]));for(const m of v.matchAll(/id="([^"]+)"[^>]*class="([^"]+)"|class="([^"]+)"[^>]*id="([^"]+)"/g)){const target=element(m[1]||m[4]);target.classList.clear();for(const cl of (m[2]||m[3]).split(' '))target.classList.add(cl)}optionNodes=[...v.matchAll(/class="opt" id="(opt\d+)"/g)].map(x=>element(x[1]));mainButtons=[];}},classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),clear:()=>classes.clear(),toggle(x,on){if(on)classes.add(x);else classes.delete(x)}},addEventListener(){},append(){},replaceChildren(){},focus(){doc.activeElement=e},closest(selector){return selector==='#main'&&(id==='spell'||id.startsWith('opt')||id==='submit'||id==='next')?element('main'):null},querySelector(sel){if(sel==='section.panel')return {remove(){}};if(sel==='.muted')return element('span-'+id);return null},insertAdjacentHTML(where,text){markup=where==='afterbegin'?text+markup:markup+text},setAttribute(){},getAttribute(){return ''},remove(){}};
 elements[id]=e;return e;
}
const doc={documentElement:element('html'),body:element('body'),activeElement:null,getElementById(id){if(['submit','next','spell','translation-status'].includes(id)&&!currentIds.has(id))return null;return element(id)},querySelector:()=>element('header'),querySelectorAll(sel){if(sel.includes('input[name=multi]'))return checked.map(value=>({value:String(value)}));if(sel.includes('button'))return mainButtons;if(sel.includes('.opt'))return optionNodes;return []},addEventListener(){}};let checked=[];
const ctx=vm.createContext({document:doc,localStorage:{getItem:k=>storage[k]||null,setItem:(k,v)=>storage[k]=String(v)},window:{addEventListener(){},scrollTo(){}},location:{hostname:"localhost",search:""},URLSearchParams,Date,Math,Map,Set,console,setTimeout,clearTimeout,AbortController,TextEncoder,alert(){},fetch:async(url)=>url.includes('dictionaryapi')?{ok:true,json:async()=>[{word:'bind',phonetic:'/baɪnd/',meanings:[{partOfSpeech:'verb',definitions:[{definition:'To tie together.',example:'Please bind the pages together.'}]}]}]}:{ok:true,json:async()=>[[['捆绑在一起。','To tie together.']]]}});
for(const s of scripts)vm.runInContext(s,ctx);
vm.runInContext('speak=w=>spoken.push(w)',vm.createContext({}));
ctx.spoken=spoken;vm.runInContext('speak=w=>spoken.push(w)',ctx);
const run=s=>vm.runInContext(s,ctx),get=s=>run(s);
(async()=>{
 await run('stage=1;settings.dailyNewTarget=10;');
 element('shot-text').value='issue';
 await run('generateShotQuiz()');
 assert.equal(get('quiz.length'),1);
 assert.equal(get('quiz[0].opts[quiz[0].a]'),'发布；发行');
 run('choose(quiz[0].opts.findIndex((_,i)=>i!==quiz[0].a));submit()');
 assert.match(element('feedback').innerHTML,/give a formal warning/);
 assert.equal(get('db.errors.issue.misses'),1);
 run('build(2)');
 assert.equal(get('quiz[0].type'),'spell');
 run('build(3)');
 assert(get('quiz.some(q=>q.w==="issue")'));
   const rareWords=Array.from(get('Object.keys(RARE_SENSES)'));
   for(const word of rareWords){
    ctx.word=word;run('stage=1;this.qa=makeMeaning(word,0);this.explanation=answerDetails(qa,true,null,qa.opts[qa.a])');
    assert.equal(ctx.qa.rare,true,word);
    assert.equal(new Set(ctx.qa.opts).size,4,word);
    assert.match(ctx.explanation,/熟词僻义说明/,word);
    assert.doesNotMatch(ctx.explanation,/常见同义替换：|syn-live-|English:/,word+' leaked a generic dictionary entry');
   }
   run('stage=1;this.qa=makeMeaning("issue",0);this.explanation=answerDetails(qa,false,"撤回；收回",qa.opts[qa.a])');
   assert.equal(ctx.qa.opts[ctx.qa.a],'发布；发行');
   assert.deepEqual(Array.from(ctx.qa.opts).sort(),['发布；发行','撤回；收回','核实；确认','转发；转交'].sort());
   assert.match(ctx.explanation,/give a formal warning/);
   assert.match(ctx.explanation,/publish a report/);
   assert.doesNotMatch(ctx.explanation,/\bmatter\b|\bproblem\b/);
   run('stage=3;this.explanation=answerDetails({w:"issue",type:"single",optionKind:"word",translation:"出版社将发行修订版",opts:["issue"]},true,null,"issue")');
   assert.match(ctx.explanation,/出版社将发行修订版/);
   assert.doesNotMatch(ctx.explanation,/常见同义替换：|\bmatter\b|\bproblem\b/);

 console.log('PASS: login-free issue quiz, error recording, spelling/context entry, eight rare senses and cloze feedback.');
})().catch(e=>{console.error(e);process.exitCode=1});
