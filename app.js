const K='cocoacacao-multicronos-v1';
const $=s=>document.querySelector(s);
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const esc=t=>String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CFG0={wake:false,keep:true,sound:true,float:false};
let S=load(),filtro=null,ringing=new Set(),ctx=null,keepOsc=null,lock=null,lastBeep=0,depth=0,lastPush='';

function fix(d){
  d.cfg=Object.assign({},CFG0,d.cfg||{});
  d.groups.forEach(g=>{g.mem=g.mem||[]});
  d.items=d.items||[];
  d.items.forEach(i=>{i.cmds=i.cmds||[];i.fired=i.fired||[]});
  return d;
}
function load(){
  try{const d=JSON.parse(localStorage.getItem(K));if(d&&d.groups)return fix(d)}catch(e){}
  return fix({groups:[{id:uid(),name:'General',color:'#8d5524'}],items:[]});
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
  if(window.AndroidBridge){if(!quiet)AndroidBridge.notificar(t,b);return}
  if(!('Notification'in window)||Notification.permission!=='granted'||!navigator.serviceWorker)return;
  const r=await navigator.serviceWorker.ready;
  r.showNotification(t,{body:b,tag,icon:'icon-192.png',badge:'icon-192.png',silent:!!quiet,
    requireInteraction:!quiet,vibrate:quiet?[]:[400,150,400,150,400]});
}
document.addEventListener('visibilitychange',async()=>{
  if(!navigator.serviceWorker)return;
  try{
    if(document.hidden){
      const n=S.items.filter(i=>i.start).length;
      if(n)notify('🍫 '+n+' reloj(es) en marcha','Toca para volver a CocoaCacao multicronos','run',true);
    }else{
      const r=await navigator.serviceWorker.ready;
      (await r.getNotifications({tag:'run'})).forEach(n=>n.close());
    }
  }catch(e){}
});

/* ---------- comandos entre relojes ---------- */
function due(i,c){
  const e=elapsed(i);
  if(c.w==='at')return e>=c.at*1000;
  if(c.w==='rem')return i.type==='timer'&&e>=i.dur-c.at*1000;
  return false;
}
function refired(i){
  i.fired=(i.start||i.acc>0)?i.cmds.map((c,k)=>due(i,c)?k:-1).filter(k=>k>=0):[];
}
function fire(c){
  if(depth>8)return;
  depth++;
  try{
    (c.t||[]).forEach(id=>{
      const x=S.items.find(y=>y.id===id);if(!x)return;
      if(c.a==='start')play(x);
      else if(c.a==='pause')pause(x);
      else if(c.a==='reset')reset(x);
      else if(c.a==='toggle'){x.start?pause(x):play(x)}
    });
  }finally{depth--}
}
function emit(i,w){(i.cmds||[]).forEach(c=>{if(c.w===w)fire(c)})}
function limpiar(ids){
  S.items.forEach(x=>{
    x.cmds=x.cmds.map(c=>({...c,t:c.t.filter(t=>!ids.includes(t))})).filter(c=>c.t.length);
    refired(x);
  });
  S.groups.forEach(g=>{g.mem=(g.mem||[]).filter(id=>!ids.includes(id))});
}

/* ---------- motor de tiempo ----------
   quiet=true -> no dispara comandos (lo usan los botones generales de grupo) */
