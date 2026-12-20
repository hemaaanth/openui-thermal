(async()=>{
const S=ms=>new Promise(r=>setTimeout(r,ms));
const $=s=>document.querySelector(s);
const ed=$('#source');
const dl=()=>({png:$('#dl-png').disabled?'off':'on',bin:$('#dl-bin').disabled?'off':'on',bytes:$('#proof-bytes').textContent});
const type=v=>{ed.value=v;ed.dispatchEvent(new Event('input',{bubbles:true}));};
const b64=u=>btoa(String.fromCharCode(...u)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const pipe=async(u,t)=>new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(t)).arrayBuffer());
const decodeHash=async()=>{const p=new URLSearchParams(location.hash.slice(1)); if(p.get('slip')) return 'slip='+p.get('slip'); const z=p.get('z'); return z? new TextDecoder().decode(await pipe(unb64(z),new DecompressionStream('deflate-raw'))):null;};
const out={};
// R1 rejected share link after a good render
$('.seg button[data-width="58"]').click(); await S(300);
type('root = Card([Heading("Desk test")])'); await S(800);
out.R1_before=dl();
location.hash='#w=80&z=4-IaBaOA-gAA'; await S(900);
out.R1_after={...dl(),editor:JSON.stringify(ed.value),issue:$('#issues').textContent.slice(0,70)};
// R2a Playback started inside the edit debounce; no Copy link; hash after completion
const btns=[...document.querySelectorAll('#gallery-list .slip-btn')];
btns[2].click(); await S(600);
let custom=ed.value.replace('GATE CHANGE','GATE MOVED'); type(custom); await S(50);
$('#playback').click(); await S(300);
$('#playback').click(); await S(1500);
out.R2a_hashAfterPlayback=(await decodeHash())===custom?'custom source':'OTHER: '+String(await decodeHash()).slice(0,40);
out.R2a_editorKept=ed.value===custom;
// R2b Copy link during Playback
btns[2].click(); await S(600);
custom=ed.value.replace('GATE CHANGE','GATE SHUT'); type(custom); await S(600);
$('#playback').click(); await S(500);
out.R2b_editorMidIsPrefix=ed.value.length<custom.length;
$('#share').click(); await S(400);
const mid=await decodeHash();
out.R2b_linkDuringPlayback=mid===custom?'full program':`PREFIX (${mid?mid.length:0} of ${custom.length} chars)`;
$('#playback').click(); await S(1500);
// R3 CR-only 601-line link
const cr='root = Card([Heading("CR")])'+'\r'.repeat(600);
location.hash='#w=80&z='+b64(await pipe(new TextEncoder().encode(cr),new CompressionStream('deflate-raw'))); await S(900);
out.R3_crLink={...dl(),editorLen:ed.value.length,gutterRows:$('#gutter').children.length,issue:$('#issues').textContent.slice(0,70)};
// R4 error deep in one long wrapped line
$('.seg button[data-width="80"]').click(); await S(300);
type('root = Card([Text("'+'hi '.repeat(600)+'")'); await S(900);
ed.scrollTop=0;
const ib=$('#issues button.issue:not(:disabled)');
out.R4_issue=ib?ib.textContent.slice(0,60):'none';
if(ib){ib.click(); await S(200);}
const lh=parseFloat(getComputedStyle(ed).lineHeight);
out.R4_scroll={scrollTop:Math.round(ed.scrollTop),scrollHeight:ed.scrollHeight,clientHeight:ed.clientHeight,caret:ed.selectionStart,len:ed.value.length};
return JSON.stringify(out,null,1);
})()
