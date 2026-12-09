// números
function fmt(n,d){return n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d})}
function count(el,from,to,d,pre,suf,ms){if(NA){el.textContent=pre+fmt(to,d)+suf;return}var t0=performance.now();(function f(t){var k=Math.max(0,Math.min(1,(t-t0)/ms));k=1-Math.pow(1-k,3);el.textContent=pre+fmt(from+(to-from)*k,d)+suf;if(k<1)requestAnimationFrame(f)})(t0)}
var cio=new IntersectionObserver(function(es){es.forEach(function(x){if(x.isIntersecting){var e=x.target;count(e,0,+e.dataset.c,0,e.dataset.p||'',e.dataset.s||'',1400);cio.unobserve(e)}})},{threshold:.6});
$$('[data-c]').forEach(function(e){if(!NA)cio.observe(e)});
// perfiles
$$('#who button').forEach(function(b){b.onclick=function(){$$('#who button').forEach(function(x){x.classList.remove('on')});b.classList.add('on');$$('.whop').forEach(function(p){p.hidden=p.dataset.w!==b.dataset.i})}});
// dashboard del hero
var M={us:{cur:'USD',v:[48920,1684,11.2,14.6],d:['▲ 24.3%','▲ 18.1%','▼ 3.4 pts','▲ 11.5%'],h:[38,44,41,52,48,57,61,55,63,70,66,74,69,78,84,80,88,92]},
       mx:{cur:'MXN',v:[912400,3240,9.8,12.9],d:['▲ 16.8%','▲ 12.4%','▼ 1.9 pts','▲ 6.2%'],h:[52,48,60,58,66,62,70,64,72,76,71,80,78,74,86,90,84,95]},
       ca:{cur:'CAD',v:[9310,402,12.4,11.8],d:['▲ 31.0%','▲ 27.5%','▼ 2.2 pts','▲ 8.9%'],h:[20,26,24,30,36,33,42,40,48,46,55,58,62,60,70,76,82,90]}};
var cur={v:[0,0,0,0]},bars=$('#bars');bars.innerHTML=M.us.h.map(function(){return '<i style="height:4%"></i>'}).join('');
function setM(k){var m=M[k];$$('#mk button').forEach(function(x){x.classList.toggle('on',x.dataset.m===k)});$('#cur').textContent=m.cur;
 count($('#k0'),cur.v[0],m.v[0],0,'$','',800);count($('#k1'),cur.v[1],m.v[1],0,'','',800);count($('#k2'),cur.v[2],m.v[2],1,'','%',800);count($('#k3'),cur.v[3],m.v[3],1,'','%',800);
 m.d.forEach(function(t,i){$('#d'+i).textContent=t+MXL.vs});$$('i',bars).forEach(function(b,i){b.style.height=m.h[i]+'%'});cur=m}