function quitarMem(i){
  const g=S.groups.find(x=>x.id===i.g);
  if(g)g.mem=(g.mem||[]).filter(id=>id!==i.id);
}
function play(i,quiet){
  if(i.start)return;
  if(i.type==='timer'&&elapsed(i)>=i.dur)i.acc=0;
  if(i.acc===0)i.fired=[];
  i.start=Date.now();i.done=false;ringing.delete(i.id);
  quitarMem(i);
  if(!quiet)emit(i,'start');
}
function pause(i,quiet){
  if(!i.start)return;
  i.acc=elapsed(i);i.start=null;
  if(!quiet)emit(i,'pause');
}
function reset(i,quiet){
  i.acc=0;i.start=null;i.done=false;i.fired=[];ringing.delete(i.id);
  quitarMem(i);
  if(!quiet)emit(i,'reset');
}
function push(){
  if(!window.AndroidBridge)return;
  const j=JSON.stringify(S.items.map(i=>({id:i.id,n:i.name,t:fmt(shown(i)),r:!!i.start,d:!!i.done,a:ringing.has(i.id)})));
  if(j!==lastPush){lastPush=j;AndroidBridge.estado(j)}
}
function tick(){
  let run=false,changed=false;
  S.items.forEach(i=>{
    if(!i.start)return;
    run=true;
    i.cmds.forEach((c,k)=>{
      if((c.w==='at'||c.w==='rem')&&!i.fired.includes(k)&&due(i,c)){i.fired.push(k);changed=true;fire(c)}
    });
    if(i.start&&i.type==='timer'&&elapsed(i)>=i.dur){
      i.acc=i.dur;i.start=null;i.done=true;ringing.add(i.id);changed=true;
      notify('⏰ '+i.name+' terminó','Temporizador finalizado','fin-'+i.id,false);
      emit(i,'finish');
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
  push();
}
const worker=new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),500)'])));
worker.onmessage=tick;

/* ---------- acciones ---------- */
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
  else if(a==='cmd')emit(it,'manual');
  else if(a==='edit'){iDlg(it);return}
  else if(a==='del'){
    if(confirm('¿Borrar "'+it.name+'"?')){S.items=S.items.filter(x=>x!==it);limpiar([id])}else return;
  }
  else if(a==='gpause'){
    /* pausa en silencio los que corren y los SUMA a la lista de anotados (no borra lo anterior) */
    const run=gi.filter(x=>x.start);
    gr.mem=[...new Set([...(gr.mem||[]).filter(m=>gi.some(y=>y.id===m)),...run.map(x=>x.id)])];
    run.forEach(x=>pause(x,true));
  }
  else if(a==='gplay'){
    /* reanuda en silencio solo los anotados; si no hay anotados, no hace nada */
    const ids=(gr.mem||[]).filter(m=>gi.some(y=>y.id===m));
    gi.filter(x=>ids.includes(x.id)).forEach(x=>play(x,true));
    gr.mem=[];
  }
  else if(a==='greset'){gi.forEach(x=>reset(x,true));gr.mem=[]}
  else if(a==='gedit'){gDlg(gr);return}
  else if(a==='gdel'){
    if(confirm('¿Borrar el grupo "'+gr.name+'" y sus '+gi.length+' reloj(es)?')){
      S.items=S.items.filter(x=>x.g!==id);S.groups=S.groups.filter(x=>x!==gr);limpiar(gi.map(x=>x.id));
    }else return;
  }
  else if(a==='silence')ringing.clear();
  save();render();
});

/* control desde la ventana flotante nativa */
window.flotante={
  alternar(id){
    const i=S.items.find(x=>x.id===id);if(!i)return;
    if(ringing.has(id))ringing.delete(id);
    else if(i.start)pause(i);
    else play(i);
    save();render();
  }
};

/* ---------- diálogos ---------- */
function dialog(title,body,ok){
  const d=$('#dlg');
  d.innerHTML='<h3>'+title+'</h3><div class="f">'+body+'</div><div class="row"><button id="no">Cancelar</button><button id="si" class="p">Guardar</button></div>';
  d.showModal();
  $('#no').onclick=()=>d.close();
  $('#si').onclick=async()=>{if((await ok())!==false)d.close()};
}
function gDlg(g){
  dialog(g?'Editar grupo':'Nuevo grupo',
    '<label>Nombre<input id="n" value="'+esc(g?g.name:'')+'"></label><label>Color<input id="c" type="color" value="'+(g?g.color:'#8d5524')+'"></label>',
    ()=>{
      const n=$('#n').value.trim();if(!n)return false;
      if(g){g.name=n;g.color=$('#c').value}
      else S.groups.push({id:uid(),name:n,color:$('#c').value,mem:[]});
      save();render();
    });
}

