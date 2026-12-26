export const $ = id => document.getElementById(id);
export const all = (s,root=document)=>[...root.querySelectorAll(s)];
export const on=(id,fn)=>$(id).addEventListener('click',fn);
export const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const safeNum=(n,fallback=0)=>Number.isFinite(Number(n))?Number(n):fallback;
const paths={
 camera:'M4 5h10q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM16 10l6-4v12l-6-4',
 camOff:'M2 2l20 20M8 5h6q2 0 2 2v3l6-4v12l-2-1M16 16v1q0 2-2 2H4q-2 0-2-2V7q0-2 2-2',
 board:'M2 4h20M4 4v13h16V4M9 2h6M12 17v2m-3 3 3-3 3 3',
 clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
 settings:'M9.5 4l.7-2h3.6l.7 2 2 .9 2.1-1 2.5 2.6-.9 2.1.8 2 2 .7v3.3l-2 .8-.9 1.8.8 2-2.6 2.4-2-.9-1.9.8-.6 1.7h-3.6l-.8-1.9-1.8-.7-2 .9L3 19l.9-2-.9-2-2-.8v-3.4l2-.7.9-1.9L3 6.4l2.5-2.5 2 1Z M15.7 12.5a3.7 3.7 0 1 1-7.4 0 3.7 3.7 0 1 1 7.4 0',
 rotate:'M21 10A9.1 9.1 0 0 0 5 6L2.5 9M2.5 3v6h6M3 14a9 9 0 0 0 16 4l2.5-3M21.5 21v-6h-6',
 sliders:'M3 6h9m5 0h4M3 18h4m5 0h9M17 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M12 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 expand:'M3 9V4q0-1 1-1h5m6 0h5q1 0 1 1v5M3 15v5q0 1 1 1h5m6 0h5q1 0 1-1v-5',
 shrink:'M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6',
 minus:'M5 12h14',plus:'M5 12h14M12 5v14',target:'M9 3H5Q3 3 3 5v4m12-6h4q2 0 2 2v4M9 21H5q-2 0-2-2v-4m12 6h4q2 0 2-2v-4M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 pen:'M16 3q2-2 4 0l1 1q2 2 0 4L8 21l-6 1 1-6ZM14 5l5 5M3 16l5 5',
 text:'M4 8V4h16v4m-8-4v16m-4 0h8',
 marker:'M4 16 16 3q1-1 2 0l4 4q1 1 0 2L10 21ZM5 17l-3 4h8M8 12l6 5',
 eraser:'m3 13 10-10q1-1 2 0l6 6q1 1 0 2l-10 10H8l-5-5q-1-2 0-3ZM8 8l9 9M11 21h10',
 undo:'M9 4 3 10l6 6M3 10h12a5.5 5.5 0 1 1 0 11h-4',redo:'m15 4 6 6-6 6M21 10H9a5.5 5.5 0 1 0 0 11h4',
 more:'M4 12h.2m7.8 0h.2m7.8 0h.2',left:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7',down:'m5 9 7 7 7-7',up:'m5 15 7-7 7 7',close:'M6 6l12 12M18 6 6 18',
 play:'M6 4q0-2 2-1l13 8q1 1 0 2L8 21q-2 1-2-1Z',pause:'M7.5 5v14M16.5 5v14',stop:'M5 5h14v14H5z',
 snow:'M12 2v20M3.34 7l17.32 10m0-10L3.34 17M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-.7-.8-4M16.8 18.7 16 15l4-.5M4 14.5 8 15l-.8 3.7M17 5.5 16 9.3l4 .7',
 check:'m4 12 5 5L20 6',back:'M20 12H4M11 5l-7 7 7 7',
 remove:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
 arrow:'M4 20 20 4M7 4h13v13',circle:'M22 12a10 8 0 1 1-20 0 10 8 0 1 1 20 0',
 line:'M4 19 20 5',box:'M3 5h18v14H3z',page:'M5 2h9l5 5v15H5ZM14 2v6h5M8 12h8m-8 4h6',
 copy:'M8 8h12v13H8zM15 5V3H4v13h1',spark:'M10 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6',
 info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.2',
 save:'M4 15v5h16v-5M12 3v13M7 11l5 5 5-5',
 refresh:'M5 6A9 9 0 1 1 3 15M4 2v5h5',help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9q0-3 3-3t3 3q0 2-2 3t-1 3M12 18v.1'
};
export function icon(n){
 return `<svg class="ico ico-${n}" viewBox="0 0 24 24" aria-hidden="true" fill="${n==='marker'?'#ffd239':'none'}" stroke="currentColor" stroke-width="${n==='more'?4:n==='pause'?3.7:1.95}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[n]||paths.help}"/></svg>`;
}
export function glyphs(root=document){all('[data-i]',root).forEach(i=>i.innerHTML=icon(i.dataset.i));}
export function setIcon(id,name,label){
 const el=$(id);
 if(label){el.title=label;el.setAttribute('aria-label',label);}
 el.innerHTML=icon(name);
}
export function btn(id,n,label,cls='soft'){
 return `<button type="button" id="${id}" class="${cls}">${n?icon(n):''}${esc(label)}</button>`;
}
let timer;
export function say(s,ms=2700){
 clearTimeout(timer);
 $('toast').textContent=s;$('toast').hidden=false;
 if($('modal').open && !$('modal').contains($('toast'))) $('modal').append($('toast'));
 else if(!$('modal').open&&$('modal').contains($('toast')))document.body.append($('toast'));
 timer=setTimeout(()=>$('toast').hidden=true,ms);
}
export function close(){if($('modal').open)$('modal').close();}
export function modal(title,html,kind='',focus=''){
 const d=$('modal'); d.className=kind;
 $('dialog-title').textContent=title;
 $('dialog-content').innerHTML=html;
 if(!d.open)d.showModal();
 $('dialog-content').scrollTop=0;
 if(focus)$(focus)?.focus({preventScroll:true});
}
// Per-window preferences and draft data only. No on-disk classroom history.
const prefs=new Map();
export const read=(key,fallback)=>prefs.get(key)??fallback;
export function store(key,value){prefs.set(key,value);}
export function drop(key){prefs.delete(key);}
export const uid=()=>crypto.randomUUID();
export function initUI(){
 glyphs();on('dismiss',close);
 $('modal').addEventListener('click',e=>{
   if(e.target!==$('modal'))return;
   const b=$('modal').getBoundingClientRect();
   if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close();
 });
 $('modal').addEventListener('close',()=>{if(!$('modal').open){$('dialog-content').innerHTML='';document.body.append($('toast'));}});
}
