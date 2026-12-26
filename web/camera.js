import { $,on,icon,setIcon,btn,modal,close,read,store,say,esc,clamp } from './ui.js';
const stopStream=s=>s?.getTracks().forEach(t=>t.stop());
const inputs=async()=> (await navigator.mediaDevices?.enumerateDevices().catch(()=>[])||[]).filter(x=>x.kind==='videoinput');
const front=/front|face|人像|前置|正面/i;
const documentLens=list=>list.find(d=>d.deviceId&&/俯拍|桌面|document|overhead|顶拍/i.test(d.label));

export class Desk {
 constructor(){
   this.mode='off';this.zoom=1;this.r=0;this.x=0;this.y=0;this.base=1;
   this.cam=null;this.aux=null;this.swapped=false;this.task=0;this.dualTask=0;this.permission=false;
   this.preferred=read('camera-id','');this.mini=read('face-id','');
   this.rotation=read('camera-rot',0);this.frozen=false;
   on('live-chip',()=>this.settings());
   on('cam-power',()=>this.cam||this.mode==='loading'?this.stop():this.open());
   on('cam-retry',()=>this.mode==='loading'?this.stop():this.open());
   on('cam-freeze',()=>this.freeze());on('cam-settings',()=>this.settings());
   on('cam-rotate',()=>this.rotate());on('pip',()=>this.swap());
   on('zoom-in',()=>this.scale(this.zoom*1.3));on('zoom-out',()=>this.scale(this.zoom/1.3));
   on('zoom-now',()=>this.home());on('cam-native',()=>this.native());
   $('desk').onresize=()=>this.layout();$('desk').onloadedmetadata=()=>this.layout();
   this.pointer();
   this.observer=new ResizeObserver(()=>this.layout());this.observer.observe($('viewport'));
   window.addEventListener('pagehide',()=>this.stop());
   this.sync();
 }
 get source(){return this.frozen?$('still'):$('desk');}
 dimensions(el=this.source){return [el.videoWidth||el.naturalWidth||el.width,el.videoHeight||el.naturalHeight||el.height];}
 get live(){return this.cam?.getVideoTracks()[0]?.readyState==='live';}
 get visibleForRead(){
   const frame=$('viewport');
   return this.permission&&!!this.live&&!!this.canControl?.()&&!this.swapped&&this.mode==='live'&&!document.hidden&&!$('modal').open&&
     $('desk').srcObject===this.cam&&frame.clientWidth>0&&frame.clientHeight>0;
 }
 status(){
   const [w,h]=this.dimensions();
   return {mode:this.mode,deskLive:!!this.live,hasSecond:!!this.aux,primary:this.swapped?'front':'desk',frozen:this.frozen,
    canRead:this.visibleForRead,zoom:+this.zoom.toFixed(2),rotation:this.r,size:this.live?[w,h]:null};
 }
 async open(device=this.preferred,explicit=false){
   if(this.mode==='loading')return;
   this.stop();const tx=++this.task;
   this.mode='loading';this.sync('正在等待摄像头授权','只申请视频画面，不使用麦克风。');
   try{
     const devices=navigator.mediaDevices;
     if(!devices?.getUserMedia)throw Error('请从本机启动入口打开教室。');
     const before=await inputs();if(tx!==this.task)return;
     const chosen=(explicit?device:before.find(i=>device&&i.deviceId===device)?.deviceId)||documentLens(before)?.deviceId;
     let s=await this.acquire(chosen);
     if(tx!==this.task){stopStream(s);return;}
     // The device labels become available after permission is granted.
     const after=await inputs();
     if(tx!==this.task){stopStream(s);return;}
     const selected=s.getVideoTracks()[0].getSettings().deviceId;
     const other=after.find(i=>device&&i.deviceId===device)||documentLens(after);
     if(!explicit&&other?.deviceId&&other.deviceId!==selected){
       stopStream(s);s=await this.acquire(other.deviceId);
     }
     if(tx!==this.task){stopStream(s);return;}
     this.cam=s;
     const track=s.getVideoTracks()[0];
     track.onended=()=>{if(this.cam===s){this.stop();this.sync('摄像头连接中断','请检查连接，或在摄像头设置中换一台设备。');}};
     $('desk').srcObject=s;
     await $('desk').play();
     if(tx!==this.task)return;
     this.mode='live';this.r=this.rotation;this.home();this.sync();
     const id=track.getSettings().deviceId;
     if(id&&explicit){this.preferred=id;store('camera-id',id);}
     if(front.test(track.label))say('当前是正面镜头，可从取景设置切换到桌面镜头。');
   }catch(e){
     if(tx!==this.task)return;
     this.stop();
     const detail={NotAllowedError:'摄像头权限未开启，请在浏览器和系统设置中允许访问摄像头后重试。',
      NotFoundError:'没有发现摄像头。连接设备后重试，或继续使用白板。',NotReadableError:'设备可能正被其他软件使用，请关闭占用该镜头的预览后重试。',
      OverconstrainedError:'选中的摄像头已不可用，请在摄像头设置中重新选择。',AbortError:'摄像头启动已取消。'};
     this.sync('暂时没有画面',detail[e.name]||e.message||'请检查设备后重试。');
   }
 }
 acquire(device,aux=false){
   const video={width:{ideal:aux?1280:3840},height:{ideal:aux?720:2160},frameRate:{ideal:aux?18:25,max:30}};
   if(device)video.deviceId={exact:device};
   return navigator.mediaDevices.getUserMedia({video,audio:false});
 }
 async second(id){
   if(!this.live)throw Error('请先开启桌面摄像头。');
   this.stopSecond();
   const main=this.cam.getVideoTracks()[0].getSettings().deviceId;
   if(!id||id===main)throw Error('请选择与桌面不同的另一台摄像头。');
   const t=++this.dualTask;
   const s=await this.acquire(id,true);
   if(t!==this.dualTask||!this.live){stopStream(s);return;}
   this.aux=s;
   s.getVideoTracks()[0].onended=()=>{if(this.aux===s){this.stopSecond();this.sync();say('第二台摄像头已断开。');}};
   $('face').srcObject=s;
   try{await $('face').play();}catch(err){if(t===this.dualTask){this.stopSecond();throw err;}return;}
   if(t!==this.dualTask||this.aux!==s){stopStream(s);return;}
   this.mini=id;store('face-id',id);this.sync();
 }
 stopSecond(){
   this.dualTask++;
   if(this.swapped)this.swap();
   stopStream(this.aux);this.aux=null;
   $('face').srcObject=null;$('pip').hidden=true;
 }
 swap(){
   if(!this.aux||!this.cam)return;
   this.releaseFreeze();this.swapped=!this.swapped;
   $('desk').srcObject=this.swapped?this.aux:this.cam;
   $('face').srcObject=this.swapped?this.cam:this.aux;
   for(const v of [$('desk'),$('face')])v.play().catch(()=>{});
   this.r=this.swapped?0:this.rotation;
   this.home();this.sync();
 }
 stop(){
   this.task++;this.stopSecond();
   if(this.permission)this.revoke?.();
   this.permission=false;this.releaseFreeze();
   stopStream(this.cam);this.cam=null;$('desk').srcObject=null;
   this.mode='off';this.r=0;this.home();this.sync();
 }
 sync(msg='',note=''){
   const waiting=this.mode==='loading',live=this.mode==='live',visible=live;
   $('live-chip').hidden=!live;
   const chip=this.permission?'取图已授权':'取景中';
   $('live-chip').querySelector('span').textContent=chip;
   $('live-chip').setAttribute('aria-label',chip+'，管理摄像头');
   $('viewport').hidden=!visible;
   $('desk').hidden=!live||this.frozen;
   $('still').hidden=!this.frozen;
   $('cam-keep').hidden=!this.frozen;
   $('cam-power').hidden=!visible;
   $('cam-power').classList.toggle('is-live',live);
   $('cam-power').innerHTML=icon(live?'camOff':'camera')+(live?'关闭摄像头':'开启摄像头');
   $('pip').hidden=!this.aux;
   $('cam-state').textContent=waiting?'等待授权':!live?'已关闭':this.swapped?'正面镜头':this.permission?'可按需取图':this.aux?'双摄':'实时';
   $('cam-state').title=live?((this.swapped?this.aux:this.cam)?.getVideoTracks()[0]?.label||'摄像头'):'';
   $('cam-state').className='state'+(live?' live':'')+(this.frozen?' frozen':'');
   $('cam-freeze').disabled=!live;
   $('cam-rotate').disabled=!visible;
   setIcon('cam-freeze',this.frozen?'play':'pause',this.frozen?'恢复实时画面':'定格画面');
   $('cam-freeze').setAttribute('aria-pressed',this.frozen);
   $('camera-empty').hidden=visible;$('lens').hidden=!visible;
   $('cam-msg').textContent=msg||'桌面摄像头未开启';
   $('cam-note').textContent=note||'默认仅在本机预览纸面。';
   $('cam-retry').innerHTML=waiting?'取消开启':icon('camera')+'开启摄像头';
    
   requestAnimationFrame(()=>this.layout());
 }
 freeze(){
   if(!this.live)return;
   if(this.frozen)this.releaseFreeze();
   else{
     const v=$('desk'),c=$('still');
     if(!v.videoWidth||v.readyState<2)return say('正在等待第一帧。');
     c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);this.frozen=true;
   }
   this.sync();
 }
 releaseFreeze(){this.frozen=false;$('still').width=0;$('still').height=0;}
 home(){this.zoom=1;this.x=this.y=0;this.layout();}
 rotate(){
   this.r=(this.r+90)%360;
   if(this.live&&!this.swapped){this.rotation=this.r;store('camera-rot',this.rotation);}
   this.home();
 }
 layout(){
   const el=this.source,frame=$('viewport');
   const [w,h]=this.dimensions(el), fw=frame.clientWidth,fh=frame.clientHeight;
   if(!w||!h||!fw||!fh)return;
   const [rw,rh]=this.r%180?[h,w]:[w,h];
   this.base=Math.min(fw/rw,fh/rh);
   const s=this.base*this.zoom;
   const dx=Math.max(0,(rw*s-fw)/2),dy=Math.max(0,(rh*s-fh)/2);
   this.x=clamp(this.x,-dx,dx);this.y=clamp(this.y,-dy,dy);
   el.style.width=w*s+'px';el.style.height=h*s+'px';
   el.style.transform=`translate(-50%,-50%) translate(${this.x}px,${this.y}px) rotate(${this.r}deg)`;
   $('zoom-now').textContent=this.zoom.toFixed(1)+'×';
   $('zoom-out').disabled=this.zoom<=1;
   $('zoom-in').disabled=this.zoom>=8;
   frame.classList.toggle('drag',this.zoom>1);
 }
 scale(value,px=0,py=0){
  const z=clamp(value,1,8);
  this.x=px+(this.x-px)*z/this.zoom;this.y=py+(this.y-py)*z/this.zoom;
  this.zoom=z;
  if(z<=1)this.home();else this.layout();
 }
 native(x=0,y=0){
   if(this.zoom>1){this.home();return;}
   let z=1/(this.base*(window.devicePixelRatio||1));
   if(z<1.05)z=2;
   this.scale(z,x,y);
 }
 pointer(){
   const frame=$('viewport');
   const pt=e=>{const r=frame.getBoundingClientRect();return [e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2];};
   frame.ondblclick=e=>this.native(...pt(e));
   frame.onwheel=e=>{e.preventDefault();this.scale(this.zoom*Math.exp(-e.deltaY*.0018),...pt(e));};
   frame.onkeydown=e=>{
    const vel={ArrowRight:[-48,0],ArrowLeft:[48,0],ArrowDown:[0,-48],ArrowUp:[0,48]}[e.key];
    if(vel){e.preventDefault();this.x+=vel[0];this.y+=vel[1];this.layout();}
    if(e.key==='Enter')this.native();
   };
   const points=new Map();let origin=null;
   const begin=()=>{
     const [p,q]=[...points.values()];
     origin=p?{x:this.x,y:this.y,p,z:this.zoom,len:q?Math.hypot(q[0]-p[0],q[1]-p[1]):0}:null;
   };
   frame.onpointerdown=e=>{if(e.button!==0)return;frame.setPointerCapture(e.pointerId);points.set(e.pointerId,pt(e));begin();};
   frame.onpointermove=e=>{
    if(!points.has(e.pointerId)||!origin)return;
    points.set(e.pointerId,pt(e));const [p,q]=[...points.values()];
    if(q&&origin.len){this.scale(origin.z*Math.hypot(p[0]-q[0],p[1]-q[1])/origin.len,(p[0]+q[0])/2,(p[1]+q[1])/2);}
    else if(this.zoom>1){this.x=origin.x+p[0]-origin.p[0];this.y=origin.y+p[1]-origin.p[1];this.layout();}
   };
   frame.onpointerup=frame.onpointercancel=frame.onlostpointercapture=e=>{points.delete(e.pointerId);begin();};
 }

 snapshot(){
   if(!this.visibleForRead||(!this.frozen&&$('desk').readyState<2))throw Error('没有可读取的桌面画面。请由使用者开启桌面摄像头并允许本次按需取图，确保桌面取景区可见。');
   const src=this.source;
   const [w,h]=this.dimensions();
   if(!w||!h)throw Error('摄像头还没准备好。');
   // Project the on-screen crop into the rotated, native-resolution image.
   this.layout();
   const [rw,rh]=this.r%180?[h,w]:[w,h];
   const vp=$('viewport'),s=this.base*this.zoom;
   const bounds=(pixels,windowSize,delta)=>{
      const half=windowSize/(2*s),mid=pixels/2-delta/s;
      return [Math.max(0,Math.ceil(mid-half-1e-6)),Math.min(pixels,Math.floor(mid+half+1e-6))];
   };
   const [x0,x1]=bounds(rw,vp.clientWidth,this.x),[y0,y1]=bounds(rh,vp.clientHeight,this.y);
   const cw=x1-x0,ch=y1-y0;
   if(cw<1||ch<1)throw Error('请先恢复桌面取景。');
   const c=document.createElement('canvas'),ratio=Math.min(1,2560/Math.max(cw,ch));
   c.width=Math.round(cw*ratio);c.height=Math.round(ch*ratio);
   const cx=c.getContext('2d');
   cx.scale(c.width/cw,c.height/ch);
   cx.translate(rw/2-x0,rh/2-y0);cx.rotate(this.r*Math.PI/180);
   cx.drawImage(src,-w/2,-h/2,w,h);
   const data=c.toDataURL('image/jpeg',.9),cropped=cw<rw||ch<rh;
   say(cropped?'已提供当前放大区域。':'已向本机教学助手提供一张桌面图。');
   return {width:c.width,height:c.height,cropped,frozen:this.frozen,image:data};
 }
 async settings(){
   modal('摄像头设置','<div id="loading-devices" class="empty"><span class="spinner"></span>正在查找本机摄像头…</div>','setup');
   const marker=$('loading-devices');
   let timeout;
   const list=await Promise.race([inputs(),new Promise(resolve=>{timeout=setTimeout(()=>resolve([]),4000);})]);
   clearTimeout(timeout);
   if(!$('modal').open||marker!==$('loading-devices'))return;
   const current=this.cam?.getVideoTracks()[0].getSettings().deviceId||list.find(d=>this.preferred&&d.deviceId===this.preferred)?.deviceId||'';
   const others=list.filter(d=>d.deviceId!==current&&d.deviceId);
   const second=this.aux?.getVideoTracks()[0].getSettings().deviceId||others.find(d=>d.deviceId===this.mini)?.deviceId||others.find(t=>front.test(t.label))?.deviceId;
   const options=(ls,id)=>ls.map((d,i)=>`<option value="${esc(d.deviceId)}" ${d.deviceId===id?'selected':''}>${esc(d.label||'摄像头 '+(i+1))}</option>`).join('');
   const live=this.live;
   modal('摄像头设置',`<div class="dialog-body">
    <p class="note">默认只在本机预览。不会打开麦克风。关闭摄像头或结束课堂会停止两路取景。</p>
    <label>桌面摄像头<select id="select-camera"><option value="">自动选择桌面镜头</option>${options(list.filter(d=>d.deviceId),current)}</select></label>
    <div class="dialog-actions">
      ${live?btn('stop-camera','camOff','关闭取景','risk'):btn('cancel-camera','','取消','soft')}
      ${btn('apply-camera','camera',live?'切换镜头':'开启摄像头','solid')}
    </div>
    ${live?`<div class="settings-row"><div><h3>纸面方向</h3><p class="detail">${this.dimensions().join(' × ')}　·　${this.r}°</p></div>${btn('turn','rotate','旋转 90°')}</div>
    <label>第二个镜头 · 可选<select id="select-face" ${!others.length?'disabled':''}>${others.length?options(others,second):'<option>未检测到第二台摄像头</option>'}</select></label>
    <div class="dialog-actions">${this.aux?btn('remove-face','camOff','关闭小窗','risk'):''}${others.length?btn('add-face','camera',this.aux?'更换小窗':'开启双摄','quiet'):''}</div>
    <label class="check"><input id="consent" type="checkbox" ${this.permission?'checked':''} ${!this.canControl?.()||this.swapped&&!this.permission?'disabled':''}>允许本次 Codex 接口按需查看桌面</label>
    <p class="detail">${!this.canControl?.()?'请先在顶部启用本次 Codex 接口。':this.swapped?'请先切回桌面镜头。':''}请确认主镜头只拍到需要的部分。每次请求只提供一张当前可见区域的图片，不含小窗。正常运行约 90 秒后清除本机临时图。接收图片的外部工具可能另行处理或保存图片。</p>
    <div class="dialog-actions">${btn('cam-save','check','完成','solid')}</div>`:'<p class="detail">首次开启时请允许使用摄像头。开启后可选择第二台摄像头，切换小窗。选择仅在当前窗口有效。</p>'}
   </div>`,'setup');
   on('apply-camera',()=>{
      const id=$('select-camera').value;
      if(!id){this.preferred='';store('camera-id','');}
      close();this.open(id,!!id);
   });
    if(!live){on('cancel-camera',close);return;}
   on('stop-camera',()=>{close();this.stop();});
   on('turn',()=>{this.rotate();close();});
   if($('remove-face'))on('remove-face',()=>{this.stopSecond();this.sync();close();});
   if($('add-face'))on('add-face',async()=>{
    const id=$('select-face').value;close();
    try{await this.second(id);}catch{this.sync();say('第二台摄像头当前不可用，请检查设备是否正被占用。');}
   });
   $('consent').onchange=e=>{this.permission=!!this.live&&!!this.canControl?.()&&e.target.checked&&!this.swapped;if(!this.permission)this.revoke?.();this.sync();};
   on('cam-save',close);
 }
}