/* ----- editor de comandos: un desplegable por grupo ----- */
const WH=[['manual','⚡ Al tocar su botón ⚡'],['start','Al iniciar'],['pause','Al pausar'],['reset','Al reiniciar'],['finish','Al terminar (temporizador)'],['at','Al transcurrir…'],['rem','Cuando falten… (temporizador)']];
const AC=[['start','Iniciar'],['pause','Pausar'],['reset','Reiniciar'],['toggle','Alternar (iniciar/pausar)']];
function cmHTML(list){
  return list.map(c=>{
    const mm=Math.floor((c.at||0)/60),ss=(c.at||0)%60,t=c.t||[],ab=c.ab||[];
    const grupos=S.groups.map(g=>{
      const its=S.items.filter(x=>x.g===g.id);
      const abierto=ab.includes(g.id);
      return '<div class="gx" data-g="'+g.id+'">'+
        '<button type="button" class="gb"><span><span class="fl">'+(abierto?'▾':'▸')+'</span> '+esc(g.name)+'</span><small class="n"></small></button>'+
        '<div class="gbody" style="display:'+(abierto?'block':'none')+'">'+
        (its.length
          ?'<label class="ck"><input type="checkbox" class="ga"><b>Todo el grupo</b></label>'+
            its.map(x=>'<label class="ck ind"><input type="checkbox" class="tk" value="'+x.id+'"'+(t.includes(x.id)?' checked':'')+'>'+(x.type==='timer'?'⏳ ':'⏱ ')+esc(x.name)+'</label>').join('')
          :'<small>Sin relojes</small>')+
        '</div></div>';
    }).join('');
    return '<div class="cm">'+
    '<label>Cuándo<select class="w">'+WH.map(o=>'<option value="'+o[0]+'"'+(o[0]===c.w?' selected':'')+'>'+o[1]+'</option>').join('')+'</select></label>'+
    '<div class="tm hms" style="display:'+((c.w==='at'||c.w==='rem')?'flex':'none')+'"><input class="mi" type="number" min="0" placeholder="min" value="'+mm+'"><input class="se" type="number" min="0" placeholder="seg" value="'+ss+'"></div>'+
    '<label>Acción<select class="a">'+AC.map(o=>'<option value="'+o[0]+'"'+(o[0]===c.a?' selected':'')+'>'+o[1]+'</option>').join('')+'</select></label>'+
    '<details'+(c.dop?' open':'')+'><summary>Sobre qué relojes (0)</summary>'+(S.groups.length?grupos:'<small>Aún no hay grupos</small>')+'</details>'+
    '<button class="rm" type="button">Quitar comando</button></div>';
  }).join('');
}
function cuentas(row){
  let tot=0;
  row.querySelectorAll('.gx').forEach(gx=>{
    const todos=gx.querySelectorAll('.tk'),on=gx.querySelectorAll('.tk:checked');
    gx.querySelector('.n').textContent='('+on.length+'/'+todos.length+')';
    const ga=gx.querySelector('.ga');
    if(ga){ga.checked=todos.length>0&&on.length===todos.length;ga.indeterminate=on.length>0&&on.length<todos.length}
    gx.querySelector('.gb').classList.toggle('sel',on.length>0);
    tot+=on.length;
  });
  row.querySelector('summary').textContent='Sobre qué relojes ('+tot+')';
}
function cmCollect(){
  return [...document.querySelectorAll('#cm .cm')].map(r=>({
    w:r.querySelector('.w').value,
    at:(+r.querySelector('.mi').value||0)*60+(+r.querySelector('.se').value||0),
    a:r.querySelector('.a').value,
    t:[...r.querySelectorAll('.tk:checked')].map(x=>x.value),
    ab:[...r.querySelectorAll('.gx')].filter(g=>g.querySelector('.gbody').style.display!=='none').map(g=>g.dataset.g),
    dop:r.querySelector('details').open
  }));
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
    '<div id="dd"><label>Duración (h / min / seg)</label><div class="hms"><input id="h" type="number" min="0" placeholder="h"><input id="m" type="number" min="0" placeholder="min"><input id="s" type="number" min="0" placeholder="seg"></div></div>'+
    '<label>⚡ Comandos sobre otros relojes</label><div id="cm"></div><button id="addc" type="button">+ Comando</button>',
    ()=>{
      const n=$('#n').value.trim();if(!n)return false;
      const type=$('#ty').value;
      const dur=(+$('#h').value*3600+ +$('#m').value*60+ +$('#s').value)*1000;
      if(type==='timer'&&dur<=0){alert('Pon una duración');return false}
      const tags=$('#tg').value.split(',').map(x=>x.trim().replace(/^#/,'')).filter(Boolean);
      const cmds=cmCollect().filter(c=>c.t.length).map(c=>({w:c.w,at:c.at,a:c.a,t:c.t}));
      if(i){
        if(i.type!==type){i.acc=0;i.start=null;i.done=false;i.fired=[];ringing.delete(i.id)}
        Object.assign(i,{type,name:n,g:$('#g').value,tags,dur,cmds});
        refired(i);
      }else S.items.push({id:uid(),type,name:n,g:$('#g').value,tags,dur,acc:0,start:null,done:false,cmds,fired:[]});
      save();render();
    });
  $('#ty').value=i?i.type:'timer';
  $('#n').value=i?i.name:'';
  $('#g').value=i?i.g:S.groups[0].id;
  $('#tg').value=i?i.tags.join(', '):'';
  $('#h').value=Math.floor(s/3600);$('#m').value=Math.floor(s%3600/60);$('#s').value=s%60;
  const vis=()=>{$('#dd').style.display=$('#ty').value==='timer'?'block':'none'};
  $('#ty').onchange=vis;vis();
  let cm=i?JSON.parse(JSON.stringify(i.cmds||[])):[];
  const pintar=()=>{
    $('#cm').innerHTML=cmHTML(cm);
    document.querySelectorAll('#cm .cm').forEach(cuentas);
  };
  $('#cm').onchange=e=>{
    const el=e.target,row=el.closest('.cm');if(!row)return;
    if(el.classList.contains('w')){
      row.querySelector('.tm').style.display=(el.value==='at'||el.value==='rem')?'flex':'none';
      return;
    }
    if(el.classList.contains('ga')){
      el.closest('.gx').querySelectorAll('.tk').forEach(x=>{x.checked=el.checked});
    }else if(!el.classList.contains('tk'))return;
    cuentas(row);
  };
  $('#cm').onclick=e=>{
    const gb=e.target.closest('.gb');
    if(gb){
      const cuerpo=gb.parentElement.querySelector('.gbody');
      const abrir=cuerpo.style.display==='none';
      cuerpo.style.display=abrir?'block':'none';
      gb.querySelector('.fl').textContent=abrir?'▾':'▸';
      return;
    }
    const b=e.target.closest('.rm');if(!b)return;
    const k=[...document.querySelectorAll('#cm .cm')].indexOf(b.closest('.cm'));
    cm=cmCollect();cm.splice(k,1);pintar();
  };
  $('#addc').onclick=()=>{cm=cmCollect();cm.push({w:'manual',at:60,a:'start',t:[],ab:[],dop:true});pintar()};
  pintar();
}

/* ----- respaldo ----- */
function leerArchivo(f){
  return new Promise((ok,mal)=>{
    const r=new FileReader();
    r.onload=()=>ok(String(r.result||''));
    r.onerror=()=>mal(r.error);
    r.readAsText(f);
  });
}
function leer(t){
  t=String(t||'').replace(/[\u200B-\u200D\uFEFF]/g,'').trim();
  if(!t)return{error:'El texto está vacío (0 caracteres). Si elegiste un archivo, puede estar vacío: vuelve a generar el respaldo en la app original.'};
  const a=t.indexOf('{'),b=t.lastIndexOf('}');
  if(a<0||b<a)return{error:'No encontré un respaldo en el texto ('+t.length+' caracteres). Debe empezar con { y terminar con }.'};
  const cuerpo=t.slice(a,b+1);
  const intentos=[cuerpo,cuerpo.replace(/[“”„‟]/g,'"').replace(/[‘’]/g,"'")];
  let ultimo='';
  for(const x of intentos){
    try{
      const d=JSON.parse(x);
      if(!d.groups||!d.items)return{error:'El texto es válido pero no parece un respaldo de CocoaCacao.'};
      return{d:fix(d)};
    }catch(e){ultimo=e.message}
  }
  return{error:'El texto está incompleto o alterado ('+t.length+' caracteres leídos). Detalle: '+ultimo};
}
function rDlg(){
  const nat=!!window.AndroidBridge;
  dialog('Restaurar respaldo',
    '<label>Pega aquí el respaldo<textarea id="rt" rows="7" style="width:100%;font-size:13px;background:#1e130e;color:inherit;border:1px solid #5d4037;border-radius:8px;padding:8px"></textarea></label>'+
    (nat?'':'<label>…o elige el archivo .json<input id="rf" type="file" accept=".json,.txt,application/json,text/plain"></label>')+
    '<p id="ri" style="font-size:13px"></p><p id="re" style="color:#ef9a9a;font-size:13px"></p>',
    async()=>{
      $('#re').textContent='';
      let txt=$('#rt').value;
      const f=$('#rf')&&$('#rf').files[0];
      let origen='';
      if(!txt.trim()&&f){
        origen='Archivo «'+f.name+'» ('+f.size+' bytes). ';
        try{txt=await leerArchivo(f)}
        catch(e){$('#re').textContent=origen+'No pude leerlo: '+e;return false}
      }
      const r=leer(txt);
      if(r.error){$('#re').textContent=origen+r.error;return false}
      S=r.d;save();render();
    });
  if($('#rf'))$('#rf').onchange=async()=>{
    const f=$('#rf').files[0];if(!f)return;
    $('#re').textContent='';
    try{
      const t=await leerArchivo(f);
      $('#rt').value=t;
      $('#ri').textContent='Archivo leído: «'+f.name+'», '+t.length+' caracteres. Toca Guardar.';
    }catch(e){$('#re').textContent='No pude leer el archivo: '+e}
  };
}
function aDlg(){
  const c=S.cfg,nat=!!window.AndroidBridge;
  dialog('Ajustes',
    '<label><input type="checkbox" id="k" '+(c.keep?'checked':'')+'>Mantener activo en segundo plano</label>'+
    '<label><input type="checkbox" id="w" '+(c.wake?'checked':'')+'>Mantener pantalla encendida mientras corre</label>'+
    '<label><input type="checkbox" id="so" '+(c.sound?'checked':'')+'>Sonido de alarma</label>'+
    (nat?'<label><input type="checkbox" id="fl" '+(c.float?'checked':'')+'>Ventana flotante sobre otras apps</label>':'<button id="pn">🔔 Permitir notificaciones</button>')+
    '<button id="bk">📋 Copiar respaldo</button>'+
    (nat?'':'<button id="bf">💾 Guardar respaldo en archivo</button>')+
    '<button id="rs">📥 Restaurar respaldo</button>',
    ()=>{
      c.keep=$('#k').checked;c.wake=$('#w').checked;c.sound=$('#so').checked;
      if(nat){c.float=$('#fl').checked;AndroidBridge.flotar(c.float)}
      save();
    });
  if($('#pn'))$('#pn').onclick=()=>{unlock();Notification.requestPermission()};
  $('#bk').onclick=async()=>{
    const j=JSON.stringify(S);
    try{await navigator.clipboard.writeText(j);alert('Respaldo copiado ('+j.length+' caracteres). Pégalo en una nota para guardarlo.')}
    catch(e){prompt('Copia este respaldo:',j)}
  };
  if($('#bf'))$('#bf').onclick=()=>{
    const j=JSON.stringify(S);
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([j],{type:'application/json'}));
    a.download='cocoacacao-respaldo.json';
    a.click();
    alert('Respaldo guardado ('+j.length+' caracteres). Búscalo en Descargas como cocoacacao-respaldo.json');
  };
  $('#rs').onclick=rDlg;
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
    const espera=(g.mem||[]).length;
    return '<section style="--c:'+g.color+'"><div class="gh"><div><h2>'+esc(g.name)+'</h2>'+
      (espera?'<small class="mem">⏸ '+espera+' en espera</small>':'')+'</div><div>'+
      '<button data-a="gplay" data-id="'+g.id+'">▶</button> <button data-a="gpause" data-id="'+g.id+'">⏸</button> '+
      '<button data-a="greset" data-id="'+g.id+'">⟲</button> <button data-a="gedit" data-id="'+g.id+'">✏️</button> '+
      '<button data-a="gdel" data-id="'+g.id+'">🗑</button></div></div>'+
      (its.length?its.map(card).join(''):'<div class="vacio">Sin relojes</div>')+'</section>';
  }).join('');
  tick();
}
function card(i){
  const nc=i.cmds.length,man=i.cmds.some(c=>c.w==='manual');
  return '<div class="card '+(i.start?'run':'')+(i.done?' done':'')+'"><div class="top"><b>'+esc(i.name)+'</b><span>'+(i.type==='timer'?'⏳':'⏱')+'</span></div>'+
    '<div class="tags">'+i.tags.map(t=>'<span>#'+esc(t)+'</span>').join('')+(nc?'<span>⚡'+nc+'</span>':'')+'</div>'+
    '<div class="time" id="t-'+i.id+'">'+fmt(shown(i))+'</div><div class="btns">'+
    (i.start?'<button data-a="pause" data-id="'+i.id+'">⏸ Pausa</button>':'<button class="p" data-a="play" data-id="'+i.id+'">▶ Iniciar</button>')+
    '<button data-a="reset" data-id="'+i.id+'">⟲</button>'+
    (man?'<button data-a="cmd" data-id="'+i.id+'">⚡</button>':'')+
    '<button data-a="edit" data-id="'+i.id+'">✏️</button><button data-a="del" data-id="'+i.id+'">🗑</button></div></div>';
}

if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');
if(window.AndroidBridge)AndroidBridge.flotar(!!S.cfg.float);
render();

/* ---------- pantalla de inicio (GIF 3 s) ---------- */
(function(){
  const sp=document.getElementById('splash');if(!sp)return;
  const im=sp.querySelector('img');
  let ok=false;
  const ocultar=()=>{if(ok)return;ok=true;sp.classList.add('off');setTimeout(()=>sp.remove(),500)};
  let t=setTimeout(ocultar,4500);
  const iniciar=()=>{clearTimeout(t);setTimeout(ocultar,3000)};
  if(im.complete)iniciar();else{im.onload=iniciar;im.onerror=ocultar}
})();
