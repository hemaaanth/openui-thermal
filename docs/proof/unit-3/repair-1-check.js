(async()=>{
const S=ms=>new Promise(r=>setTimeout(r,ms));
const $=s=>document.querySelector(s);
const ed=$('#source');
const dl=()=>({png:$('#dl-png').disabled,bin:$('#dl-bin').disabled,bytes:$('#proof-bytes').textContent});
const type=v=>{ed.value=v;ed.dispatchEvent(new Event('input',{bubbles:true}));};
const out={};
// F4: no page scroll on any slip, both widths
const btns=[...document.querySelectorAll('#gallery-list .slip-btn')];
out.F4=[];
for(const w of ['58','80']){ $(`.seg button[data-width="${w}"]`).click(); await S(300);
 for(const b of btns){ b.click(); await S(350); out.F4.push(`${w}/${b.dataset.id}:${document.documentElement.scrollWidth}`);} }
$('.seg button[data-width="80"]').click(); await S(300);
// F1
btns[2].click(); await S(500);
out.F1_valid=dl();
type(ed.value.replace('root = Card([','root = Card([Nope("x"), ')); out.F1_pending=dl(); await S(700);
out.F1_unknown={...dl(),stale:$('#machine').classList.contains('stale'),issues:$('#issues').textContent.slice(0,80)};
type('root = Card([])'); await S(700);
out.F1_blank={...dl(),issues:$('#issues').textContent.slice(0,80)};
type('root = Card([Heading("x"'); await S(700);
out.F1_broken=dl();
// F3
btns[2].click(); await S(500);
const custom=ed.value.replace('GATE CHANGE','GATE MOVED'); type(custom); await S(700);
const h0=location.hash;
$('#playback').click(); await S(400);
out.F1_playing=dl();
out.F3_midEditorShort=ed.value.length<custom.length;
$('#playback').click(); await S(2500);
out.F3_finish={same:ed.value===custom,hash:location.hash===h0,ro:ed.readOnly,dl:dl()};
$('#playback').click(); await S(400);
$('.seg button[data-width="58"]').click(); await S(800);
out.F3_width={same:ed.value===custom,hashW58:location.hash.startsWith('#w=58'),paperW:$('#machine').dataset.width};
$('#playback').click(); await S(400);
$('#reprint').click(); await S(800);
out.F3_reprint={same:ed.value===custom};
// F5
const ev=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}); ed.dispatchEvent(ev);
out.F5_tabPrevented=ev.defaultPrevented;
type('root = Card([Heading("x"'); await S(700);
const rows=[...document.querySelectorAll('#issues li > *')];
out.F5_rows=rows.map(r=>r.tagName+':'+r.textContent.slice(0,30));
// F2
const cs=new CompressionStream('deflate-raw');const w=cs.writable.getWriter();w.write(new TextEncoder().encode('\n'.repeat(40000)));w.close();
const bytes=new Uint8Array(await new Response(cs.readable).arrayBuffer());
let b64=btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const t=performance.now(); location.hash='w=80&z='+b64; await S(800);
out.F2={linkLen:b64.length,ms:Math.round(performance.now()-t),editorLen:ed.value.length,gutterRows:$('#gutter').children.length,status:$('#status').textContent.slice(0,90),dl:dl()};
out.scrollW=document.documentElement.scrollWidth;
return JSON.stringify(out);
})()
