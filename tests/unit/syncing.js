// The computer's own syncing (windows/syncing.js, cloud.js, onedrive.js, live.js), with a stand-in for Microsoft on this computer. tests/sync/computer/fuzz.js does the same at random, for much longer.
'use strict';
const test = require('node:test'), { assert, fs, os, path, PANE } = require('../runners/unit.kit.js');
const { Fake, round } = require('../sync/computer/fuzz.js'), { server } = require('../sync/computer/server.js');
const { Cloud, Quick, decide, day, dayOf } = require('../../windows/cloud.js'), { Drive } = require('../../windows/onedrive.js'), { Live } = require('../../windows/live.js'), { Syncing, kind } = require('../../windows/syncing.js');
const until = async (f, w) => { for (let i = 0; i < 200; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 50)); } throw new Error('never: ' + w); };

test('for each file, what is done follows from what both sides had the last time they were the same', () => {
  const all = { 'a a a': 'same', 'a a b': 'down', 'b a a': 'up', 'b a c': 'ask', '- a a': 'remove', 'a a -': 'drop', '- a b': 'down', 'b a -': 'up', '- - a': 'down', 'a - -': 'up', 'a - b': 'ask', 'a - a': 'same', '- a -': 'forget' };
  for (const [k, want] of Object.entries(all)) assert.equal(decide(...k.split(' ').map(x => x === '-' ? null : x)), want, k);
});

test('one that changed in two places is asked about, nothing is touched until you choose, and each choice does what it says', async () => {
  for (const pick of ['mine', 'theirs', 'both']) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asks.')), root = path.join(d, 'r'), f = new Fake(() => 0.9), at = path.join(root, 'k/w.pdf');
    fs.mkdirSync(root);
    f.put('T/k/w.pdf', Buffer.from('first'), 1.7e12);
    const c = new Cloud({ root, keep: path.join(d, 'k'), drive: f, where: 'T' });
    await c.run();
    fs.writeFileSync(at, 'mine');
    f.put('T/k/w.pdf', Buffer.from('theirs'), 1.8e12);
    for (let n = 0; n < 2; n++) {
      const q = (await c.run()).asks['k/w.pdf'];
      assert.ok(q && !q.pick);
      assert.equal(fs.readFileSync(at, 'utf8') + f.files('T').get('k/w.pdf'), 'minetheirs');
    }
    const q = c.state.asks['k/w.pdf'];
    assert.equal(c.choose('k/w.pdf', pick, 'x', q.there), false);
    assert.equal(c.choose('k/w.pdf', pick, q.here, q.there), true);
    await c.run();
    const want = pick === 'mine' ? { 'k/w.pdf': 'mine' } : pick === 'theirs' ? { 'k/w.pdf': 'theirs' } : { 'k/w.copy.2.pdf': 'mine', 'k/w.pdf': 'theirs' };
    assert.deepEqual(Object.fromEntries([...f.files('T')].map(([p, b]) => [p, String(b)]).sort()), want);
    for (const [p, s] of Object.entries(want)) assert.equal(fs.readFileSync(path.join(root, p), 'utf8'), s);
    if (pick !== 'both') assert.deepEqual(c.copies().map(x => fs.readFileSync(x.file, 'utf8')), [pick === 'mine' ? 'theirs' : 'mine'], 'the other one stays for a while');
    fs.rmSync(d, { recursive: true });
  }
});

test('an older copy goes after 30 days, and nothing else in that folder ever does', () => {
  const t = Date.now();
  assert.equal(dayOf(day(t)), t);
  assert.equal(dayOf('notes'), Infinity);
});

test("the whole books and the saved vids are what can stay in OneDrive only, and nothing that's yours", () => {
  for (const [p, k] of Object.entries({ 'kite.101/source/reading/hale/chapters/ch.18.pdf': 'books', 'kite.101/source/reading/hale/readme.md': '', 'kite.101/_untracked/source/vids/lec/ch.18/x/v.mkv': 'vids', 'kite.101/product/wkshts/lec/ch.18/w.wksht.pdf': '', 'study.pane/cloud.sync/progress/devices/a/x.json': '', 'kite.101/product/notes/lec/n.notes.pdf': '' })) assert.equal(kind(p), k, p);
});

