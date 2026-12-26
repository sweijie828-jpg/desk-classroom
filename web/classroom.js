import { $,all,on,btn,icon,setIcon,modal,close,clamp,store,read,uid,say,initUI } from './ui.js';
import { Whiteboard } from './whiteboard.js';
import { Desk } from './camera.js';

initUI();
const board=new Whiteboard();
const desk=new Desk();
let start=Date.now(), ending=false, focus='';
let activeKey='', guide='', lastCall='', phaseTimer=0, connecting=false;
let connected=false, disposed=false;
let mode=read('theme','day'),width=read('split',46),preferred=width;
const timeLabel=()=>{
 const s=Math.floor((Date.now()-start)/1000);
 return [s>=3600?Math.floor(s/3600):null,Math.floor(s/60)%60,s%60].filter(x=>x!==null).map(x=>String(x).padStart(2,'0')).join(':');
};
setInterval(()=>{if(!ending)$('elapsed').textContent=timeLabel();},1000);
function theme(v){mode=v;document.documentElement.dataset.theme=v;store('theme',v);}
theme(mode);
function size(p){
 const w=$('room').clientWidth,bar=$('split');
 const side=window.innerWidth>=800&&w>690;
 const lo=side?Math.max(26,Math.ceil(31500/w)):26;
 const hi=side?Math.min(65,100-Math.ceil(37500/w)):65;
 width=Math.round(clamp(p,lo,hi)*10)/10;
 $('room').style.setProperty('--left',width+'%');
 bar.setAttribute('aria-valuemin',lo);bar.setAttribute('aria-valuemax',hi);
 bar.setAttribute('aria-valuenow',Math.round(width));
}
size(preferred);
window.addEventListener('resize',()=>size(preferred));
function resize(){
 const bar=$('split');let down=false;
 bar.onpointerdown=e=>{if(e.button!==0)return;down=true;bar.setPointerCapture(e.pointerId);document.body.classList.add('adjusting');};
 bar.onpointermove=e=>{if(down){const b=$('room').getBoundingClientRect();size(100*(e.clientX-b.left)/b.width);}};
 bar.onpointercancel=bar.onlostpointercapture=bar.onpointerup=()=>{down=false;preferred=width;store('split',width);document.body.classList.remove('adjusting');};
 bar.ondblclick=()=>{preferred=46;size(preferred);store('split',preferred);};
 bar.onkeydown=e=>{if(['ArrowRight','ArrowLeft','Enter','Home','End'].includes(e.key)){e.preventDefault();
    size(({ArrowLeft:width-3,ArrowRight:width+3,Enter:46,Home:26,End:65})[e.key]);preferred=width;store('split',width);}};
}
resize();
function courseFocus(which=''){
 focus=which;
 if(focus)document.body.dataset.focus=focus;else delete document.body.dataset.focus;
 for(const [id,name,label] of [['cam-full','camera','桌面取景'],['board-full','right','教学白板']]){
   const full=focus===name;
   setIcon(id,full?'shrink':'expand',full?'恢复分屏（Esc）':'放大'+label);
   $(id).setAttribute('aria-pressed',full);
 }
 if(focus==='right'&&desk.live)say('摄像头仍在取景，可在顶部关闭。');
}
courseFocus();
for(const [id,key] of [['cam-full','camera'],['board-full','right']]){
 on(id,()=>courseFocus(focus===key?'':key));
}