$$('#mk button').forEach(function(b){b.onclick=function(){setM(b.dataset.m)}});setTimeout(function(){setM('us')},NA?0:250);
var T=MXL.tick,ti=0,tk=$('#tick');
if(!NA)setInterval(function(){tk.style.opacity=0;setTimeout(function(){ti=(ti+1)%T.length;tk.textContent=T[ti];tk.style.opacity=1},350)},2800);
// KAI
var S=MXL.kai,si=0,stt=$('#stt');
if(!NA)setInterval(function(){stt.style.opacity=0;setTimeout(function(){si=(si+1)%S.length;stt.textContent=S[si];stt.style.opacity=1},300)},2400);
$$('.ln').forEach(function(e,i){e.classList.add('rv');e.style.setProperty('--d',(0.25+i*0.45)+'s');NA?e.classList.add('in'):io.observe(e)});
// plataforma
var touched=false,order=['c','p','i'];
function show(t){$$('#tabs button').forEach(function(x){x.classList.toggle('on',x.dataset.t===t)});$$('.view').forEach(function(p){var on=p.dataset.p===t;p.classList.toggle('on',on);$$('.bar i',p).forEach(function(b){b.style.width=on?'0%':b.style.width;if(on)setTimeout(function(){b.style.width=b.dataset.w+'%'},NA?0:80)})})}
$$('#tabs button').forEach(function(b){b.onclick=function(){touched=true;show(b.dataset.t)}});
var appVis=false;new IntersectionObserver(function(es){appVis=es[0].isIntersecting},{threshold:.3}).observe($('.app'));
if(!NA)setInterval(function(){if(touched||!appVis)return;var c=$('#tabs button.on').dataset.t;show(order[(order.indexOf(c)+1)%3])},6000);
if(NA)$$('.bar i').forEach(function(b){b.style.width=b.dataset.w+'%'});
// marcas: dos renglones, arrastrables con inercia
$$('.marq').forEach(function(m){var t=m.firstElementChild,dir=+m.dataset.dir,base=dir*0.085,v=base,x=0,half=0,drag=false,lx=0,lt=0,last=performance.now();
 function sz(){half=t.scrollWidth/2;if(dir>0&&x===0)x=-half}sz();addEventListener('resize',sz);addEventListener('load',sz);
 function put(){if(half){while(x<=-half)x+=half;while(x>0)x-=half}t.style.transform='translate3d('+x+'px,0,0)'}
 m.addEventListener('pointerdown',function(e){drag=true;lx=e.clientX;lt=performance.now();v=0;m.setPointerCapture(e.pointerId)});
 m.addEventListener('pointermove',function(e){if(!drag)return;var n=performance.now(),dx=e.clientX-lx;x+=dx;var dt=Math.max(1,n-lt);v=.7*v+.3*(dx/dt);lx=e.clientX;lt=n;put()});
 function up(){if(!drag)return;drag=false;v=Math.max(-4,Math.min(4,v))}m.addEventListener('pointerup',up);m.addEventListener('pointercancel',up);
 put();if(NA)return;(function f(n){var dt=Math.min(50,n-last);last=n;if(!drag){x+=v*dt;v+=(base-v)*Math.min(1,dt*0.0022)}put();requestAnimationFrame(f)})(last)});