test('the new folder is filled from the one beside it, and only what is exactly the same counts', async () => { const d=fs.mkdtempSync(path.join(os.tmpdir(),'near.')),near=path.join(d,'old'),root=path.join(d,'new'); fs.mkdirSync(root,{recursive:true}); const f=new Fake(()=>0.9); let got=0; const dl=f.download.bind(f); f.download=(...a)=>{got++;return dl(...a);};
 for(let i=0;i<30;i++){ const p=`a/f${i}.md`,b=Buffer.from(`text ${i}`.padEnd(5000)); f.put(`T/${p}`,b,1.7e12); if(i<25){ fs.mkdirSync(path.join(near,'a'),{recursive:true}); fs.writeFileSync(path.join(near,p),i===3?Buffer.from('other'.padEnd(5000)):b); } }
 const s=()=>fs.readdirSync(path.join(near,'a')).map(x=>fs.readFileSync(path.join(near,'a',x),'utf8')).join(); const was=s();
 const c=new Cloud({root,keep:path.join(d,'k'),drive:f,where:'T',near}); const r=await c.run(); assert.equal(r.came,30); assert.equal(got,6); assert.equal(s(),was);
 for(const [p,b] of f.files('T')) assert.ok(fs.readFileSync(path.join(root,p)).equals(b)); fs.rmSync(d,{recursive:true}); 
});

test("what isn't kept on this computer stays in OneDrive, and is fetched when it's opened", async () => { const d=fs.mkdtempSync(path.join(os.tmpdir(),'kept.')),root=path.join(d,'r'); fs.mkdirSync(root); const f=new Fake(()=>0.9); let on=true;
 for(let i=0;i<40;i++) f.put(`T/k/source/b${i}.pdf`,Buffer.from(`b${i}`),1.7e12); f.put('T/k/product/w.md',Buffer.from('w'),1.7e12);
 const make=()=>new Cloud({root,keep:path.join(d,'k'),drive:f,where:'T',kept:p=>on||!p.includes('/source/')}); let c=make(); await c.run(); assert.equal(fs.readdirSync(path.join(root,'k/source')).length,40);
 fs.writeFileSync(path.join(root,'k/source/b7.pdf'),'changed here'); on=false; await c.run();
 assert.equal(f.files('T').size??[...f.files('T')].length,41); assert.equal([...f.files('T')].find(([p])=>p.endsWith('b7.pdf'))[1].toString(),'changed here');
 await c.run(); const left=fs.existsSync(path.join(root,'k/source'))?fs.readdirSync(path.join(root,'k/source')):[]; assert.deepEqual(left,[]); assert.equal(c.state.many||null,null); assert.equal([...f.files('T')].length,41);
 c=make(); await c.run(); assert.equal([...f.files('T')].length,41); const l=await c.lend('k/source/b3.pdf',path.join(d,'lent')); assert.equal(fs.readFileSync(l,'utf8'),'b3'); assert.equal(await c.lend('k/source/b3.pdf',path.join(d,'lent')),l);
 on=true; await c.run(); assert.equal(fs.readdirSync(path.join(root,'k/source')).length,40); fs.rmSync(d,{recursive:true}); 
});

