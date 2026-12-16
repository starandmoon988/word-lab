import {DatabaseSync} from 'node:sqlite';
const db=new DatabaseSync((process.env.DATA_DIR||'./data')+'/lab.sqlite',{readOnly:true});
const all=(sql,...params)=>db.prepare(sql).all(...params);
if(process.argv.includes('--feedback')){
  // Explicit local access only. Never put contact details in routine reports.
  console.log(JSON.stringify(all("SELECT id,datetime(at/1000,'unixepoch') as time,category,message"+
    (process.argv.includes('--contacts')?',contact':'')+' FROM feedback ORDER BY id DESC LIMIT 100'),null,2));
}else{
  console.table(all(`SELECT day,count(distinct visitor) AS devices,sum(kind='visit') AS visits,sum(kind='start') AS starts,
    sum(kind='import') AS imports,sum(kind='quick') AS quick,sum(kind='full') AS full,
    sum(kind='offer') AS offers,sum(kind='checkout') AS checkout
    FROM events GROUP BY day ORDER BY day DESC LIMIT 30`));
  console.table(all(`WITH cohort AS (SELECT visitor,min(day) AS first FROM events WHERE kind='start' GROUP BY visitor)
    SELECT first,count(*) AS started,
      CASE WHEN date(first,'+1 day')<date('now') THEN sum(EXISTS(SELECT 1 FROM events e WHERE e.visitor=c.visitor AND e.kind='start' AND e.day=date(first,'+1 day'))) END AS day1,
      CASE WHEN date(first,'+7 day')<date('now') THEN sum(EXISTS(SELECT 1 FROM events e WHERE e.visitor=c.visitor AND e.kind='start' AND e.day=date(first,'+7 day'))) END AS day7
    FROM cohort c GROUP BY first ORDER BY first DESC LIMIT 30`));
  console.table(all(`SELECT currency,count(*) AS confirmed,sum(revoked) AS reversed,
    sum(CASE WHEN revoked=0 THEN amount ELSE 0 END) AS unreversed_minor
    FROM orders WHERE until IS NOT NULL GROUP BY currency`));
  console.log('Feedback',all('SELECT count(*) AS n FROM feedback')[0].n);
}
db.close();
