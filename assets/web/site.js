var NA=location.hash==='#noanim'||matchMedia('(prefers-reduced-motion: reduce)').matches;
var $=function(q,c){return (c||document).querySelector(q)},$$=function(q,c){return [].slice.call((c||document).querySelectorAll(q))};
if(!NA)document.documentElement.classList.add('anim');
// entradas al hacer scroll
$$('section .eyebrow,section h2,section .lead,.card,.tm,.mani li,details,.app,.log,.flow,.stat,.badges,.eng .fox,.final .fox,.casa .ph,.sv2,.bento,.jf,.hint').forEach(function(e){if(e.closest('.view'))return;e.classList.add('rv');var sib=e.parentElement?[].indexOf.call(e.parentElement.children,e):0;e.style.setProperty('--d',Math.min(sib,6)*0.07+'s')});
var io=new IntersectionObserver(function(es){es.forEach(function(x){if(x.isIntersecting){x.target.classList.add('in');io.unobserve(x.target)}})},{threshold:.12});
$$('.rv').forEach(function(e){NA?e.classList.add('in'):io.observe(e)});
// barra de progreso
var prog=$('#prog');
function onS(){var h=document.documentElement;prog.style.width=(h.scrollTop/(h.scrollHeight-innerHeight)*100)+'%';}
addEventListener('scroll',onS,{passive:true});addEventListener('resize',onS);onS();

// menú y páginas
var drw=$('#drw'),ovl=$('#ovl'),hb=$('#hb');
function menu(o){drw.classList.toggle('on',o);ovl.classList.toggle('on',o);hb.setAttribute('aria-expanded',o);drw.setAttribute('aria-hidden',!o)}
hb.onclick=function(){menu(true)};$('#hbx').onclick=function(){menu(false)};ovl.onclick=function(){menu(false)};
$$('#drw a').forEach(function(a){a.addEventListener('click',function(){menu(false)})});
addEventListener('keydown',function(e){if(e.key==='Escape')menu(false)});