test('signing in, large and empty files, a rename as a move, being told to wait, the live line, and a sign-in that is over', async () => {
 const s=await server({page:3}); let tok=null; const kept={get:()=>tok,set:t=>{tok=t;}}, d=new Drive({fetch,kept,test:s.test});
 const TOP='edu/current', dir=fs.mkdtempSync(path.join(os.tmpdir(),'five.')), root=path.join(dir,'c'), keep=path.join(dir,'k'); fs.mkdirSync(root);
 const page=d.signIn(); assert.equal(await d.finish(s.yes(page).replace(/state=.*/,'state=x')),false); assert.equal(await d.finish(s.yes(page)),true); assert.ok(tok); assert.equal(await d.finish(s.yes(page)),false);
 for(let i=0;i<8;i++) s.fake.put(`${TOP}/a/n ${i} é#.md`,Buffer.from(`f${i}`),1.7e12+i*1000);
 s.fake.put(`${TOP}/study.pane/snapshot.json`,Buffer.from('{}'),1.7e12);
 assert.deepEqual(await d.named('snapshot.json'),[`${TOP}/study.pane/snapshot.json`]);
 const c=new Cloud({root,keep,drive:d,where:TOP}); let r=await c.run(); assert.equal(r.came,9);
 const big=Buffer.alloc(23_000_000,7); big[5]=1; fs.mkdirSync(path.join(root,'a/new'),{recursive:true}); fs.writeFileSync(path.join(root,'a/new/big.pdf'),big); fs.writeFileSync(path.join(root,'a/empty.txt'),''); fs.rmSync(path.join(root,'a/n 1 é#.md')); fs.renameSync(path.join(root,'a/n 2 é#.md'),path.join(root,'a/moved.md'));
 s.passes.clear(); // the hour is over
 r=await c.run(); assert.equal(r.went,4); const f=s.fake.files(TOP); assert.ok(f.get('a/new/big.pdf').equals(big)); assert.equal(f.get('a/empty.txt').length,0); assert.ok(!f.has('a/n 1 é#.md')&&!f.has('a/n 2 é#.md')&&f.get('a/moved.md').toString()==='f2'); assert.equal(s.asked.filter(x=>x.startsWith('PATCH')).length,1);
 const n=s.asked.length; await c.run(); 
 s.say=(q,p)=>p.includes('delta')?[429,{}, {'retry-after':'100'}]:null; await assert.rejects(c.run(),/wait 100 seconds/); const m=s.asked.length; await assert.rejects(c.run(),/wait/); assert.equal(s.asked.length,m); s.say=null; d.hold=0;
 let news=0, on=0; const l=new Live({address:()=>d.live(),news:()=>news++,state:x=>{on=x;},first:50}); l.start(); await new Promise(r=>setTimeout(r,400)); assert.equal(on,true); s.tell(); await new Promise(r=>setTimeout(r,100)); assert.equal(news,2); for(const k of s.sockets) k.destroy(); await new Promise(r=>setTimeout(r,500)); assert.equal(on,true); assert.equal(news,3); l.end();
 s.refresh='other'; s.passes.clear(); await assert.rejects(c.run(),/sign in again: It is over\.$/); assert.equal(tok,null);
 s.close(); fs.rmSync(dir,{recursive:true}); 
});