// mapa MX -> US (sección fija)
var ST=MXL.ruta;
var mgo=$('#mgo'),RL=mgo.getTotalLength(),van=$('#van'),map=$('#map'),pin=$('#pin'),arcsEl=$$('.m-arc'),dstg=$$('.dstg'),stps=$$('.stp'),dots=$$('#cdots i'),capI=-1,VB0=map.getAttribute('viewBox');
mgo.style.strokeDasharray=RL;
var lp=$('#pt1'),fl=.6,bd=1e9;for(var q=0;q<=RL;q+=2){var pp=mgo.getPointAtLength(q),dd=Math.hypot(pp.x-lp.cx.baseVal.value,pp.y-lp.cy.baseVal.value);if(dd<bd){bd=dd;fl=q/RL}}
var RE=.66,P0=.07,TH=[0,P0+fl*(RE-P0)*.5,P0+fl*(RE-P0),RE,RE+.09,.92];
var FL=[['fl1',[-22,-16],[0,-26],[11,5],[-8,-13]],['fl2',[0,-26],[22,-16],[-11,5],[8,-13]],['fl3',[-22,-16],[0,-6],[11,-5],[-9,7]],['fl4',[0,-6],[22,-16],[-11,-5],[9,7]]];
function setBox(o){FL.forEach(function(f){var vx=f[3][0]+(f[4][0]-f[3][0])*o,vy=f[3][1]+(f[4][1]-f[3][1])*o,a=f[1],b=f[2];$('#'+f[0]).setAttribute('points',a[0]+','+a[1]+' '+b[0]+','+b[1]+' '+(b[0]+vx)+','+(b[1]+vy)+' '+(a[0]+vx)+','+(a[1]+vy))});$('#seal').style.opacity=Math.max(0,1-o*8);$('#bitems').style.opacity=Math.min(1,o*1.6)}
var NSV='http://www.w3.org/2000/svg',minisG=$('#minis'),minis=arcsEl.map(function(e){var g=document.createElementNS(NSV,'g');g.setAttribute('class','mini');g.innerHTML='<path d="M0 -9 L8 -5.5 L0 -2 L-8 -5.5 Z" fill="#E4C08C"/><path d="M0 -2 L8 -5.5 L8 3.5 L0 7 Z" fill="#A97A41"/><path d="M0 -2 L-8 -5.5 L-8 3.5 L0 7 Z" fill="#C9995C"/><path d="M-6.5 -1 Q-3.5 3.5 -1 2.5" fill="none" stroke="#F47920" stroke-width="1.6" stroke-linecap="round"/>';minisG.appendChild(g);return {g:g,p:e,len:e.getTotalLength()}});
function mob(){return innerWidth<=1000}
function fitMap(){map.setAttribute('viewBox',mob()?'18 12 958 705':VB0)}
function drive(p){var f=Math.max(0,Math.min(1,(p-P0)/(RE-P0)));setBox(Math.max(1-Math.min(1,p/(P0*.8)),Math.max(0,Math.min(1,(p-RE)/.07))));mgo.style.strokeDashoffset=RL*(1-f);var a=mgo.getPointAtLength(f*RL);var vs=mob()?2.5:1.35;van.setAttribute('transform','translate('+a.x+','+(a.y-24*vs)+') scale('+vs+')');
 var k=0;TH.forEach(function(t,i){if(p>=t-.004)k=i});
 $('#pt0').classList.add('on');$('#lb0').classList.add('on');$('#pt1').classList.toggle('on',k>=2);$('#lb1').classList.toggle('on',k>=2);$('#pt2').classList.toggle('on',k>=3);$('#lb2').classList.toggle('on',k>=3);
 var qa=Math.max(0,Math.min(1,(p-(RE+.07))/.17)),ms=mob()?2.3:1.15;arcsEl.forEach(function(e,i){var qi=Math.max(0,Math.min(1,qa*(1+arcsEl.length*.06)-i*.06));e.style.strokeDashoffset=1-qi;var mm=minis[i],mp=mm.p.getPointAtLength(qi*mm.len),sc=ms*(.55+.45*Math.min(1,qi*4));mm.g.setAttribute('transform','translate('+mp.x+','+(mp.y-4*ms)+') scale('+sc+')');mm.g.style.opacity=qi>0?1:0;dstg[i].lastChild.classList.toggle('on',qi>=1);dstg[i].classList.toggle('live',k>=5&&qi>=1)});
 stps.forEach(function(e,i){e.classList.toggle('on',i===k);e.classList.toggle('done',i<k)});dots.forEach(function(d,i){d.classList.toggle('on',i<=k)});
 if(k!==capI){capI=k;$('#cn').textContent='0'+(k+1);$('#ct').textContent=ST[k][0];$('#cx').textContent=ST[k][1]}}
function onR(){var r=pin.getBoundingClientRect(),room=r.height-(innerHeight-72),raw=(72-r.top)/room;document.body.classList.toggle('pinned',!NA&&room>50&&raw>-.05&&raw<1.02);drive(NA||room<50?1:Math.max(0,Math.min(1,raw)))}
fitMap();addEventListener('scroll',onR,{passive:true});addEventListener('resize',function(){fitMap();onR()});onR();
// servicios: abrir al tocar
$$('.sv2').forEach(function(c){function tg(){var was=c.classList.contains('on');$$('.sv2').forEach(function(x){x.classList.remove('on');x.setAttribute('aria-expanded','false')});if(!was){c.classList.add('on');c.setAttribute('aria-expanded','true')}}c.addEventListener('click',tg);c.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();tg()}})});
// marcas: cargar la tira completa al acercarse
(function(){var ms=$$('.marq');if(!ms.length)return;var o=new IntersectionObserver(function(es){if(!es.some(function(x){return x.isIntersecting}))return;o.disconnect();$$('.marq img').forEach(function(i){i.loading='eager'})},{rootMargin:'900px 0px'});ms.forEach(function(m){o.observe(m)})})();
