const K='cocoacacao-multicronos-v1';
const $=s=>document.querySelector(s);
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const esc=t=>String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let S=load(),filtro=null,ringing=new Set(),ctx=null,keepOsc=null,lock=null,lastBeep=0;

function load(){
  try{const d=JSON.parse(localStorage.getItem(K));if(d&&d.groups)return d}catch(e){}
  return{groups:[{id:uid(),name:'General',color:'#8d5524'}],items:[],cfg:{wake:false,keep:true,sound:true}};
}
const save=()=>localStorage.setItem(K,JSON.stringify(S));
const elapsed=i=>i.acc+(i.start?Date.now()-i.start:0);
const shown=i=>i.type==='timer'?Math.max(0,i.dur-elapsed(i))+999:elapsed(i);
function fmt(ms){
  const t=Math.floor(ms/1000),h=Math.floor(t/3600),m=Math.floor(t%3600/60),s=t%60;
  const p=n=>String(n).padStart(2,'0');
  return(h?h+':':'')+p(m)+':'+p(s);
}

/* ---------- audio, notificaciones, segundo plano ---------- */
function unlock(){
  if(!ctx){const A=window.AudioContext||window.webkitAudioContext;ctx=new A()}
  if(ctx.state==='suspended')ctx.resume();
  if('Notification'in window&&Notification.permission==='default')Notification.requestPermission();
}
function beep(){
  if(!ctx||!S.cfg.sound)return;
  const o=ctx.createOscillator(),g=ctx.createGain();
  o.type='square';o.frequency.value=880;g.gain.value=0.25;
  o.connect(g);g.connect(ctx.destination);o.start();o.stop(ctx.currentTime+0.25);
}
function keep(on){
  if(on&&!keepOsc&&ctx){
    const o=ctx.createOscillator(),g=ctx.createGain();
    o.frequency.value=30;g.gain.value=0.0005;
    o.connect(g);g.connect(ctx.destination);o.start();keepOsc=o;
  }
  if(!on&&keepOsc){try{keepOsc.stop()}catch(e){}keepOsc=null}
}
async function wake(on){
  try{
    if(on&&!lock&&document.visibilityState==='visible'&&navigator.wakeLock){
      lock=await navigator.wakeLock.request('screen');lock.onrelease=()=>{lock=null};
    }
    if(!on&&lock){await lock.release();lock=null}
  }catch(e){}
}
async function notify(t,b,tag,quiet){
  if(!('Notification'in window)||Notification.permission!=='granted'||!navigator.serviceWorker)return;
  const r=await navigator.serviceWorker.ready;
  r.showNotification(t,{body:b,tag,icon:'icon-192.png',badge:'icon-192.png',silent:!!quiet,
    requireInteraction:!quiet,vibrate:quiet?[]:[400,150,400,150,400]});
}
document.addEventListener('visibilitychange',async()=>{
  if(!navigator.serviceWorker)return;
  if(document.hidden){
    const n=S.items.filter(i=>i.start).length;
    if(n)notify('🍫 '+n+' reloj(es) en marcha','Toca para volver a CocoaCacao multicronos','run',true);
  }else{
    const r=await navigator.serviceWorker.ready;
    (await r.getNotifications({tag:'run'})).forEach(n=>n.close());
  }
});

/* ---------- motor de tiempo ---------- */
function tick(){
  let run=false,changed=false;
  S.items.forEach(i=>{
    if(!i.start)return;
    run=true;
    if(i.type==='timer'&&elapsed(i)>=i.dur){
      i.acc=i.dur;i.start=null;i.done=true;ringing.add(i.id);changed=true;
      notify('⏰ '+i.name+' terminó','Temporizador finalizado','fin-'+i.id,false);
    }
  });
  if(changed){save();render();return}
  S.items.forEach(i=>{const e=document.getElementById('t-'+i.id);if(e)e.textContent=fmt(shown(i))});
  keep(S.cfg.keep&&(run||ringing.size>0));
  wake(S.cfg.wake&&run);
  if(ringing.size&&Date.now()-lastBeep>1000){
    lastBeep=Date.now();beep();
    if(navigator.vibrate)navigator.vibrate([300,150,300]);
  }
}
const worker=new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),500)'])));
worker.onmessage=tick;

