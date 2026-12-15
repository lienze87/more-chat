import type {DocumentSnapshot, ReadingPosition} from '../../../domain/reading';
import {READING} from '../../../config/appConfig';
import type {ThemeColors} from '../../theme/tokens';

export function readerHtml(
  doc: DocumentSnapshot,
  colors: ThemeColors,
  position: ReadingPosition,
  collaborative: boolean,
) {
  const payload = JSON.stringify(doc.blocks).replace(/</g, '\\u003c');
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https://arxiv.org/html/; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<style>
html{overflow-anchor:none}
body{margin:0;background:${colors.surface};color:${colors.text};font:18px/1.64 Georgia,serif;overflow-wrap:anywhere}
main{position:relative;max-width:42rem;margin:auto;padding:0 20px 55vh}
p,pre{margin:0 0 1em;white-space:pre-wrap}
h1,h2,h3,h4,h5,h6{font:650 1.18em/1.3 -apple-system,system-ui;margin:1.6em 0 .6em;letter-spacing:-.02em}
h1{font-size:1.75em;margin-top:1em}h2{font-size:1.35em}
pre,.formula,.table{padding:12px;background:${colors.codeBackground};color:${colors.codeText};overflow:auto;white-space:pre;font:14px/1.6 monospace;border-radius:12px}
.formula:has(math){font:16px Georgia,serif;text-align:center}
.formula math{display:block;min-width:max-content;padding:6px 0}
main.hide-images img{display:none}
img{display:block;max-width:100%;height:auto;margin:1em auto;background:white;object-fit:contain}
.caption{font:15px/1.5 -apple-system,system-ui;color:${colors.textSecondary}}
.item{display:list-item;margin-left:1em}
button{color:${colors.accent};background:${colors.accentSoft};border:0;border-radius:12px;padding:7px 12px;font:14px system-ui}
math[data-source]{cursor:pointer;max-width:100%;overflow:auto}
a{color:${colors.accent};text-decoration:underline;cursor:pointer}
.inline-note math{max-width:100%;overflow:auto}
.table .row{display:table-row}
.table .cell{display:table-cell;vertical-align:top;min-width:6em;padding:4px;border-bottom:1px solid ${colors.border}}
mark{color:inherit;cursor:pointer;border-radius:2px}
[data-index]{position:relative}
.talk{position:absolute;left:0;top:0;width:24px;height:32px;padding:0;border:0;background:none;display:flex;justify-content:center;align-items:flex-start;cursor:pointer;z-index:1}
.talk[hidden]{display:none}
.talk>span{min-width:16px;height:16px;padding:0 3px;border-radius:8px;background:${colors.accentSoft};color:${colors.accent};font:600 10px/16px system-ui;text-align:center;box-sizing:border-box;margin-top:.4em}
.inline-note{border-left:3px solid;padding-left:13px;margin:-.5em 0 1.5em;font:16px/1.65 -apple-system,system-ui;color:${colors.textSecondary}}
.inline-note header{display:flex;align-items:center;gap:4px}
.inline-note button{background:none;min-height:48px;min-width:48px;padding:0 6px;cursor:pointer;color:${colors.textSecondary}}
.inline-note .toggle{flex:1;text-align:left;font-weight:600;padding:0;color:${colors.text}}
.inline-note .body{white-space:pre-wrap;overflow-wrap:anywhere}
.inline-note button:hover,.inline-note button:focus-visible{color:${colors.accent}}
.inline-note .toggle::before{content:'▾';display:inline-block;width:1.2em;color:${colors.textTertiary}}
.inline-note .toggle[aria-expanded=false]::before{content:'▸'}
.inline-note header,.talk{user-select:none;-webkit-user-select:none}
.focus{background:${colors.accentSoft};box-shadow:-3px 0 ${colors.accent}}
::selection{background:${colors.accentBorder}}
</style></head><body><main></main><script>
const blocks=${payload};
const main=document.querySelector('main');
const revision='${doc.revision}';
function emit(event){
  const data=JSON.stringify({...event,revision});
  if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(data);
  else parent.postMessage(data,'*');
}
function mathElement(node){
  if(typeof node==='string')return document.createTextNode(node);
  const element=document.createElementNS('http://www.w3.org/1998/Math/MathML',node.tag);
  element.append(...node.children.map(mathElement));
  return element;
}
function renderText(el,i,list){
  const {text,inlineMath=[],spans=[],kind}=blocks[i];
  if(!list.length&&!inlineMath.length&&!spans.length&&kind!=='table'){el.textContent=text;return}
  const boundaries=[0,text.length,...[...inlineMath,...spans].flatMap(m=>[m.start,m.end])];
  if(kind==='table')for(const match of text.matchAll(/[\\t\\n]/g))boundaries.push(match.index,match.index+1);
  for(const row of list){
    for(const edge of [row.start,row.end]){
      if(!inlineMath.some(m=>edge>m.start&&edge<m.end))boundaries.push(edge);
    }
  }
  const cuts=Array.from(new Set(boundaries)).sort((a,b)=>a-b);
  const children=[];
  for(let j=1;j<cuts.length;j++){
    const a=cuts[j-1],b=cuts[j],source=text.slice(a,b);
    const active=list.filter(row=>row.start<b&&row.end>a);
    const formula=inlineMath.find(m=>m.start===a);
    let content=source;
    if(formula){
      content=mathElement(formula.math);
      content.setAttribute('display','inline');
      content.setAttribute('data-source',source);
      content.setAttribute('data-offset',a);
      content.setAttribute('aria-label',source);
      if(!active.length)content.onclick=()=>{
        if(getSelection().isCollapsed)emit({selection:{first:i,last:i,start:a,end:b}});
      };
    }
    for(const format of spans){
      if(format.start>a||format.end<b)continue;
      const link=format.file||format.url;
      if(!link&&!['code','strong','em','s'].includes(format.tag))continue;
      const wrapper=document.createElement(link&&!active.length?'a':format.tag==='a'?'span':format.tag);
      if(link&&!active.length){
        wrapper.href='#';
        wrapper.setAttribute('aria-label',format.file?'打开文件 '+format.file:link);
        wrapper.onclick=e=>{e.preventDefault();if(getSelection().isCollapsed)emit({file:format.file,url:format.url})};
      }
      wrapper.append(content);
      content=wrapper;
    }
    if(!active.length){children.push(content);continue}
    const span=document.createElement('mark');
    span.append(content);
    span.dataset.start=a;
    const shades=active.map(row=>palette[row.color]);
    span.style.background=shades.length===1?shades[0]:'linear-gradient('+shades.join(',')+')';
    span.onclick=()=>{if(getSelection().isCollapsed)emit({marks:active.map(row=>row.id)})};
    children.push(span);
  }
  if(kind!=='table'){el.replaceChildren(...children);return}
  const table=document.createElement('span');
  table.style.display='table';
  let row,cell;
  for(const [j,child] of children.entries()){
    if(!row){row=document.createElement('span');row.className='row';table.append(row)}
    if(!cell){cell=document.createElement('span');cell.className='cell';row.append(cell)}
    cell.append(child);
    const raw=text.slice(cuts[j],cuts[j+1]);
    if(raw==='\\t'||raw==='\\n')cell=null;
    if(raw==='\\n')row=null;
  }
  el.replaceChildren(table);
}
const talks=new Map();
const localImages=new Map();
const loadImage=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
    if(!isIntersecting)continue;
    loadImage.unobserve(target);
    emit({image:target.dataset.path});
  }
});
function figures(images){
  for(const {src,alt,ratio} of images||[]){
    const img=document.createElement('img');
    img.alt=alt;
    img.loading='lazy';
    img.referrerPolicy='no-referrer';
    img.onload=layoutTalks;
    if(ratio){img.style.aspectRatio='auto '+ratio;img.style.width='100%'}
    img.onerror=()=>{
      img.removeAttribute('style');
      img.alt='插图加载失败 · '+alt;
    };
    if(src.startsWith('https://'))img.src=src;
    else{
      img.dataset.path=src;
      const list=localImages.get(src)||[];
      list.push(img);
      localImages.set(src,list);
      loadImage.observe(img);
    }
    main.append(img);
  }
}
const nodes=blocks.map((block,i)=>{
  const el=document.createElement(block.level?'h'+block.level:block.kind==='code'?'pre':'p');
  if(block.equations?.length){
    for(const equation of block.equations){
      const math=mathElement(equation);
      math.setAttribute('display','block');
      el.append(math);
    }
    el.setAttribute('aria-label',block.text);
    el.onclick=()=>emit({selection:{first:i,last:i,start:0,end:block.text.length}});
  }else renderText(el,i,[]);
  el.dataset.index=i;
  el.className=block.kind;
  figures(block.images);
  main.append(el);
  figures(block.trailingImages);
  const talk=document.createElement('button');
  talk.className='talk';
  talk.hidden=true;
  talk.setAttribute('aria-label','查看讨论');
  const badge=document.createElement('span');
  talk.append(badge);
  talk.onclick=()=>emit({discussion:i});
  main.append(talk);
  talks.set(i,talk);
  return el;
});
function layoutTalks(){
  for(const [i,talk] of talks){
    if(talk.hidden)continue;
    const el=nodes[i];
    if(el)talk.style.top=(el.offsetTop+2)+'px';
  }
}
function drawTalks(list){
  const counts=new Map((list||[]).map(item=>[item.block,item.count]));
  for(const [i,talk] of talks){
    const count=counts.get(i)||0;
    if(!count){talk.hidden=true;continue}
    talk.hidden=false;
    const badge=talk.firstElementChild;
    if(badge)badge.textContent=count>99?'99+':String(count);
    talk.setAttribute('aria-label','查看讨论 '+count);
  }
  layoutTalks();
}
if(typeof ResizeObserver!=='undefined')new ResizeObserver(layoutTalks).observe(main);
const palette=${JSON.stringify(colors.marks)};
let noteMode='expanded';
const notes=new Map();
function noteButton(label,action){
  const button=document.createElement('button');
  button.textContent=label;
  button.onclick=action;
  return button;
}
function inlineNote(item){
  const note=document.createElement('aside');
  note.className='inline-note';
  const header=document.createElement('header');
  const body=document.createElement('div');
  body.className='body';
  function expand(open){
    body.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
  }
  const label=item.author==='user'?'我的批注':'AI 批注';
  const toggle=noteButton(label,()=>{
    expand(body.hidden);
    visible();
  });
  toggle.className='toggle';
  const original=noteButton('查看原文',()=>emit({original:item.id}));
  const more=noteButton('•••',()=>emit({marks:[item.id]}));
  more.setAttribute('aria-label','管理批注');
  header.append(toggle,original);
  if(${collaborative}) header.append(noteButton('追问',()=>emit({ask:item.id})));
  header.append(more);
  note.append(header,body);
  return {note,body,expand};
}
function drawNotes(items,mode){
  const retained=new Set();
  for(const item of items){
    if(!item.text||!nodes[item.range.last])continue;
    retained.add(item.id);
    const existing=notes.get(item.id);
    const entry=existing||inlineNote(item);
    if(!existing){
      notes.set(item.id,entry);
      // 同一块的多条批注按创建顺序排列；跳过已存在的行内批注和尾部插图。
      let tail=nodes[item.range.last];
      while(tail.nextElementSibling&&(tail.nextElementSibling.classList.contains('inline-note')||tail.nextElementSibling.tagName==='IMG'))tail=tail.nextElementSibling;
      tail.after(entry.note);
    }
    entry.note.hidden=mode==='hidden';
    entry.note.style.borderColor=palette[item.color];
    if(entry.body.textContent!==item.text)entry.body.textContent=item.text;
    if(!existing||mode!==noteMode)entry.expand(mode==='expanded');
  }
  for(const [id,entry] of notes){
    if(!retained.has(id)){
      entry.note.remove();
      notes.delete(id);
    }
  }
  noteMode=mode;
}
let marked=new Map();
function drawMarks(items){
  const fragments=new Map();
  for(const item of items){
    const {first,last,start,end}=item.range;
    for(let i=first;i<=last;i++){
      if(!nodes[i])continue;
      const list=fragments.get(i)||[];
      list.push({id:item.id,kind:item.kind,color:item.color,range:item.range,start:i===first?start:0,end:i===last?end:blocks[i].text.length});
      fragments.set(i,list);
    }
  }
  for(const i of new Set([...marked.keys(),...fragments.keys()])){
    const el=nodes[i],list=fragments.get(i)||[];
    if(JSON.stringify(marked.get(i))===JSON.stringify(list))continue;
    const text=blocks[i].text;
    const open=rows=>emit({marks:rows.map(row=>row.id)});
    if(blocks[i].equations?.length){
      el.style.backgroundColor=list.length?palette[list[0].color]:'';
      el.onclick=()=>list.length?open(list):emit({selection:{first:i,last:i,start:0,end:text.length}});
    }else{
      renderText(el,i,list);
    }
  }
  marked=fragments;
}
let covered=0;
function visible(){
  const bottom=innerHeight*(1-covered);
  if(bottom<=0)return;
  if(!innerHeight||!innerWidth)return;
  let first=nodes.findIndex(node=>node.getBoundingClientRect().bottom>0);
  if(first<0)first=nodes.length-1;
  else if(first>0&&nodes[first].getBoundingClientRect().top>=bottom)first--;
  let last=first;
  while(last+1<nodes.length&&nodes[last+1].getBoundingClientRect().top<bottom)last++;
  const box=nodes[first].getBoundingClientRect();
  emit({position:{first,last,fraction:first===0&&scrollY===0?0:Math.min(1,Math.max(0,-box.top/box.height))}});
  const selected=selectionBox();
  if(selected)emit({selectionBox:selected});
}
function restore(p){
  resetScroll();
  const el=nodes[p.first];
  if(el)scrollTo(0,p.first===0&&!p.fraction?0:el.offsetTop+p.fraction*el.offsetHeight);
  visible();
}
function jump(i,start){
  resetScroll();
  const block=nodes[i];
  if(!block)return;
  const el=start===undefined?block:block.querySelector('mark[data-start="'+start+'"]')||block;
  el.classList.add('focus');
  if(el!==block){
    el.scrollIntoView({block:'center',inline:'nearest'});
    const box=el.getBoundingClientRect();
    scrollBy(0,box.top-(innerHeight*(1-covered)-box.height)/2);
  }
  else scrollTo(0,Math.max(0,block.offsetTop-16));
  setTimeout(()=>el.classList.remove('focus'),${READING.highlightMs});
  visible();
}
function receive(e){
  const data=JSON.parse(e.data);
  if(data.revision!==revision)return;
  if(data.image){
    for(const img of localImages.get(data.image)||[]){
      if(data.uri)img.src=data.uri;
      else img.alt='插图加载失败 · '+img.alt;
    }
    localImages.delete(data.image);
  }
  if(data.scrollMode!==undefined && data.scrollMode!==scrollMode){
    if(data.scrollMode==='half')cooldownUntil=0;
    scrollMode=data.scrollMode;
    resetScroll();
  }
  if(data.covered!==undefined){
    covered=data.covered;
    main.style.paddingBottom=(Math.max(0.55,covered)*innerHeight+16)+'px';
    document.documentElement.style.scrollPaddingBottom=(covered*innerHeight)+'px';
    visible();
  }
  if(data.discussions||data.marks){
    // 新增批注或讨论时保持第一段可见原文的屏幕位置。
    const anchor=nodes.find(el=>el.getBoundingClientRect().bottom>0);
    const before=anchor?.getBoundingClientRect().top;
    if(data.showImages!==undefined)main.classList.toggle('hide-images',!data.showImages);
    if(data.discussions)drawTalks(data.discussions);
    if(data.marks){
      drawMarks(data.marks);
      drawNotes(data.marks,data.noteMode);
    }
    if(anchor&&scrollY>0){
      const shift=anchor.getBoundingClientRect().top-before;
      if(shift){resetScroll();scrollBy(0,shift)}
    }
    layoutTalks();
    visible();
  }
  if(data.jump!==undefined)jump(data.jump,data.start);
  if(data.clear)getSelection().removeAllRanges();
}
window.addEventListener('message',receive);
document.addEventListener('message',receive);
function selectedRange(){
  const s=getSelection();
  if(!s.rangeCount||s.isCollapsed)return;
  const r=s.getRangeAt(0);
  function block(n){return (n.nodeType===3?n.parentElement:n)?.closest('[data-index]')}
  const a=block(r.startContainer),b=block(r.endContainer);
  if(!a||!b)return;
  const first=Number(a.dataset.index),last=Number(b.dataset.index);
  function offset(el,node,n,isEnd=false){
    const math=(node.nodeType===3?node.parentElement:node).closest('math[data-source]');
    if(math)return Number(math.getAttribute('data-offset'))+(isEnd?math.getAttribute('data-source').length:0);
    const part=document.createRange();
    part.setStart(el,0);
    part.setEnd(node,n);
    const block=blocks[Number(el.dataset.index)];
    if(!block.inlineMath)return Math.min(part.toString().length,block.text.length);
    const prefix=part.cloneContents();
    prefix.querySelectorAll('math[data-source]').forEach(m=>m.replaceWith(m.getAttribute('data-source')));
    return Math.min(prefix.textContent.length,block.text.length);
  }
  const start=blocks[first].equations?.length?0:offset(a,r.startContainer,r.startOffset);
  const end=blocks[last].equations?.length?blocks[last].text.length:offset(b,r.endContainer,r.endOffset,true);
  return {first,last,start,end};
}
function selectionBox(){
  const selection=getSelection();
  if(!selection||selection.isCollapsed||!selection.rangeCount)return;
  const rect=selection.getRangeAt(0).getBoundingClientRect();
  if(!rect.width&&!rect.height)return;
  return {top:rect.top,bottom:rect.bottom,left:rect.left,right:rect.right};
}
// 点击公式也能产生引用，只有正文选区消失时才从 selectionchange 清除它。
let hasTextSelection=false;
function clearCollapsedSelection(){
  if(!getSelection()?.isCollapsed)return;
  hasTextSelection=false;
  emit({selection:null});
}
document.addEventListener('selectionchange',()=>{
  const selection=selectedRange();
  if(selection){
    hasTextSelection=true;
    emit({selection,selectionBox:selectionBox()});
  }else if(hasTextSelection)clearCollapsedSelection();
});
addEventListener('pointerup',clearCollapsedSelection);
document.addEventListener('copy',event=>{
  const range=selectedRange();
  if(!range||!event.clipboardData)return;
  const {first,last,start,end}=range;
  const text=blocks.slice(first,last+1).map((block,i)=>block.text.slice(i?0:start,first+i===last?end:undefined)).join('\\n');
  event.clipboardData.setData('text/plain',text);
  event.preventDefault();
});
let frame;
const thresholds=${JSON.stringify(READING.scroll)};
let scrollMode=null,origin=null,peak=0,cooldownUntil=0;
let previousY=offsetY();
function resetScroll(){origin=null}
function offsetY(){
  return Math.max(0,Math.min(scrollY,document.documentElement.scrollHeight-innerHeight));
}
function beginScroll(){
  if(!scrollMode||origin!==null)return;
  // Chromium 的被动 wheel 监听器可能在首段位移后才执行。
  origin=peak=previousY;
}
addEventListener('touchstart',resetScroll,{passive:true});
addEventListener('touchmove',e=>{
  if(e.touches.length===1)beginScroll();
  else resetScroll();
},{passive:true});
addEventListener('wheel',e=>{if(!e.ctrlKey&&e.deltaY)beginScroll()},{passive:true});
function trackScroll(){
  const y=previousY=offsetY();
  visible();
  if(origin===null)return;
  if(!getSelection()?.isCollapsed){resetScroll();return}
  if(performance.now()<cooldownUntil){origin=peak=y;return}
  // 同向取最远点，微小反向位移不会重复计入累计距离。
  const direction=Math.sign(peak-origin);
  if(!direction||direction*(y-peak)>0)peak=y;
  else if(direction*(peak-y)>=thresholds.reversalPx){
    origin=peak;
    peak=y;
  }
  const distance=peak-origin;
  const collapse=scrollMode!=='compact';
  if(collapse ? distance>=thresholds.collapsePx : distance<=-thresholds.expandPx){
    resetScroll();
    cooldownUntil=performance.now()+thresholds.cooldownMs;
    emit({compact:collapse});
  }
}
addEventListener('scroll',()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(trackScroll)});
addEventListener('resize',()=>{resetScroll();layoutTalks();visible()});
restore(${JSON.stringify(position)});
emit({ready:true});
</script></body></html>`;
}
