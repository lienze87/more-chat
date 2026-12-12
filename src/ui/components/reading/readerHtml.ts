import type {DocumentSnapshot, ReadingPosition} from '../../../domain/reading';
import {READING} from '../../../config/appConfig';
import type {ThemeColors} from '../../theme/tokens';

export function readerHtml(
  doc: DocumentSnapshot,
  colors: ThemeColors,
  position: ReadingPosition,
) {
  const payload = JSON.stringify(doc.blocks).replace(/</g, '\\u003c');
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<style>
body{margin:0;background:${colors.surface};color:${colors.text};font:18px/1.64 Georgia,serif;overflow-wrap:anywhere}
main{max-width:42rem;margin:auto;padding:0 22px 55vh}
p,pre{margin:0 0 1em;white-space:pre-wrap}
h1,h2,h3,h4,h5,h6{font:650 1.18em/1.3 -apple-system,system-ui;margin:1.6em 0 .6em;letter-spacing:-.02em}
h1{font-size:1.75em;margin-top:1em}h2{font-size:1.35em}
pre,.formula,.table{padding:12px;background:${colors.codeBackground};color:${colors.codeText};overflow:auto;white-space:pre;font:14px/1.6 monospace;border-radius:10px}
.formula:has(math){font:16px Georgia,serif;text-align:center}
.formula math{display:block;min-width:max-content;padding:6px 0}
.caption{font:15px/1.5 -apple-system,system-ui;color:${colors.textSecondary}}
.item{display:list-item;margin-left:1em}
button{color:${colors.accent};background:${colors.accentSoft};border:0;border-radius:12px;padding:7px 12px;font:14px system-ui}
.discussion{display:none;margin:0 0 1em}
details{font:15px/1.55 system-ui;margin:18px 0}
summary{color:${colors.accent};cursor:pointer;padding:8px 0}
nav button{display:block;text-align:left;background:transparent;cursor:pointer;padding:10px 0}
.focus{background:${colors.accentSoft};box-shadow:-3px 0 ${colors.accent}}
::selection{background:${colors.accentBorder}}
</style></head><body><main>
<details><summary>文章目录</summary><nav></nav></details>
</main><script>
const blocks=${payload};
const main=document.querySelector('main');
const toc=document.querySelector('details');
const revision='${doc.revision}';
function emit(event){
  const data=JSON.stringify({...event,revision});
  if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(data);
  else parent.postMessage(data,'*');
}
function mathElement(node){
  if(typeof node==='string')return document.createTextNode(node);
  const element=document.createElementNS('http://www.w3.org/1998/Math/MathML',node.tag);
  if(node.tag==='math')element.setAttribute('display','block');
  element.append(...node.children.map(mathElement));
  return element;
}
const nodes=blocks.map((block,i)=>{
  const el=document.createElement(block.level?'h'+block.level:block.kind==='code'?'pre':'p');
  if(block.equations?.length){
    el.append(...block.equations.map(mathElement));
    el.setAttribute('aria-label',block.text);
    el.onclick=()=>emit({selection:{first:i,last:i,start:0,end:block.text.length}});
  }else el.textContent=block.text;
  el.dataset.index=i;
  el.className=block.kind;
  main.append(el);
  if(block.level){
    const link=document.createElement('button');
    link.textContent=block.text;
    link.onclick=()=>{toc.open=false;jump(i)};
    document.querySelector('nav').append(link);
  }
  const button=document.createElement('button');
  button.textContent='查看讨论';
  button.className='discussion';
  button.onclick=()=>emit({discussion:i});
  main.append(button);
  return el;
});
function visible(){
  if(!innerHeight||!innerWidth||toc.open)return;
  let first=nodes.findIndex(node=>node.getBoundingClientRect().bottom>0);
  if(first<0)first=nodes.length-1;
  let last=first;
  while(last+1<nodes.length&&nodes[last+1].getBoundingClientRect().top<innerHeight)last++;
  const box=nodes[first].getBoundingClientRect();
  emit({position:{first,last,fraction:first===0&&scrollY===0?0:Math.max(0,-box.top/box.height)}});
}
function restore(p){
  const el=nodes[p.first];
  if(el)scrollTo(0,p.first===0&&!p.fraction?0:el.offsetTop+p.fraction*el.offsetHeight);
  visible();
}
function jump(i){
  const el=nodes[i];
  if(!el)return;
  el.classList.add('focus');
  scrollTo(0,Math.max(0,el.offsetTop-16));
  setTimeout(()=>el.classList.remove('focus'),${READING.highlightMs});
  visible();
}
function receive(e){
  const data=JSON.parse(e.data);
  if(data.revision!==revision)return;
  if(data.discussions)nodes.forEach((el,i)=>el.nextSibling.style.display=data.discussions.includes(i)?'block':'none');
  if(data.jump!==undefined)jump(data.jump);
  if(data.restore)restore(data.restore);
  if(data.clear)getSelection().removeAllRanges();
  if(data.toc){toc.open=true;scrollTo(0,0)}
}
window.addEventListener('message',receive);
document.addEventListener('message',receive);
document.addEventListener('selectionchange',()=>{
  const s=getSelection();
  if(!s.rangeCount||s.isCollapsed)return;
  const r=s.getRangeAt(0);
  function block(n){return (n.nodeType===3?n.parentElement:n)?.closest('[data-index]')}
  const a=block(r.startContainer),b=block(r.endContainer);
  if(!a||!b)return;
  const first=Number(a.dataset.index),last=Number(b.dataset.index);
  const start=blocks[first].equations?.length||r.startContainer===a?0:r.startOffset;
  const end=blocks[last].equations?.length||r.endContainer===b?blocks[last].text.length:r.endOffset;
  emit({selection:{first,last,start,end}});
});
let frame;
addEventListener('scroll',()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(visible)});
addEventListener('resize',visible);
restore(${JSON.stringify(position)});
emit({ready:true});
</script></body></html>`;
}
