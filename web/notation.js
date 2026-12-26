import { esc,say } from './ui.js';

const ctx=document.createElement('canvas').getContext('2d');
const fraction=/\\frac\{([^{}\n]{1,16})\}\{([^{}\n]{1,16})\}/g;
const family=hand=>hand?'"KaiTi","STKaiti","Microsoft YaHei UI","Microsoft YaHei",sans-serif':'"Microsoft YaHei UI","Microsoft YaHei",sans-serif';
function measure(s,size,hand){
  ctx.font=(hand?'600 ':'550 ')+size+'px '+family(hand);
  return ctx.measureText(s).width;
}
function parts(s,size,hand=false){
  const out=[];
  let n=0;
  const plain=str=>{if(str)out.push({str,width:measure(str,size,hand)});};
  for(const m of s.matchAll(fraction)){
      plain(s.slice(n,m.index));
      const sizeSmall=size*.62;
      const width=Math.max(measure(m[1],sizeSmall,hand),measure(m[2],sizeSmall,hand),size*.37)+size*.37;
      out.push({numerator:m[1],denominator:m[2],width});
      n=m.index+m[0].length;
  }
  plain(s.slice(n));
  return out;
}
export function lengthOf(s,size,hand=false){
  if(!s.includes('\\frac{'))return measure(s,size,hand);
  return parts(s,size,hand).reduce((w,p)=>w+p.width,0);
}

export function textSVG(m,paint){
  const z=m.size;
  const segments=parts(m.text,z,m.hand);
  const w=segments.reduce((a,b)=>a+b.width,0);
  let x=m.x-(m.center?w/2:0);
  const leaf=(label,cx,y,size,align='start')=>`<text x="${cx}" y="${y}" fill="${paint}" font-size="${size}" font-weight="${m.hand?600:550}" class="${m.hand?'hand':''}" text-anchor="${align}" style="white-space:pre">${esc(label)}</text>`;
  return `<g class="notation" aria-label="${esc(m.text)}">`+segments.map(s=>{
    const left=x;
    x+=s.width;
    if(s.str!=null)return leaf(s.str,left,m.y,z);
    const middle=left+s.width/2;
    const y=m.y-.35*z;
    return `<g class="fraction">
     ${leaf(s.numerator,middle,y-.15*z,z*.62,'middle')}
     <path d="M${left+z*.07} ${y}H${x-z*.07}" stroke="${paint}" stroke-width="${Math.max(1.7,z*.047)}" stroke-linecap="round"/>
     ${leaf(s.denominator,middle,y+.69*z,z*.62,'middle')}
    </g>`;
  }).join('')+'</g>';
}

// Serialize only the vector marks and typeset text, never the camera or a screen capture.
export async function savePage(board,trigger){
 const n=board.doc.index+1;
 if(board.empty){say('这一页还没有内容。');return;}
 trigger.disabled=true;
 try{
    const svg=board.svg.cloneNode(true);
    svg.setAttribute('width','2000');svg.setAttribute('height','1350');
    svg.removeAttribute('id');svg.querySelector('#draft')?.remove();
    const theme=getComputedStyle(document.documentElement);
    const paper=theme.getPropertyValue('--paper').trim();
    const front=document.createElementNS('http://www.w3.org/2000/svg','rect');
    front.setAttribute('width','1000');front.setAttribute('height','675');front.setAttribute('fill',paper);
    svg.prepend(front);
    for(const t of svg.querySelectorAll('text')){
       t.setAttribute('font-family',family(t.classList.contains('hand')));
    }
    for(const el of svg.querySelectorAll('[stroke],[fill]')){
       for(const k of ['stroke','fill']){
          const v=el.getAttribute(k)?.match(/^var\((--[\w-]+)\)$/);
          if(v)el.setAttribute(k,theme.getPropertyValue(v[1]).trim());
       }
    }
    const src=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml;charset=utf-8'}));
    const canvas=document.createElement('canvas');canvas.width=2000;canvas.height=1350;
    try{
       const im=new Image();im.src=src;await im.decode();
       canvas.getContext('2d').drawImage(im,0,0,2000,1350);
    }finally{URL.revokeObjectURL(src);}
    const body=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!body)throw Error();
    const link=document.createElement('a');
    link.href=URL.createObjectURL(body);
    const stamp=new Date().toISOString().replace(/\D/g,'').slice(0,17);
    link.download=`board-${stamp}-${n}.png`;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    say('已请求保存本页，请查看浏览器的下载记录。');
 }catch{say('无法导出图片，请检查浏览器下载设置。');}
 finally{trigger.disabled=board.empty;}
}