function label(msg=''){
 const enabled=!!activeKey;
 const text=msg||(!connected?'等待连接':enabled?'Codex 已授权':'Codex 接口');
 $('bridge-label').textContent=text;
 $('bridge').setAttribute('aria-label',text+'，管理本次本机控制');
 $('bridge').setAttribute('aria-pressed',enabled);
 $('bridge').classList.toggle('busy',!!msg);
}
async function post(event,key='',data={},keepalive=false){
 const response=await fetch('/ui',{
   method:'POST',cache:'no-store',credentials:'omit',keepalive,
   headers:{'Content-Type':'application/json','X-Classroom-UI':'1'},
   body:JSON.stringify({event,key,...data}),signal:keepalive?undefined:AbortSignal.timeout(16500)
 });
 const result=await response.json();
 if(!result.ok)throw Error(result.error||'连接失败。');
 return result;
}
async function heartbeat(){
 if(disposed)return;
 try{await post('ping');connected=true;}
 catch{connected=false;if(activeKey)disable();}
 if(!activeKey)label();
}
desk.canControl=()=>!!activeKey&&!ending;
desk.revoke=()=>{
 if(activeKey)post('revoke',activeKey,{},true).catch(()=>disable());
};
function disable(){
 const key=activeKey;
 activeKey='';guide='';lastCall='';
 clearTimeout(phaseTimer);label();
 if(desk.permission){desk.permission=false;desk.sync();}
 if(key)return post('disable',key,{},true).catch(()=>{});
}
function status(){
 return {
   ok:true,enabled:true,view:'board',focus:focus==='right'?'board':focus||'split',
   board:board.status(),camera:desk.status()
 };
}
function execute(cmd){
 if(ending||!activeKey)return {ok:false,code:'disabled',error:'本节课尚未启用控制。'};
 if(cmd.action==='status')return status();
 if($('modal').open||board.pending||board.positioned)
    return {ok:false,code:'busy',error:'请等本机用户完成当前操作。'};
 if(cmd.action==='look'){
    if(!desk.visibleForRead)return {ok:false,code:'no_frame',error:'请由使用者开启摄像头并允许本次按需取图，保持桌面取景区可见。'};
    return {ok:true,...desk.snapshot()};
 }
 if(cmd.action==='focus'){
    courseFocus(({board:'right',camera:'camera',split:''})[cmd.target]);
 }else{
    board.command(cmd);
    if(focus==='camera')courseFocus();
 }
 return status();
}
async function listen(key){
 try{
   while(key===activeKey&&!ending&&!disposed){
     const call=await post('poll',key);
     if(key!==activeKey||disposed)break;
     if(!call.cmd)continue;
     let result;
     try{
       const action=call.cmd.action;
       if(!['status','look'].includes(action)&&document.hidden){
         result={ok:false,code:'hidden',error:'桌面课堂已隐藏，请先恢复窗口。'};
       }else result=execute(call.cmd);
       if(result.ok&&action!=='status'){
         clearTimeout(phaseTimer);
         label(action==='look'?'已提供桌面图':action==='focus'?'已切换视图':'已更新板书');
         phaseTimer=setTimeout(()=>label(),1400);
         lastCall=new Date().toLocaleTimeString('zh-CN',{hour12:false})+' · '+action;
         if(action!=='look')await new Promise(resolve=>{
           const fallback=setTimeout(resolve,120);
           requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(fallback);resolve();}));
         });
       }
     }catch(e){result={ok:false,code:'rejected',error:e.message||'操作未完成。'};}
     if(key===activeKey)await post('done',key,{id:call.id,result});
   }
 }catch{
   if(key===activeKey){
     disable();say('本机连接已断开。本次控制和取图授权已关闭。',4400);
     if($('toggle-control')&&$('modal').open)controlDialog();
   }
 }
}
async function enable(){
 if(connecting||activeKey||disposed||ending)return;
 connecting=true;
 const key=uid();
 const btn=$('toggle-control');
 if(btn){btn.disabled=true;btn.textContent='正在连接…';}
 try{
   const info=await post('enable',key);
   if(disposed||ending||!$('modal').open||btn!==$('toggle-control')){
      await post('disable',key,{},true).catch(()=>{});return;
   }
   activeKey=key;connected=true;
   guide=`请通过这台电脑的桌面课堂接口讲解。先执行 python -B -X utf8 "${info.tool}" --port ${info.port} status 查看授权。可用 write、add、mark、new、page、undo、redo 和 focus 分步板书，先看同目录的 CODEX.md。仅当我要求看作业且 camera.canRead 为 true，才用 look 获取一张主镜头图片。`;
   label();listen(key);controlDialog();
   say('本次已授权。摄像头取图仍需单独允许。',3000);
 }catch(e){connected=false;label();if(btn?.isConnected){btn.disabled=false;btn.textContent='重新连接';}say(e.message||'请先启动本机服务。');}
 finally{connecting=false;}
}
function controlDialog(){
 const use=!!activeKey;
 modal('Codex 接口',`<div class="dialog-body">
  <p class="note ${use?'good':''}">${use?'已允许本次本机控制。':'本次控制未开启。白板和取景可以单独使用。'}</p>
  <p>授权后，能读取本机连接文件的工具可以读写本页文字、添加标记、翻页和切换视图。仅在信任这台电脑上的程序时开启。</p>
  <p class="detail">${desk.permission?'本次桌面取图已授权，可在摄像头设置关闭。':'取图默认关闭。要让 Codex 看纸面，请另在摄像头设置中勾选本次取图。'}不申请麦克风。</p>
  ${use?`<label>给本机 Codex 的调用说明<textarea id="codex-guide" rows="4" readonly></textarea></label>
  <div class="dialog-actions">${btn('copy-guide','copy','复制说明','quiet')}</div>
  ${lastCall?`<p class="detail">上次操作　${lastCall}</p>`:''}`:''}
  <p class="detail">此接口不会自动登录或启动 Codex。外部工具处理的数据由其自身的设置和服务条款决定。</p>
  <div class="dialog-actions">${btn('toggle-control','',use?'关闭本次控制':'允许本次控制',use?'risk':'solid')}${btn('control-close','','完成','soft')}</div>
 </div>`,'setup','control-close');
 if(use){
   $('codex-guide').value=guide;
   on('copy-guide',async()=>{
     const field=$('codex-guide');
     try{await navigator.clipboard.writeText(field.value);say('说明已复制，请粘贴到本机 Codex 对话。');}
     catch{field.focus();field.select();say('按 Ctrl + C 复制。');}
   });
 }
 on('toggle-control',async()=>{
    if(!use)return enable();
    const pending=disable();close();await pending;say('本次控制和取图授权已关闭。');
 });
 on('control-close',close);
}
on('bridge',controlDialog);
heartbeat();
setInterval(heartbeat,12500);
window.addEventListener('pagehide',()=>{disposed=true;disable();board.reset();});
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});