/* ---------- acciones ---------- */
function play(i){
  if(i.type==='timer'&&elapsed(i)>=i.dur){i.acc=0}
  i.start=Date.now();i.done=false;
}
function pause(i){if(i.start){i.acc=elapsed(i);i.start=null}}
function reset(i){i.acc=0;i.start=null;i.done=false;ringing.delete(i.id)}

document.addEventListener('click',e=>{
  const b=e.target.closest('[data-a],[data-f]');
  if(!b)return;
  unlock();
  if(b.dataset.f!==undefined){filtro=b.dataset.f||null;render();return}
  const a=b.dataset.a,id=b.dataset.id;
  const it=S.items.find(x=>x.id===id),gr=S.groups.find(x=>x.id===id);
  const gi=S.items.filter(x=>x.g===id);
  if(a==='play')play(it);
  else if(a==='pause')pause(it);
  else if(a==='reset')reset(it);
  else if(a==='edit'){iDlg(it);return}
  else if(a==='del'){if(confirm('¿Borrar "'+it.name+'"?'))S.items=S.items.filter(x=>x!==it);else return}
  else if(a==='gplay')gi.forEach(play);
  else if(a==='gpause')gi.forEach(pause);
  else if(a==='greset')gi.forEach(reset);
  else if(a==='gedit'){gDlg(gr);return}
  else if(a==='gdel'){
    if(confirm('¿Borrar el grupo "'+gr.name+'" y sus '+gi.length+' reloj(es)?')){
      S.items=S.items.filter(x=>x.g!==id);S.groups=S.groups.filter(x=>x!==gr);
    }else return;
  }
  else if(a==='silence')ringing.clear();
  save();render();
});

