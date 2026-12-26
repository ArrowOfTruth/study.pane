// the Settings window: a key that can't be used or that something else has, a second one, putting them back, and a newer version. And one look, light, whatever Windows is set to
module.exports=async t=>{ const {say,until,byKind,js}=t; const {nativeTheme,ipcMain}=require('electron'); const LIGHT='rgb(227, 223, 212)';
 let v={version:'2026.12.1',newer:'',said:''}; const went=[]; ipcMain.removeHandler('update'); ipcMain.handle('update',(e,go)=>{if(go)went.push(v.newer||'look'); return v}); // as where the pane was installed
 const m=await until(()=>byKind('main')[0]); await until(()=>js(m,"!!document.querySelector('.row')")); await js(m,"pane.settings()"); const s=await until(()=>byKind('settings')[0]); await until(()=>js(s,"!!document.querySelector('[data-k=play]')").catch(()=>0));
 for (const w of [m,s]) say(await js(w,"getComputedStyle(document.body).backgroundColor")===LIGHT&&!await js(w,"matchMedia('(prefers-color-scheme: dark)').matches"),'light');
 say(nativeTheme.themeSource==='light'&&m.getBackgroundColor().toLowerCase()==='#e3dfd4','and what is behind the page',m.getBackgroundColor()); say(/The course folders were read \d+:\d\d [AP]M today/.test(await js(s,"document.getElementById('asof').textContent")),'Settings says how new the list is',await js(s,"document.getElementById('asof').textContent"));
 // the keys
 const said=()=>js(s,'said.textContent'), keys=()=>js(m,'pane.keys()'), on=()=>js(s,'waiting&&waiting.a'), pick=a=>js(s,`document.querySelector('[data-k="${a}"]').click()`);
 const press=o=>js(s,`document.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,...${JSON.stringify(o)}}))`), first=await keys();
 await pick('slides'); await press({key:'Control',ctrlKey:true}); say(await on()==='slides'&&!await said(),'Ctrl by itself is only the start of a key'); await press({key:'Tab'}); say(/can't be used/.test(await said())&&await on()==='slides','Tab is refused, and it goes on waiting',await said());
 await press({key:'q'}); say(!!await until(async()=>(await keys()).slides.join()==='Q')&&!(await keys()).cards.length,'a key another one had is taken from it',await keys()); say(/^Q was a key for "Flashcards"\. It isn't anymore\. Press a second key/.test(await said()),'and it says so',await said());
 await press({key:'x'}); say(!!await until(async()=>(await keys()).slides.join()==='Q,X')&&await on()===null,'and a second key');
 await pick('slides'); await press({key:'Backspace'}); say(!!await until(async()=>!(await keys()).slides.length),'Backspace leaves it with none'); await until(()=>js(s,"document.querySelector('[data-k=slides]').textContent==='None'"));
 for (const a of ['slides','cards']) { await pick('reset.'+a); say(!!await until(async()=>(await keys())[a].join()===first[a].join())&&!!await until(()=>js(s,`document.querySelector('[data-k="reset.${a}"]').disabled`)),'Reset puts it back: '+a); }
 await pick('slides'); await js(s,"dispatchEvent(new Event('blur'))"); say(await on()===null&&(await keys()).slides.join()===first.slides.join(),'going to another window stops the waiting');
 // the tablet follows, or doesn't
 for (const to of [false,true]) { await js(s,"follow.click()"); say(!!await until(async()=>await js(m,'pane.following()')===to)&&await js(s,'follow.checked')===to,'whether the tablet follows: '+to); }
 // a newer version
 const update=()=>js(s,"({has:document.getElementById('has').textContent,button:button.textContent,said:document.getElementById('updated').textContent,shows:!document.getElementById('version').hidden,busy:button.disabled})");
 let u=await update(); say(u.shows&&/^You have 2026\.12\.1\. The pane looks for a newer one/.test(u.has)&&u.button==='Check for update (U)','it says which version this is',u);
 v={...v,said:'You have the newest version.'}; await press({key:'u'}); say(!!await until(async()=>(u=await update()).said===v.said&&!u.busy),'U looks for a newer one',u); v={version:'2026.12.1',newer:'2026.12.2',said:''}; await press({key:'u'});
 say(!!await until(async()=>(u=await update()).button==='Install update (U)')&&/newer version is here: 2026\.12\.2/.test(u.has),'and says when there is one',u); await press({key:'u'}); say(!!await until(()=>went.length===3&&went[2]==='2026.12.2'),'U installs it then',went);
 t.app.exit(0); };
