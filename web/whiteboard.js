import { $,all,on,icon,btn,modal,close,esc,clamp,read,store,say,safeNum } from './ui.js';

import { textSVG,lengthOf,savePage } from './notation.js';

const WIDTH=1000,HEIGHT=675,MAX_PAGES=48;
const colors=['ink','blue','red','green','amber'];
const tools=['pen','eraser','highlighter','circle','arrow','box','line','type'];
const toolNames={pen:'画笔',eraser:'橡皮擦',highlighter:'荧光笔',circle:'圈重点',arrow:'箭头',box:'方框',line:'直线',type:'文字'};
const blank=()=>({items:[]});
const color=c=>'var(--'+(colors.includes(c)?c:'ink')+')';
function nib(d,w=10,ink='ink',extra=''){
 return `<path d="${d}" stroke="${color(ink)}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
}
function itemSVG(m){
 const {x,y,u,v,w=6,c='ink',kind:k}=m, paint=color(c);
 if(k==='text')return textSVG(m,paint);
 if(k==='circle')return `<ellipse cx="${(x+u)/2}" cy="${(y+v)/2}" rx="${Math.abs(u-x)/2}" ry="${Math.abs(v-y)/2}" fill="none" stroke="${paint}" stroke-width="${w}"/>`;
 if(k==='box')return `<rect x="${Math.min(x,u)}" y="${Math.min(y,v)}" width="${Math.abs(u-x)}" height="${Math.abs(v-y)}" rx="12" fill="none" stroke="${paint}" stroke-width="${w}"/>`;
 if(k==='line'||k==='arrow'){
  const a=Math.atan2(v-y,u-x),size=Math.min(5*w+4,Math.hypot(v-y,u-x)*.55);
  const end=theta=>[u-size*Math.cos(a+theta),v-size*Math.sin(a+theta)].join(' ');
  return nib(`M${x} ${y}L${u} ${v}`+(k==='arrow'?`M${end(-.53)}L${u} ${v}L${end(.53)}`:''),w,c);
 }
 let d=`M${m.pts[0].join(' ')}`;
 const pts=m.pts;
 if(pts.length===1)d+='l.1 .1';
 for(let j=1;j<pts.length-1;j++){
  const [a,b]=pts[j], [e,f]=pts[j+1];
  d+=`Q${a} ${b} ${(a+e)/2} ${(b+f)/2}`;
 }
 d+='L'+pts.at(-1).join(' ');
 return k==='highlighter'?`<path d="${d}" fill="none" stroke="#ffcb11" stroke-width="${w}" opacity=".46" stroke-linejoin="round" stroke-linecap="round"/>`:nib(d,w,c);
}

function lines(value,width,size,hand=false){
 const out=[];
 for(const input of value.split('\n')){
   let line='';
   for(const part of input.match(/\\frac\{[^{}]+\}\{[^{}]+\}|[A-Za-z0-9'.]+|./gu)||[]){
     const measure=s=>lengthOf(s,size,hand);
     if(line&&measure(line+part)>width){out.push(line);line='';}
     if(measure(part)>width){
       for(const ch of part){if(line&&measure(line+ch)>width){out.push(line);line='';}line+=ch;}
     }else line+=part;
   }
   out.push(line);
 }
 return out;
}
function expr(s){
 return String(s).replace(/\\times/g,'×').replace(/\\div/g,'÷').replace(/\\sqrt\{([^{}]+)\}/g,'√($1)').replace(/\\pi\b/g,'π')
 .replace(/\^2(?!\d)/g,'²').replace(/\^3(?!\d)/g,'³').replace(/\\square/g,'□');
}

export class Whiteboard {
 constructor(){
   this.stack=[];this.redoStack=[];this.color='ink';this.width=6;
   this.paper=$('paper');this.svg=$('writing');
   on('save-top',e=>savePage(this,e.currentTarget));
   this.doc={pages:[blank()],index:0};
   this.grid=read('paper','dots');
   this.tool='pen';
   on('pen',()=>this.pick('pen'));on('eraser',()=>this.pick('eraser'));on('highlighter',()=>this.pick('highlighter'));
   on('type',()=>this.editor());on('more',()=>this.menu());on('undo',()=>this.undo());on('redo',()=>this.redo());
   on('pages',()=>this.showPages());
   on('new-page',()=>this.newPage());on('prev-page',()=>this.page(this.doc.index));on('next-page',()=>this.page(this.doc.index+2));
   for(const el of all('[data-color]'))el.onclick=()=>{this.color=el.dataset.color;this.pick(['eraser','highlighter','type'].includes(this.tool)?'pen':this.tool);};
   this.pointer();
   this.pick('pen');this.render();
 }
 get current(){return this.doc.pages[this.doc.index];}
 get empty(){return !this.current.items.length;}
 render(){
   this.abortStroke();
   const page=this.current;
   this.svg.innerHTML=`<g id="marks">${page.items.map(m=>'<g>'+itemSVG(m)+'</g>').join('')}</g><g id="draft"></g>`;
   this.svg.setAttribute('aria-label',this.description()||'空白页，可输入文字或手写');
   $('board-space').className='board-space '+this.grid;
   $('pages').textContent=(this.doc.index+1)+' / '+this.doc.pages.length;
   $('prev-page').disabled=this.doc.index===0;
   $('next-page').disabled=this.doc.index===this.doc.pages.length-1;
   $('undo').disabled=!this.stack.length;
   $('redo').disabled=!this.redoStack.length;
   $('new-page').disabled=this.doc.pages.length>=MAX_PAGES;
   $('board-hint').hidden=!this.empty;
   $('save-top').disabled=this.empty;
 }
 description(page=this.current){
   return page.items.filter(x=>x.kind==='text').map(x=>x.text).join('\n');
 }
 status(){
   return {page:this.doc.index+1,pages:this.doc.pages.length,text:this.description(),marks:this.current.items.length,tool:this.tool};
 }
 change(next){
   this.stack.push(this.doc);if(this.stack.length>90)this.stack.shift();this.redoStack=[];
   this.doc=next;this.render();
 }
 set(page){const pages=this.doc.pages.slice();pages[this.doc.index]=page;this.change({pages,index:this.doc.index});}
 append(items){this.set({...this.current,items:[...this.current.items,...items]});}
 newPage(pg=blank()){
   if(this.doc.pages.length>=MAX_PAGES){say('本次已用满 48 页，可清空一页后继续。');return false;}
   const pages=this.doc.pages.concat(pg);this.change({pages,index:pages.length-1});return true;
 }
 page(no){
   if(!Number.isInteger(no)||!this.doc.pages[no-1])throw Error('没有这一页板书。');
   this.doc={...this.doc,index:no-1};this.render();
 }
 clear(){if(!this.empty)this.set(blank());}
 reset(){
   this.stack=[];this.redoStack=[];this.doc={pages:[blank()],index:0};this.render();this.pick('pen');
 }
 undo(){if(!this.stack.length)return false;this.redoStack.push(this.doc);this.doc=this.stack.pop();this.render();return true;}
 redo(){if(!this.redoStack.length)return false;this.stack.push(this.doc);this.doc=this.redoStack.pop();this.render();return true;}
 pick(mode){
   if(!tools.includes(mode))return;
   this.abortStroke();
   if(mode!=='type')this.positioned=null;
   this.tool=mode;this.paper.dataset.tool=mode;
   for(const id of ['pen','eraser','highlighter','type'])$(id).setAttribute('aria-pressed',id===mode);
   for(const b of all('[data-color]'))b.setAttribute('aria-pressed',b.dataset.color===this.color&&!['eraser','highlighter'].includes(mode));
   $('more').setAttribute('aria-pressed',['line','arrow','box','circle'].includes(mode));
 }
 write(cmd){
   const value=expr(cmd.text??'').trim();
   if(!value||value.length>650)throw Error('每次请输入 1 到 650 字。');
   const replace=cmd.action==='write';
   const centered=!!cmd.center;
   let size=clamp(safeNum(cmd.size,replace?64:51),24,122);
   const x=clamp(safeNum(cmd.x,centered?500:68),20,915);
   const space=centered?Math.min(x,1000-x)*2-32:960-x;
   if(space<45)throw Error('起笔位置太靠右。');
   let start=cmd.y!==undefined?clamp(safeNum(cmd.y),35,650):replace?126:
           this.current.items.reduce((t,m)=>Math.max(t,(m.kind==='text'?m.y+m.size*.48:Math.max(m.v||0,m.y||0))+size*1.08),112);
   let rows=lines(value,space,size,cmd.hand);
   while(size>27&&(start+size*1.48*(rows.length-1)>643 || space<size)){
     size-=3;rows=lines(value,space,size,cmd.hand);
   }
   let turn=false;
   if(start+size*1.48*(rows.length-1)>650&&!replace&&cmd.y===undefined){
      turn=true;start=96;size=clamp(safeNum(cmd.size,50),24,92);rows=lines(value,space,size,cmd.hand);
      while(size>27&&start+size*1.48*(rows.length-1)>643){size-=3;rows=lines(value,space,size,cmd.hand);}
   }
   const fraction=value.includes('\\frac{');
   if(start+size*1.48*(rows.length-1)+size*(fraction?.46:.22)>674||start<size*(fraction?1.1:.88)||space<size*.85)throw Error('板书放不下，请分两次写或把文字移到页内。');
   const items=rows.map((text,i)=>({kind:'text',text,x,y:start+i*size*1.48,size,center:centered,
      c:colors.includes(cmd.color)?cmd.color:replace?'ink':this.color,hand:!!cmd.hand}));
   if(turn||(replace&&!this.empty&&!cmd.replace)){
     if(!this.newPage({items}))throw Error('已用满板书页。');
   }else if(replace)this.set({items});
   else this.append(items);
 }
 mark(cmd){
  if(!['circle','box','arrow','line','highlighter'].includes(cmd.shape))throw Error('可用 circle、box、line、highlighter 或 arrow。');
  const [x,y,u,v]=(cmd.points||[]).map(Number);
  if(![x,y,u,v].every(Number.isFinite)||Math.min(x,y,u,v)<0||Math.max(x,u)>WIDTH||Math.max(y,v)>HEIGHT)throw Error('坐标应在 1000 × 675 画布内。');
  this.append([{x,y,u,v,kind:cmd.shape,w:cmd.shape==='highlighter'?34:clamp(safeNum(cmd.width,6),2,20),
    c:colors.includes(cmd.color)?cmd.color:'red',pts:[[x,y],[u,v]]}]);
 }

 abortStroke(){
   if(!this.pending)return;
   this.pending=null;
   $('draft')?.replaceChildren();
   for(const g of $('marks')?.children||[])g.style.display='';
 }
 point(e){
   const a=new DOMPoint(e.clientX,e.clientY).matrixTransform(this.svg.getScreenCTM().inverse());
   return [Math.round(a.x),Math.round(a.y)];
 }
 erase(x,y){
   const p=this.pending, root=$('marks');
   for(let j=root.children.length-1;j>=0;j--){
     if(p.erase.has(j))continue;
     const g=root.children[j],b=g.getBBox();
     if(x<b.x-13||y<b.y-13||x>b.x+b.width+13||y>b.y+b.height+13)continue;
     const shape=g.firstElementChild;
     let hit=shape.tagName==='text'||shape.classList.contains('notation');
     if(shape.isPointInStroke){
       for(const [u,v] of [[0,0],[0,-7],[0,7],[-7,0],[7,0],[5,5],[5,-5],[-5,5],[-5,-5]]){
         if(shape.isPointInStroke(new DOMPoint(x+u,y+v))){hit=true;break;}
       }
     }
     if(hit){p.erase.add(j);g.style.display='none';break;}
   }
 }
 pointer(){
   const svg=this.svg;
   svg.onpointerdown=e=>{
    if(e.button!==0||this.pending||!e.isPrimary)return;
    const [x,y]=this.point(e);
    if(x<0||y<0||x>WIDTH||y>HEIGHT){say('请在白板中央书写。');return;}
    if(this.tool==='type'){
      if(!this.positioned){this.editor();return;}
      try{
        if(x>915||y+this.positioned.size>650)throw Error('这里离纸边太近，请换一个位置。');
        this.write({...this.positioned,x,y:y+this.positioned.size});
        this.pick('pen');
      }catch(err){say(err.message+' 可再点一次，或按 Esc 取消。');}
      return;
    }
    svg.setPointerCapture(e.pointerId);
    const m={x,y,u:x,v:y,kind:this.tool,w:this.tool==='highlighter'?33:this.width,c:this.color,pts:[[x,y]]};
    this.pending={id:e.pointerId,m,erase:new Set()};
    if(this.tool==='eraser')this.erase(x,y);
    else $('draft').innerHTML=itemSVG(m);
   };
   const track=e=>{
    const p=this.pending;if(!p||p.id!==e.pointerId)return;
    const [a,b]=this.point(e),x=clamp(a,0,WIDTH),y=clamp(b,0,HEIGHT);
    if(this.tool==='eraser'){this.erase(x,y);return;}
    const m=p.m;
    if(Math.hypot(x-m.u,y-m.v)<1.4)return;
    if(m.kind==='pen'||m.kind==='highlighter'){
      m.pts.push([x,y]);
      if(m.pts.length>2000)m.pts=m.pts.filter((_,i)=>i%2===0);
    }
    m.u=x;m.v=y;
    $('draft').innerHTML=itemSVG(m);
   };
   svg.onpointermove=track;
   svg.onpointerup=e=>{
     const p=this.pending;
     if(!p||p.id!==e.pointerId)return;
     track(e);this.pending=null;$('draft').replaceChildren();
     if(this.tool==='eraser'){
       if(p.erase.size)this.set({...this.current,items:this.current.items.filter((_,i)=>!p.erase.has(i))});
     }else if(p.m.kind==='pen'||p.m.kind==='highlighter'||Math.hypot(p.m.x-p.m.u,p.m.y-p.m.v)>3)this.append([p.m]);
   };
   svg.onpointercancel=svg.onlostpointercapture=()=>this.abortStroke();
 }
 editor(){
   modal('写文字或算式',`<form class="dialog-body" id="add-text">
   <textarea id="typed" maxlength="650" rows="3" placeholder="输入文字、算式或一段提示" aria-label="板书内容" required></textarea>
   <div class="ticks">${['＋','−','×','÷','＝','□','≈','π','²','³','√','°','分数'].map(c=>`<button type="button">${c}</button>`).join('')}</div>
   <div class="settings-row"><label for="type-size">字号</label><input id="type-size" type="range" min="28" max="102" step="2" value="54"><output id="size-val">54</output></div>
   <label class="check"><input id="hand" type="checkbox" checked>使用楷体</label>
   <div class="settings-row"><label for="where">位置</label><select id="where"><option value="append" selected>接在当前内容下方</option><option value="new">新一页</option><option value="pick">点选白板位置</option></select></div>
   <p class="detail">按 Ctrl + Enter 写入。分数可输入 \\frac{1}{2}。</p>
   <div class="dialog-actions">${btn('cancel-add','','取消')}<button class="solid" type="submit">写到白板</button></div></form>`,'','typed');
   const input=$('typed');
   for(const b of all('.ticks button')) b.onclick=()=>{
     const fraction=b.textContent==='分数', pos=input.selectionStart;
     input.setRangeText(fraction?'\\frac{1}{2}':b.textContent,pos,input.selectionEnd,'end');
     input.focus();if(fraction)input.setSelectionRange(pos+6,pos+7);
   };
   $('type-size').oninput=()=>$('size-val').textContent=$('type-size').value;
   input.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter'&&(e.ctrlKey||e.metaKey)){$('add-text').requestSubmit();e.preventDefault();}};
   on('cancel-add',close);
   $('add-text').onsubmit=e=>{
     e.preventDefault();
     const mode=$('where').value;
     const data={action:mode==='new'?'write':'add',text:input.value,size:+$('type-size').value,hand:$('hand').checked,color:this.color};
     if(mode==='pick'){
       close();say('点一下白板，选择文字的左上角。');
       this.pick('type');
       this.positioned=data;
     }else{
       try{this.write(data);close();this.pick('pen');}catch(err){say(err.message);}
     }
   };
 }
 menu(){
   const actions=[...['circle','arrow','box','line'].map(k=>[k,k,toolNames[k]]),['type','text','文字算式'],['redo','redo','重做'],
     ['save','save','保存本页'],['page','page','翻页'],['clear','remove','清空此页']];
   modal('白板工具',`<div class="dialog-body">
     <div class="tool-grid">${actions.map(([k,g,l])=>`<button data-bt="${k}" aria-pressed="${this.tool===k}" ${k==='redo'&&!this.redoStack.length?'disabled':''}>${icon(g)}${l}</button>`).join('')}</div>
     <div class="settings-row"><h3>笔画粗细</h3><div class="choice">${[3,6,10].map((w,i)=>`<button data-thick="${w}" aria-pressed="${w===this.width}">${['细','中','粗'][i]}</button>`).join('')}</div></div>
     <label>纸张<select id="grid-type">${Object.entries({dots:'点阵',plain:'白纸',rows:'横线',squares:'方格'}).map(([k,l])=>`<option value="${k}" ${this.grid===k?'selected':''}>${l}</option>`).join('')}</select></label>
     <p class="detail">P 切换画笔，E 切换橡皮，H 切换荧光笔。按 Ctrl + Z 撤销。</p>
   </div>`);
   for(const el of all('[data-bt]'))el.onclick=()=>{
     const k=el.dataset.bt;
     if(k==='save'){close();savePage(this,el);return;}
     if(k==='page'){this.showPages();return;}
     if(k==='type'){this.editor();return;}
     close();
     if(k==='clear'){this.clear();say('这一页已清空，可以撤销。');}
     else if(k==='redo')this.redo();
     else{this.pick(k);say('已选择'+toolNames[k]+'，拖动画出标记。');}
   };
   for(const b of all('[data-thick]'))b.onclick=()=>{
     this.width=+b.dataset.thick;
     for(const t of all('[data-thick]'))t.setAttribute('aria-pressed',t===b);
   };
   $('grid-type').onchange=e=>{this.grid=e.target.value;store('paper',this.grid);this.render();};
 }
 showPages(){
   modal('板书页',`<div class="dialog-body">${this.doc.pages.map((pg,i)=>`<button class="pick-page ${i===this.doc.index?'quiet':'soft'}" data-pg="${i+1}"><b>${i+1}</b>
     <span style="max-width:85%;text-overflow:ellipsis;overflow:hidden">${esc(this.description(pg).split('\n')[0] || (pg.items.length?'手写板书':'空白页'))}</span></button>`).join('')}
      ${btn('p-new','plus','新建空白页','flat')}</div>`);
   for(const b of all('[data-pg]'))b.onclick=()=>{this.page(+b.dataset.pg);close();};
   on('p-new',()=>{this.newPage();close();});
 }
 command(cmd){
   switch(cmd.action){
    case 'clear':this.clear();break;
    case 'new':if(!this.newPage())throw Error('请先整理白板。');break;
    case 'undo':if(!this.undo())throw Error('没有可撤销的内容。');break;
    case 'redo':if(!this.redo())throw Error('没有可重做的内容。');break;
    case 'write':case 'add':this.write(cmd);break;
    case 'mark':this.mark(cmd);break;
    case 'page':this.page(+cmd.value);break;
    case 'next':case 'prev':{
       const delta=cmd.action==='next'?1:-1;
       this.page(this.doc.index+1+delta);
       break;
    }
    case 'board':break;
    default:throw Error('不支持这条白板指令。');
   }
   return this.status();
 }
}