test('from the old folder to the new one and back, many files gone at once, and moved to another folder', async () => { const s=await server(),d=fs.mkdtempSync(path.join(os.tmpdir(),'syncing.')),old=path.join(d,'old'),mine=path.join(d,'mine'),setting=path.join(d,'set.json'); let tok=null;
 const T='edu/current',put=(p,x)=>{s.fake.put(`${T}/${p}`,Buffer.from(x),1.7e12);fs.mkdirSync(path.dirname(path.join(old,p)),{recursive:true});fs.writeFileSync(path.join(old,p),x);};
 put('study.pane/cloud.sync/tablet/snapshot.json','{}'); for(let i=0;i<40;i++)put(`k/product/f${i}.md`,`t${i}`);
 const drive=new Drive({fetch,kept:{get:()=>tok,set:t=>{tok=t}},test:s.test}); const make=()=>new Syncing({drive,live:o=>new Live({...o,first:50}),keep:path.join(d,'keep'),old,mine,setting,rules:{made:p=>p.endsWith('snapshot.json')}}); let y=make();
 y.fill(); assert.equal(y.s.step,'off'); await drive.finish(s.yes(drive.signIn())); y.fill(); await until(()=>y.s.step==='ready','filled'); assert.equal(s.asked.filter(a=>a.startsWith('GET /data')).length,0);
 fs.writeFileSync(path.join(old,'k/product/late.md'),'not up yet'); assert.deepEqual(await y.use(),['k/product/late.md']); assert.ok(!fs.existsSync(setting)); s.fake.put(`${T}/k/product/late.md`,Buffer.from('not up yet'),1.7e12);
 assert.deepEqual(await y.use(),[]); assert.equal(JSON.parse(fs.readFileSync(setting)).courses,mine);
 fs.writeFileSync(path.join(mine,'k/product/new.md'),'mine'); const t=Date.now(); await until(()=>s.fake.look(`${T}/k/product/new.md`),'up');  await until(()=>!y.going&&y.line.on,'rest');
 s.fake.put(`${T}/k/product/f1.md`,Buffer.from('tablet'),1.7e12); const u=Date.now(); s.tell(); await until(()=>fs.readFileSync(path.join(mine,'k/product/f1.md'),'utf8')==='tablet','down'); 
 await until(()=>!y.going,'rest'); for(let i=2;i<40;i++) fs.rmSync(path.join(mine,`k/product/f${i}.md`)); await until(()=>y.status().many,'asked'); assert.equal(y.status().many.files.length,38); assert.ok(s.fake.look(`${T}/k/product/f5.md`)); y.chooseMany('no'); await until(()=>fs.existsSync(path.join(mine,'k/product/f39.md'))&&!y.going,'back'); assert.equal(y.status().many,null);
 assert.deepEqual((await y.back()).sort(),['k/product/f1.md','k/product/new.md']); fs.cpSync(mine,old,{recursive:true}); assert.deepEqual(await y.back(),[]); assert.ok(!fs.existsSync(setting));
 assert.deepEqual(await y.use(),[]); y.want('books',false); assert.equal(y.s.off.join(),'books'); y.want('books',true); const to=path.join(d,'other'); assert.match(await y.move(path.join(mine,'in')),/isn't in/); assert.equal(await y.move(to),''); assert.equal(JSON.parse(fs.readFileSync(setting)).courses,to); assert.equal(fs.readFileSync(path.join(to,'k/product/f1.md'),'utf8'),'tablet'); y=make(); assert.equal(y.s.mine,to); await y.clear(async f=>fs.rmSync(f,{recursive:true})); assert.ok(!fs.existsSync(mine)); y.start(); await until(()=>y.last&&!y.going,'after the move'); assert.equal(y.trouble,''); assert.equal(s.fake.look(`${T}/k/product/f1.md`)!=null,true); y.s.since-=15*864e5; assert.deepEqual(await y.back(),['the two weeks are over']); y.stop(); y=make(); assert.equal(y.s.step,'on'); y.start(); await until(()=>y.last,'again'); await y.end(); s.close(); await new Promise(r=>setTimeout(r,200)); fs.rmSync(d,{recursive:true,force:true});  
});

test('the folder you chose is the one the pane and its scripts use, and one with no course in it never is', () => {
  const cp = require('child_process'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'chosen.')), at = path.join(d, 'courses'), env = { ...process.env, USERPROFILE: d, HOME: d };
  delete env.STUDY_PANE_COURSES;
  fs.mkdirSync(path.join(d, 'study.pane'));
  fs.writeFileSync(path.join(d, 'study.pane/courses.folder.json'), JSON.stringify({ courses: at }));
  const js = () => cp.execFileSync(process.execPath, ['-e', `process.stdout.write(String(require(${JSON.stringify(path.join(PANE, 'windows/where.js'))}).HOME))`], { env, encoding: 'utf8' });
  const py = () => cp.execFileSync('python', ['-c', `import sys; sys.path.insert(0, ${JSON.stringify(path.join(PANE, 'course.tools'))}); import where; print(where.HOME, end='')`], { env: { ...env, PYTHONDONTWRITEBYTECODE: '1' }, encoding: 'utf8' });
  assert.notEqual(js(), at);
  assert.notEqual(py(), at);
  fs.mkdirSync(path.join(at, 'kite.101/agent/course'), { recursive: true });
  fs.writeFileSync(path.join(at, 'kite.101/agent/course/course.json'), '{}');
  assert.equal(js(), at);
  assert.equal(py(), at);
  fs.rmSync(d, { recursive: true });
});

test('at random, for a few rounds: nothing anyone wrote is lost', async () => { for (let i = 0; i < 12; i++) await round(Date.now() % 1e6 + i); });