/* ---------- diálogos ---------- */
function dialog(title,body,ok){
  const d=$('#dlg');
  d.innerHTML='<h3>'+title+'</h3><div class="f">'+body+'</div><div class="row"><button id="no">Cancelar</button><button id="si" class="p">Guardar</button></div>';
  d.showModal();
  $('#no').onclick=()=>d.close();
  $('#si').onclick=()=>{if(ok()!==false)d.close()};
}
function gDlg(g){
  dialog(g?'Editar grupo':'Nuevo grupo',
    '<label>Nombre<input id="n" value="'+esc(g?g.name:'')+'"></label><label>Color<input id="c" type="color" value="'+(g?g.color:'#8d5524')+'"></label>',
    ()=>{
      const n=$('#n').value.trim();if(!n)return false;
      if(g){g.name=n;g.color=$('#c').value}
      else S.groups.push({id:uid(),name:n,color:$('#c').value});
      save();render();
    });
}
function iDlg(i){
  if(!S.groups.length){alert('Primero crea un grupo');return}
  const s=i&&i.type==='timer'?Math.floor(i.dur/1000):300;
  const opts=S.groups.map(g=>'<option value="'+g.id+'">'+esc(g.name)+'</option>').join('');
  dialog(i?'Editar reloj':'Nuevo reloj',
    '<label>Tipo<select id="ty"><option value="timer">⏳ Temporizador</option><option value="crono">⏱ Cronómetro</option></select></label>'+
    '<label>Nombre<input id="n"></label>'+
    '<label>Grupo<select id="g">'+opts+'</select></label>'+
    '<label>Etiquetas (separadas por coma)<input id="tg"></label>'+
    '<div id="dd"><label>Duración (h / min / seg)</label><div class="hms"><input id="h" type="number" min="0" placeholder="h"><input id="m" type="number" min="0" placeholder="min"><input id="s" type="number" min="0" placeholder="seg"></div></div>',
    ()=>{
      const n=$('#n').value.trim();if(!n)return false;
      const type=$('#ty').value;
      const dur=(+$('#h').value*3600+ +$('#m').value*60+ +$('#s').value)*1000;
      if(type==='timer'&&dur<=0){alert('Pon una duración');return false}
      const tags=$('#tg').value.split(',').map(x=>x.trim().replace(/^#/,'')).filter(Boolean);
      if(i){
        if(i.type!==type)reset(i);
        Object.assign(i,{type,name:n,g:$('#g').value,tags,dur});
      }else S.items.push({id:uid(),type,name:n,g:$('#g').value,tags,dur,acc:0,start:null,done:false});
      save();render();
    });
  $('#ty').value=i?i.type:'timer';
  $('#n').value=i?i.name:'';
  $('#g').value=i?i.g:S.groups[0].id;
  $('#tg').value=i?i.tags.join(', '):'';
  $('#h').value=Math.floor(s/3600);$('#m').value=Math.floor(s%3600/60);$('#s').value=s%60;
  const vis=()=>{$('#dd').style.display=$('#ty').value==='timer'?'block':'none'};
  $('#ty').onchange=vis;vis();
}
function aDlg(){
  const c=S.cfg;
  dialog('Ajustes',
    '<label><input type="checkbox" id="k" '+(c.keep?'checked':'')+'>Mantener activo en segundo plano</label>'+
    '<label><input type="checkbox" id="w" '+(c.wake?'checked':'')+'>Mantener pantalla encendida mientras corre</label>'+
    '<label><input type="checkbox" id="so" '+(c.sound?'checked':'')+'>Sonido de alarma</label>'+
    '<button id="pn">🔔 Permitir notificaciones</button>',
    ()=>{c.keep=$('#k').checked;c.wake=$('#w').checked;c.sound=$('#so').checked;save()});
  $('#pn').onclick=()=>{unlock();Notification.requestPermission()};
}
$('#btnGrupo').onclick=()=>{unlock();gDlg()};
$('#btnItem').onclick=()=>{unlock();iDlg()};
$('#btnAjustes').onclick=()=>{unlock();aDlg()};

/* ---------- dibujo ---------- */
function render(){
  const tags=[...new Set(S.items.flatMap(i=>i.tags))].sort();
  $('#filtros').innerHTML=tags.length
    ?'<span class="chip '+(!filtro?'on':'')+'" data-f="">Todas</span>'+tags.map(t=>'<span class="chip '+(filtro===t?'on':'')+'" data-f="'+esc(t)+'">#'+esc(t)+'</span>').join('')
    :'';
  $('#alarma').innerHTML=[...ringing].map(id=>{
    const i=S.items.find(x=>x.id===id);
    return i?'<div class="al"><b>⏰ '+esc(i.name)+' terminó</b><button data-a="silence">Silenciar</button></div>':'';
  }).join('');
  $('#lista').innerHTML=S.groups.map(g=>{
    const its=S.items.filter(i=>i.g===g.id&&(!filtro||i.tags.includes(filtro)));
    return '<section style="--c:'+g.color+'"><div class="gh"><h2>'+esc(g.name)+'</h2><div>'+
      '<button data-a="gplay" data-id="'+g.id+'">▶</button> <button data-a="gpause" data-id="'+g.id+'">⏸</button> '+
      '<button data-a="greset" data-id="'+g.id+'">⟲</button> <button data-a="gedit" data-id="'+g.id+'">✏️</button> '+
      '<button data-a="gdel" data-id="'+g.id+'">🗑</button></div></div>'+
      (its.length?its.map(card).join(''):'<div class="vacio">Sin relojes</div>')+'</section>';
  }).join('');
  tick();
}
function card(i){
  return '<div class="card '+(i.start?'run':'')+(i.done?' done':'')+'"><div class="top"><b>'+esc(i.name)+'</b><span>'+(i.type==='timer'?'⏳':'⏱')+'</span></div>'+
    '<div class="tags">'+i.tags.map(t=>'<span>#'+esc(t)+'</span>').join('')+'</div>'+
    '<div class="time" id="t-'+i.id+'">'+fmt(shown(i))+'</div><div class="btns">'+
    (i.start?'<button data-a="pause" data-id="'+i.id+'">⏸ Pausa</button>':'<button class="p" data-a="play" data-id="'+i.id+'">▶ Iniciar</button>')+
    '<button data-a="reset" data-id="'+i.id+'">⟲</button><button data-a="edit" data-id="'+i.id+'">✏️</button><button data-a="del" data-id="'+i.id+'">🗑</button></div></div>';
}

if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');
render();
(function(){
  const sp=document.getElementById('splash'),im=sp.querySelector('img');
  let ok=false;
  const ocultar=()=>{if(ok)return;ok=true;sp.classList.add('off');setTimeout(()=>sp.remove(),500)};
  let t=setTimeout(ocultar,4500);
  const iniciar=()=>{clearTimeout(t);setTimeout(ocultar,3000)};
  if(im.complete)iniciar();else{im.onload=iniciar;im.onerror=ocultar}
})();