function settings(){
 modal('课堂设置',`<div class="dialog-body">
   <div class="settings-row"><h3>外观</h3><div class="choice"><button id="day" aria-pressed="${mode==='day'}">明亮</button><button id="night" aria-pressed="${mode==='night'}">深色</button></div></div>
   <div class="settings-row"><h3>桌面取景</h3>${btn('set-cam','camera',desk.live?'管理镜头':'摄像头设置')}</div>
   <div class="settings-row"><h3>本机接口</h3>${btn('set-control','sliders','Codex 接口')}</div>
   <div class="settings-row"><h3>左右宽度</h3>${btn('reset-split','refresh','恢复分屏')}</div>
   <p class="note">白板只留在当前窗口。刷新、关闭或下课都会清空。需要保留时，请在白板工具里保存本页图片。</p>
   <p class="detail">画笔 P　文字 T　橡皮 E　荧光笔 H<br>撤销 Ctrl + Z　重做 Ctrl + Y　恢复视图 Esc</p>
   <div class="dialog-actions">${btn('ok-settings','check','完成','solid')}</div>
 </div>`,'setup','ok-settings');
 for(const v of ['day','night'])on(v,()=>{
   theme(v);for(const el of ['day','night'])$(el).setAttribute('aria-pressed',el===v);
 });
 on('ok-settings',close);on('set-cam',()=>desk.settings());on('set-control',controlDialog);
 on('reset-split',()=>{preferred=46;size(46);courseFocus();close();});
}
on('settings-open',settings);
function finish(){
 modal('结束本次课堂？',`<div class="dialog-body">
  <p>两路镜头、Codex 接口和本次取图权限都会关闭。所有临时板书将清空，请先保存需要的页面。</p>
  <div class="dialog-actions">${btn('resume','','继续上课','soft')}${btn('end-now','','结束并清空','risk')}</div>
 </div>`,'confirm','resume');
 on('resume',close);
 on('end-now',()=>{
   ending=true;close();disable();desk.stop();board.reset();courseFocus();
   for(const el of all('body>.topbar,body>main'))el.inert=true;
   const end=$('goodbye');end.hidden=false;
   end.innerHTML=`<div class="end-card"><img alt="" src="/assets/book.svg"><h2>本次课堂已结束</h2>
      <p class="detail">用时 ${timeLabel()}，取景和接口已关闭。<br>现在可以直接关闭窗口。</p>
      ${btn('restart','board','开始新课堂','solid')}</div>`;
   on('restart',()=>{
      ending=false;end.hidden=true;end.replaceChildren();
      for(const el of all('body>.topbar,body>main'))el.inert=false;
      start=Date.now();$('elapsed').textContent='00:00';
      $('paper').focus();
   });
   $('restart').focus();
 });
}
on('finish',finish);
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.isComposing||ending||$('modal').open||e.target.closest('input,textarea,select,[contenteditable]'))return;
 const k=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
 if(k==='escape'){
   if(focus)courseFocus();else board.pick('pen');
   return;
 }
 if(focus==='camera'||e.altKey)return;
 if(mod){
   if(k==='z'){e.preventDefault();if(e.shiftKey)board.redo();else board.undo();}
   if(k==='y'){e.preventDefault();board.redo();}
   return;
 }
 if(k==='t'){e.preventDefault();board.editor();return;}
 if(['p','e','h'].includes(k))board.pick({p:'pen',e:'eraser',h:'highlighter'}[k]);
});
