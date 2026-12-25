// one look, light, whatever Windows is set to
module.exports=async t=>{ const {say,until,byKind,js}=t; const {nativeTheme}=require('electron'); const LIGHT='rgb(227, 223, 212)';
 const m=await until(()=>byKind('main')[0]); await until(()=>js(m,"!!document.querySelector('.row')")); await js(m,"pane.settings()"); const s=await until(()=>byKind('settings')[0]); await until(()=>js(s,"!!document.querySelector('[data-k=play]')").catch(()=>0));
 for (const w of [m,s]) say(await js(w,"getComputedStyle(document.body).backgroundColor")===LIGHT&&!await js(w,"matchMedia('(prefers-color-scheme: dark)').matches"),'light');
 say(nativeTheme.themeSource==='light'&&m.getBackgroundColor().toLowerCase()==='#e3dfd4','and what is behind the page',m.getBackgroundColor()); say(/The course folders were read \d+:\d\d [AP]M today/.test(await js(s,"document.getElementById('asof').textContent")),'Settings says how new the list is',await js(s,"document.getElementById('asof').textContent"));
 t.app.exit(0); };
