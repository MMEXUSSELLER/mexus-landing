// Trabaja con nosotros: elegir el CV y mandarlo a /api/cv.
(function(){
var T=window.MXL||{},form=$('#jf'),drop=$('#drop'),cv=$('#cv'),err=$('#jerr'),btn=$('button[type=submit]',form),file=null,MAX=5*1048576;
function say(m){err.textContent=m||'';err.hidden=!m}
function setF(f){if(!f)return;if(!/\.(pdf|docx?)$/i.test(f.name)){say(T.tipo);return}if(f.size>MAX){say(T.peso);return}
 say('');file=f;drop.classList.add('has');$('#dn').textContent=f.name;$('#ds').textContent=(f.size/1048576).toFixed(1)+' MB · '+T.cambiar}
cv.addEventListener('change',function(){setF(cv.files[0])});
['dragenter','dragover'].forEach(function(ev){drop.addEventListener(ev,function(e){e.preventDefault();drop.classList.add('over')})});
['dragleave','drop'].forEach(function(ev){drop.addEventListener(ev,function(e){e.preventDefault();drop.classList.remove('over')})});
drop.addEventListener('drop',function(e){setF(e.dataTransfer.files[0])});
function busy(o){btn.disabled=o;btn.classList.toggle('busy',o);btn.firstChild.textContent=o?T.enviando:T.enviar}
form.addEventListener('submit',function(e){e.preventDefault();if(btn.disabled)return;
 if(!file){say(T.falta);drop.scrollIntoView({block:'center'});return}
 say('');busy(true);
 var r=new FileReader();
 r.onerror=function(){busy(false);say(T.leer)};
 r.onload=function(){var d=new FormData(form);
  fetch('/api/cv',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({nombre:d.get('n'),correo:d.get('e'),area:d.get('a'),liga:d.get('l'),mensaje:d.get('m'),empresa_web:d.get('empresa_web'),idioma:document.documentElement.lang.slice(0,2),archivo:r.result})})
  .then(function(x){return x.json().catch(function(){return {}}).then(function(j){return {s:x.status,j:j}})})
  .then(function(x){busy(false);if(x.s===200&&x.j.ok){form.style.display='none';$('#jok').classList.add('on');$('#jok').scrollIntoView({block:'center'})}else say(T.fallo.replace('{c}',x.s)+(x.j.error?' ('+x.j.error+')':''))})
  .catch(function(){busy(false);say(T.red)})};
 r.readAsDataURL(file)});
})();
