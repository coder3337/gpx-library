/* GPX Library app. Kept out of index.html so the Content Security Policy can forbid inline scripts. */
'use strict';
{
const $ = s => document.querySelector(s);
const DRIVE = 'https://www.googleapis.com/drive/v3/';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
const SCOPE = 'https://www.googleapis.com/auth/drive';
/* Public OAuth client ID (not a secret: Google only accepts it from the authorized origin https://coder3337.github.io). Settings can override it. */
const DEFAULT_CID = '360247083435-bd3jjiqhuogv5mi906er0dhtitljtnli.apps.googleusercontent.com';
const cidNow = () => ls.get('gpx.cid') || DEFAULT_CID;
const COLORS = ['#e6194b','#2f9e44','#4363d8','#f58231','#911eb4','#0c8599','#f032e6','#9a6324','#800000','#1864ab','#5c940d','#c2255c'];
const ls = {get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}},del(k){try{localStorage.removeItem(k)}catch(e){}}};

const st = {token:null, exp:0, tc:null, email:null, root:null, nodes:{}, open:new Set(), layers:{}, target:null, colorIx:0, files:{}};

/* ---------- map ---------- */
const map = L.map('map',{zoomControl:true,preferCanvas:true,renderer:L.canvas({tolerance:8,padding:.5})}).setView([20,0],2);
const OSM='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const bases = {
  'Topo with contours (OpenTopoMap)': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',{maxZoom:17,maxNativeZoom:17,attribution:OSM+', SRTM | &copy; OpenTopoMap (CC-BY-SA)'}),
  'Esri World Topo (personal use)': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Tiles &copy; Esri'}),
  'Street (OpenStreetMap)': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:OSM}),
  'Cycling (CyclOSM)': L.tileLayer('https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',{maxZoom:20,attribution:OSM+' | CyclOSM'}),
  'Satellite (Esri, personal use)': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Tiles &copy; Esri, Maxar, Earthstar Geographics'})
};
const tfKey=ls.get('gpx.tf');
if(tfKey){
  const tf=s=>L.tileLayer('https://tile.thunderforest.com/'+s+'/{z}/{x}/{y}.png?apikey='+encodeURIComponent(tfKey),{maxZoom:22,attribution:'Maps &copy; Thunderforest, '+OSM});
  bases['Outdoors with contours (Thunderforest)']=tf('outdoors');
  bases['Landscape with contours (Thunderforest)']=tf('landscape');
}
const overlays = {
  'Hillshade': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,opacity:.35,attribution:'Hillshade &copy; Esri'}),
  'Hiking trails': L.tileLayer('https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png',{maxZoom:18,attribution:'&copy; waymarkedtrails.org'}),
  'Cycling routes': L.tileLayer('https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png',{maxZoom:18,attribution:'&copy; waymarkedtrails.org'}),
  'MTB trails': L.tileLayer('https://tile.waymarkedtrails.org/mtb/{z}/{x}/{y}.png',{maxZoom:18,attribution:'&copy; waymarkedtrails.org'})
};
const baseName = ls.get('gpx.base') && bases[ls.get('gpx.base')] ? ls.get('gpx.base') : 'Topo with contours (OpenTopoMap)';
bases[baseName].addTo(map);
let ovOn=[];try{ovOn=JSON.parse(ls.get('gpx.ov')||'[]')}catch(e){}
ovOn.forEach(n=>overlays[n]&&overlays[n].addTo(map));
L.control.layers(bases,overlays,{position:'topright'}).addTo(map);
L.control.scale({imperial:false}).addTo(map);
map.on('baselayerchange',e=>ls.set('gpx.base',e.name));
const saveOv=()=>ls.set('gpx.ov',JSON.stringify(Object.keys(overlays).filter(n=>map.hasLayer(overlays[n]))));
map.on('overlayadd overlayremove',saveOv);
const Loc=L.Control.extend({options:{position:'topleft'},onAdd(){const d=L.DomUtil.create('div','leaflet-bar');const a=L.DomUtil.create('a','locate',d);a.href='#';a.title='Show my location';a.textContent='◎';L.DomEvent.on(a,'click',e=>{L.DomEvent.preventDefault(e);L.DomEvent.stopPropagation(e);map.locate({setView:true,maxZoom:15})});return d}});
map.addControl(new Loc());
let locM=null;
map.on('locationfound',e=>{if(locM)map.removeLayer(locM);locM=L.circleMarker(e.latlng,{radius:7,color:'#fff',weight:2,fillColor:'#1c7ed6',fillOpacity:1}).addTo(map)});
map.on('locationerror',e=>toast('Location unavailable: '+e.message,1));
try{const v=JSON.parse(ls.get('gpx.view')||'null');if(v)map.setView(v.c,v.z)}catch(e){}
map.on('moveend',()=>ls.set('gpx.view',JSON.stringify({c:map.getCenter(),z:map.getZoom()})));

/* place search (OpenStreetMap Nominatim) */
$('#search').onsubmit=async e=>{
  e.preventDefault();const q=$('#sIn').value.trim();const box=$('#sres');if(!q){box.style.display='none';return}
  box.replaceChildren(el('div',{textContent:'Searching…'}));box.style.display='block';
  try{
    const r=await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q='+encodeURIComponent(q));
    const j=await r.json();
    box.replaceChildren(...(j.length?j.map(p=>el('div',{textContent:p.display_name,onclick:()=>{box.style.display='none';const b=p.boundingbox.map(Number);map.fitBounds([[b[0],b[2]],[b[1],b[3]]],{maxZoom:15})}})):[el('div',{textContent:'No places found'})]));
  }catch(err){box.replaceChildren(el('div',{textContent:'Search failed: '+err.message}))}
};
map.on('click',()=>$('#sres').style.display='none');

/* ---------- ui helpers ---------- */
let toastT;
function toast(msg,err){const t=$('#toast');t.textContent=msg;t.className=err?'err':'';t.style.display='block';clearTimeout(toastT);toastT=setTimeout(()=>t.style.display='none',err?7000:3000)}
function openM(id){$(id).classList.add('on')}
function closeM(id){$(id).classList.remove('on')}
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('.modal').classList.remove('on'));
function el(tag,props,...kids){const e=document.createElement(tag);Object.assign(e,props||{});kids.forEach(k=>e.append(k));return e}
function ask(title,sub,val,o={}){return new Promise(res=>{const inp=o.input!==false;$('#nmTitle').textContent=title;$('#nmSub').textContent=sub||'';$('#nmIn').hidden=!inp;$('#nmIn').value=val||'';$('#nmOk').textContent=o.ok||'Save';openM('#mName');setTimeout(()=>{if(inp){$('#nmIn').focus();$('#nmIn').select()}else $('#nmOk').focus()},30);
  const val_=()=>inp?($('#nmIn').value.trim()||null):true;
  const done=v=>{closeM('#mName');$('#nmOk').onclick=null;$('#nmIn').onkeydown=null;res(v)};
  $('#nmOk').onclick=()=>done(val_());
  $('#nmIn').onkeydown=e=>{if(e.key==='Enter')done(val_());if(e.key==='Escape')done(null)};
  $('#mName [data-close]').onclick=()=>done(null);})}
const askName=(t,s,v)=>ask(t,s,v);

/* ---------- auth ---------- */
$('#originTxt').textContent = location.origin;
$('#setBtn').onclick=()=>{$('#cidIn').value=cidNow();$('#tfIn').value=ls.get('gpx.tf')||'';openM('#mSet')};
$('#cidSave').onclick=()=>{const v=$('#cidIn').value.trim();if(!/\.apps\.googleusercontent\.com$/.test(v)){toast('That does not look like an OAuth client ID.',1);return}if(v===DEFAULT_CID)ls.del('gpx.cid');else ls.set('gpx.cid',v);st.tc=null;const tf=$('#tfIn').value.trim(),tfOld=ls.get('gpx.tf')||'';if(tf)ls.set('gpx.tf',tf);else ls.del('gpx.tf');closeM('#mSet');if(tf!==tfOld){toast('Saved. Reloading to add the new maps…');setTimeout(()=>location.reload(),900)}else toast('Saved. Now sign in.')};

function getTC(){
  const cid=cidNow();
  if(!cid){openM('#mSet');return null}
  if(!window.google||!google.accounts){toast('Google sign-in is still loading, try again in a moment.',1);return null}
  if(!st.tc) st.tc=google.accounts.oauth2.initTokenClient({client_id:cid,scope:SCOPE,callback:()=>{}});
  return st.tc;
}
function requestToken(prompt){
  return new Promise((res,rej)=>{
    const tc=getTC(); if(!tc) return rej(new Error('no client'));
    tc.callback=r=>{if(r.error)return rej(new Error(r.error_description||r.error));st.token=r.access_token;st.exp=Date.now()+(r.expires_in-60)*1000;saveSess();res()};
    tc.error_callback=e=>rej(new Error(e.message||e.type||'Sign-in cancelled'));
    const o={prompt}; if(st.email&&!prompt)o.hint=st.email; else if(ls.get('gpx.email')&&prompt==='')o.hint=ls.get('gpx.email');
    tc.requestAccessToken(o);
  });
}
/* The access token is kept in sessionStorage so a page refresh keeps you signed in.
   It lasts at most 1 hour, is never written to localStorage, and is cleared when the tab closes or you sign out. */
const ss={get(k){try{return sessionStorage.getItem(k)}catch(e){return null}},set(k,v){try{sessionStorage.setItem(k,v)}catch(e){}},del(k){try{sessionStorage.removeItem(k)}catch(e){}}};
function saveSess(){if(st.token)ss.set('gpx.sess',JSON.stringify({t:st.token,exp:st.exp,email:st.email||null}))}
let authWaiters=[];
function showLogin(reauth){
  const lg=$('#login');lg.classList.remove('gone');document.documentElement.classList.remove('sess');lg.dataset.reauth=reauth?'1':'';
  const em=st.email||ls.get('gpx.email');
  $('#loginTxt').textContent=em?'Continue as '+em:'Sign in with Google';$('#loginOther').hidden=!em;
  $('#loginNote').textContent=reauth?'Your Google session timed out. Continue to pick up where you left off.':'';
  startTopo();
}
function hideLogin(){$('#login').classList.add('gone');stopTopo()}
function needAuth(){return new Promise((res,rej)=>{authWaiters.push({res,rej});showLogin(true)})}
async function signIn(prompt){
  const reauth=$('#login').dataset.reauth==='1'&&st.email;
  try{await requestToken(prompt);}catch(e){toast('Sign-in failed: '+e.message,1);return}
  if(reauth){saveSess();hideLogin();const w=authWaiters;authWaiters=[];w.forEach(x=>x.res());return}
  try{
    const a=await (await api('about?fields=user(emailAddress,displayName)')).json();
    st.email=a.user.emailAddress; ls.set('gpx.email',st.email); saveSess();
  }catch(e){toast('Signed in, but Drive did not answer: '+e.message,1);return}
  enterApp(true);
}
function enterApp(fresh){
  $('#whoTxt').textContent=st.email; $('#switchBtn').hidden=false; $('#outBtn').hidden=false; hideLogin();
  if(fresh&&matchMedia('(max-width:760px)').matches)$('#side').classList.add('open');
  st.roots=loadRoots();$('#find').hidden=false;
  renderTop();
  if(st.roots.length){initRoots()}else{renderTree();openPicker()}
}
function signOut(){
  const t=st.token;
  clearAll();st.token=null;st.exp=0;st.email=null;st.roots=[];st.nodes={};st.files={};ss.del('gpx.sess');st.cache.clear();idb.clear();
  try{if(t&&window.google)google.accounts.oauth2.revoke(t,()=>{})}catch(e){}
  $('#whoTxt').textContent='Not signed in';$('#find').hidden=true;if(heat){map.removeLayer(heat);heat=null}st.sum.clear();$('#switchBtn').hidden=true;$('#outBtn').hidden=true;
  $('#tree').replaceChildren(el('div',{className:'empty',textContent:'Signed out.'}));
  const w=authWaiters;authWaiters=[];w.forEach(x=>x.rej(new Error('Signed out')));
  showLogin(false);
}

$('#signBtn').onclick=()=>signIn(ls.get('gpx.email')?'':'select_account');
$('#switchBtn').onclick=()=>{clearAll();st.email=null;st.token=null;ss.del('gpx.sess');$('#login').dataset.reauth='';signIn('select_account')};
$('#outBtn').onclick=signOut;

async function api(path,opts={},retry=true){
  if(!navigator.onLine)throw new TypeError('offline');
  if(!st.token||Date.now()>st.exp) await needAuth();
  const url=path.startsWith('http')?path:DRIVE+path;
  const r=await fetch(url,{...opts,headers:{Authorization:'Bearer '+st.token,...(opts.headers||{})}});
  if(r.status===401&&retry){st.token=null;st.exp=0;ss.del('gpx.sess');return api(path,opts,false)}
  if(!r.ok){let m=r.status+'';try{m=(await r.json()).error.message}catch(e){}throw new Error(m)}
  return r;
}
/* folder listings are remembered in this browser so the library still opens offline */
async function listChildren(q){
  if(!navigator.onLine){const c=await idb.get('list:'+q);if(c)return c;throw new Error('You are offline and this folder has not been opened before')}
  let out=[],pt='';
  try{do{
    const p=new URLSearchParams({q,pageSize:'1000',fields:'nextPageToken,files(id,name,mimeType,modifiedTime,size,appProperties,capabilities(canRename,canEdit))',orderBy:'folder,name_natural',supportsAllDrives:'true',includeItemsFromAllDrives:'true'});
    if(pt)p.set('pageToken',pt);
    const j=await (await api('files?'+p)).json(); out=out.concat(j.files||[]); pt=j.nextPageToken;
  }while(pt);}
  catch(e){const c=await idb.get('list:'+q);if(c&&(e instanceof TypeError||!navigator.onLine))return c;throw e}
  idb.put('list:'+q,out);
  return out;
}
const qEsc=s=>s.replace(/\\/g,'\\\\').replace(/'/g,"\\'");

/* ---------- folder picker ---------- */
let pk={stack:[]};
function openPicker(){pk.stack=[{id:'root',name:'My Drive'}];$('#pkTitle').textContent=st.roots&&st.roots.length?'Add a folder from Drive':'Choose your GPX folder';openM('#mPick');pkLoad()}
$('#pkMy').onclick=()=>{pk.stack=[{id:'root',name:'My Drive'}];pkLoad()};
$('#pkShared').onclick=()=>{pk.stack=[{id:'shared',name:'Shared with me'}];pkLoad()};
async function pkLoad(){
  const cur=pk.stack[pk.stack.length-1];
  const cr=$('#pkCrumbs');cr.replaceChildren();
  pk.stack.forEach((f,i)=>{cr.append(el('button',{textContent:f.name,onclick:()=>{pk.stack=pk.stack.slice(0,i+1);pkLoad()}}));if(i<pk.stack.length-1)cr.append(el('span',{textContent:'›'}))});
  $('#pkUse').disabled=cur.id==='shared';
  const list=$('#pkList');list.replaceChildren(el('div',{textContent:'Loading…'}));
  try{
    const q=cur.id==='shared'?`sharedWithMe and mimeType='${FOLDER}' and trashed=false`:`'${qEsc(cur.id)}' in parents and mimeType='${FOLDER}' and trashed=false`;
    const fs=await listChildren(q);
    list.replaceChildren(...(fs.length?fs.map(f=>el('div',{onclick:()=>{pk.stack.push({id:f.id,name:f.name});pkLoad()}},el('span',{textContent:'📁'.length?'▸':''}),el('span',{textContent:f.name}))):[el('div',{textContent:'No subfolders here. Use this folder, or go back.'})]));
  }catch(e){list.replaceChildren(el('div',{textContent:'Could not load: '+e.message}))}
}
$('#pkUse').onclick=async()=>{
  const cur=pk.stack[pk.stack.length-1];
  let root={id:cur.id,name:cur.name};
  if(cur.id==='root'){try{const j=await (await api('files/root?fields=id,name')).json();root={id:j.id,name:'My Drive'}}catch(e){}}
  closeM('#mPick'); addRoot(root);
};

/* ---------- library tree ---------- */
function renderTop(){
  const t=$('#topActs');t.replaceChildren();
  if(!st.email){t.append($('#signBtn')||el('button'));return}
  t.append(el('button',{textContent:'Add folder',title:'Add another Drive folder to the library',onclick:openPicker}),el('button',{className:'pri',textContent:'Draw new route',onclick:startDraw}),el('button',{textContent:'Refresh',onclick:refreshAll}),el('button',{id:'heatBtn',className:heat?'on':'',textContent:'Heatmap',title:'Show every track in the library as a heatmap',onclick:toggleHeat}));
}
/* ---------- library folders (several Drive folders, remembered per Google account) ---------- */
function loadRoots(){
  let r=null;try{r=JSON.parse(ls.get('gpx.roots.'+st.email)||'null')}catch(e){}
  if(!Array.isArray(r)){let one=null;try{one=JSON.parse(ls.get('gpx.root.'+st.email)||'null')}catch(e){}r=one?[one]:[]}
  return r.filter(x=>x&&x.id);
}
function saveRoots(){ls.set('gpx.roots.'+st.email,JSON.stringify(st.roots.map(r=>({id:r.id,name:r.name}))));ls.del('gpx.root.'+st.email)}
async function initRoots(){
  st.open=new Set(st.roots.map(r=>r.id));st.nodes={};
  if(!st.target||!st.roots.some(r=>r.id===st.target.id))setTarget(st.roots[0]);
  $('#tree').replaceChildren(el('div',{className:'empty',textContent:'Loading your folders…'}));
  await Promise.all(st.roots.map(r=>loadNode(r.id).catch(e=>{r.err=e.message})));
  renderTree();
}
async function addRoot(r){
  if(st.roots.some(x=>x.id===r.id)){toast(r.name+' is already in your library');return}
  st.roots.push(r);saveRoots();st.open.add(r.id);
  if(!st.target)setTarget(r);
  renderTree();
  try{await loadNode(r.id)}catch(e){r.err=e.message}
  renderTree();toast('Added '+r.name);
}
function inRoot(fid,rootId){let p=fid;const seen=new Set();while(p&&!seen.has(p)){if(p===rootId)return true;seen.add(p);p=st.fpar&&st.fpar[p]}return false}
async function removeRoot(r){
  if(!await ask('Remove '+r.name+' from the library?','This only removes it from this list. Nothing is deleted from Google Drive.','',{input:false,ok:'Remove'}))return;
  for(const id of Object.keys(st.files)){const f=st.files[id];if(inRoot(f.parent,r.id)){st.loading.delete(id);if(st.layers[id])hideTrack(id)}}
  st.roots=st.roots.filter(x=>x.id!==r.id);saveRoots();
  if(st.target&&inRoot(st.target.id,r.id)){if(st.roots[0])setTarget(st.roots[0]);else{st.target=null;$('#foot').textContent='Add a folder to save new routes'}}
  renderTree();
}
async function refreshAll(){
  const opened=[...st.open];st.nodes={};
  await Promise.all(st.roots.map(r=>loadNode(r.id).then(()=>{delete r.err}).catch(e=>{r.err=e.message})));
  for(const id of opened){if(!st.nodes[id]){try{await loadNode(id)}catch(e){}}}
  renderTree();toast('Library refreshed');
}
async function loadNode(id){
  const fs=await listChildren(`'${qEsc(id)}' in parents and trashed=false`);
  st.nodes[id]={folders:fs.filter(f=>f.mimeType===FOLDER),files:fs.filter(f=>/\.gpx$/i.test(f.name))};
  st.fpar=st.fpar||{};st.fname=st.fname||{};st.nodes[id].folders.forEach(f=>{st.fpar[f.id]=id;st.fname[f.id]=f.name});
  st.nodes[id].files.forEach(f=>{f.parent=id;st.files[f.id]=f});
}
function setTarget(f){st.target=f;$('#foot').textContent='New routes save to: '+f.name;document.querySelectorAll('.it.sel').forEach(x=>x.classList.remove('sel'));const r=document.querySelector(`[data-fid="${CSS.escape(f.id)}"]`);if(r)r.classList.add('sel')}
function renderTree(){
  if(!st.roots||!st.roots.length){$('#tree').replaceChildren(el('div',{className:'empty'},'No folders yet. ',el('button',{textContent:'Add a Drive folder',onclick:openPicker})));return}
  if(filterActive())return renderResults();
  const ul=el('ul');st.roots.forEach(r=>ul.append(folderLi(r,true)));$('#tree').replaceChildren(ul);
}
function folderLi(f,isRoot){
  const li=el('li'),n=st.nodes[f.id],open=st.open.has(f.id);
  const files=n?n.files:[];
  const on=files.filter(x=>st.layers[x.id]||st.loading.has(x.id)).length;
  const cb=el('input',{type:'checkbox',title:'Show all tracks in this folder',checked:files.length>0&&on===files.length,indeterminate:on>0&&on<files.length,disabled:!n||!files.length});
  cb.onchange=async()=>{if(cb.checked){await showMany(files.map(x=>x.id))}else{files.forEach(x=>{st.loading.delete(x.id);if(st.layers[x.id])hideTrack(x.id)});renderTree()}};
  const row=el('div',{className:'it'+(st.target&&st.target.id===f.id?' sel':'')},
    el('button',{className:'car',textContent:open?'▾':'▸',ariaLabel:open?'Collapse':'Expand',onclick:async()=>{if(open)st.open.delete(f.id);else{st.open.add(f.id);if(!st.nodes[f.id]){try{await loadNode(f.id)}catch(e){toast(e.message,1)}}}renderTree()}}),
    cb,
    el('span',{className:'nm',textContent:f.name,title:'Click to make this the save folder for new routes',onclick:()=>setTarget({id:f.id,name:f.name})}),
    el('span',{className:'ct',textContent:n?String(files.length):(f.err?'!':'')}));
  if(isRoot){
    if(f.err)row.title='Could not open: '+f.err;
    const acts=el('span',{className:'acts'},el('button',{textContent:'Make save folder',onclick:()=>{closeCtx();setTarget({id:f.id,name:f.name})}}),el('button',{textContent:'Remove from library',onclick:()=>{closeCtx();removeRoot(f)}}));
    row.append(el('button',{className:'more',textContent:'⋯',title:'Folder actions',ariaLabel:'Actions for '+f.name,onclick:e=>{e.stopPropagation();const was=acts.classList.contains('on');closeCtx();if(!was)acts.classList.add('on')}}),acts);
    row.oncontextmenu=e=>{e.preventDefault();closeCtx();acts.classList.add('on')};
  }
  row.dataset.fid=f.id; li.append(row);
  if(open&&n){
    const ul=el('ul');
    n.folders.forEach(sf=>ul.append(folderLi(sf)));
    files.forEach(x=>ul.append(fileLi(x)));
    if(!n.folders.length&&!files.length)ul.append(el('li',{className:'empty',textContent:'No GPX files here'}));
    li.append(ul);
  }
  return li;
}
function trackActions(f){
  const on=!!st.layers[f.id];
  return [
    ['Zoom to track',async()=>{st.closeIfMobile();if(!st.layers[f.id]){await showTrack(f.id,true);renderTree()}else fitLayer(f.id);selectTrack(f.id)}],
    [on?'Hide from map':'Show on map',async()=>{if(on)hideTrack(f.id);else await showTrack(f.id,true);renderTree()}],
    isOwn(f)?['Edit route',()=>{st.closeIfMobile();editTrack(f)}]:['Edit as new route',()=>{st.closeIfMobile();editTrack(f,true)}],
    ['Rename',()=>renameFile(f)],
    ['Share…',()=>shareFile(f)],
    ['Copy share link',()=>copyShareLink(f)],
    ['Download GPX',()=>downloadFile(f)],
    null,
    ['Delete',()=>deleteFile(f)]
  ];
}
function actButtons(f,after){
  return trackActions(f).map(x=>x?el('button',{textContent:x[0],role:'menuitem',onclick:e=>{e.stopPropagation();after&&after();x[1]()}}):el('hr'));
}
function openCtx(x,y,id){
  if(id==='shared')return;
  const f=st.files[id];if(!f)return;
  const m=$('#ctx');closeCtx();
  m.replaceChildren(el('div',{className:'ttl',textContent:f.name}),...actButtons(f,closeCtx));
  m.classList.add('on');
  const r=m.getBoundingClientRect();
  m.style.left=Math.max(4,Math.min(x,innerWidth-r.width-4))+'px';
  m.style.top=Math.max(4,Math.min(y,innerHeight-r.height-4))+'px';
}
function closeCtx(){$('#ctx').classList.remove('on');document.querySelectorAll('.acts.on').forEach(a=>a.classList.remove('on'))}
function selectTrack(id,fromMap){
  st.selId=id;
  for(const k in st.layers){const l=st.layers[k];(l.lines||[]).forEach(pl=>pl.setStyle({weight:k===id?6:4,opacity:k===id||!id?1:.75}))}
  if(st.layers[id]){st.layers[id].grp.bringToFront();showInfo(id)}
  const f=st.files[id];
  if(f){let p=f.parent;while(p){st.open.add(p);p=st.fpar&&st.fpar[p]}}
  renderTree();
  const row=document.querySelector('.it[data-tid="'+CSS.escape(id)+'"]');
  if(row&&fromMap)row.scrollIntoView({block:'nearest',behavior:'smooth'});
}
function fileLi(f,sub){
  const L_=st.layers[f.id];
  const cb=el('input',{type:'checkbox',checked:!!L_||st.loading.has(f.id),ariaLabel:'Show '+f.name});
  cb.onchange=async()=>{if(cb.checked){await showTrack(f.id,true);selectTrack(f.id)}else{hideTrack(f.id);renderTree()}};
  const sw=el('span',{className:'sw'});sw.style.background=L_?L_.color:'transparent';
  const acts=el('span',{className:'acts'},...actButtons(f,closeCtx));
  const more=el('button',{className:'more',textContent:'⋯',title:'Actions',ariaLabel:'Actions for '+f.name,onclick:e=>{e.stopPropagation();const was=acts.classList.contains('on');closeCtx();if(!was)acts.classList.add('on')}});
  const nm=el('span',{className:'nm',textContent:f.name.replace(/\.gpx$/i,''),title:f.name,onclick:()=>{if(st.layers[f.id]){st.closeIfMobile();fitLayer(f.id);selectTrack(f.id)}else cb.click()}});
  if(sub)nm.append(el('span',{className:'sub',textContent:sub}));
  const row=el('div',{className:'it'+(st.selId===f.id?' cur':'')},el('span',{className:'car'}),cb,sw,nm,more,acts);
  row.dataset.tid=f.id;
  row.oncontextmenu=e=>{e.preventDefault();openCtx(e.clientX,e.clientY,f.id)};
  return el('li',{},row);
}
async function renameFile(f0){
  const f=st.files[f0.id]||f0, old=f.name, base=old.replace(/\.gpx$/i,'');
  const v=await askName('Rename track','Renames the file in Google Drive.',base); if(!v||v===base)return;
  const nm=/\.gpx$/i.test(v)?v:v+'.gpx';
  const apply=n=>{f.name=n;const n_=st.nodes[f.parent];if(n_){const x=n_.files.find(y=>y.id===f.id);if(x)x.name=n;n_.files.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))}if(st.layers[f.id])st.layers[f.id].name=n;if(dr.editFile&&dr.editFile.id===f.id)dr.editFile.name=n;renderTree();if(st.infoId===f.id&&$('#info').style.display!=='none'&&!dr.on)showInfo(f.id)};
  apply(nm);
  try{
    await api('files/'+encodeURIComponent(f.id)+'?supportsAllDrives=true',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:nm})});
    toast('Renamed to '+nm);
  }catch(e){apply(old);toast('Rename failed: '+e.message,1)}
}

async function getText(id){if(st.layers[id])return st.layers[id].txt;return (await loadTrack(id)).txt}
async function downloadFile(f){
  try{const t=await getText(f.id);const u=URL.createObjectURL(new Blob([t],{type:'application/gpx+xml'}));const a=el('a',{href:u,download:f.name});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000)}catch(e){toast('Download failed: '+e.message,1)}
}
/* Share a GPX file through the phone's share sheet (Garmin Connect, WhatsApp, email…); falls back to a download. */
function gpxFile(f,t){
  for(const type of ['application/gpx+xml','application/octet-stream']){const file=new File([t],f.name,{type});try{if(navigator.canShare&&navigator.canShare({files:[file]}))return file}catch(e){}}
  return null;
}
function isPhone(){return matchMedia('(pointer:coarse)').matches&&matchMedia('(max-width:900px)').matches}
async function shareFile(f0){
  if(!isPhone())return shareDialog(st.files[f0.id]||f0);
  return nativeShare(f0);
}
function shareDialog(f){
  $('#shTitle').textContent='Share '+f.name.replace(/\.gpx$/i,'');
  $('#shSub').textContent='Send this route to your watch, a friend or another app.';
  const opt=(t,d,fn)=>el('button',{onclick:fn},el('b',{textContent:t}),el('span',{textContent:d}));
  const list=[
    opt('Download GPX','Save the file to this computer.',()=>downloadFile(f)),
    opt('Send to Garmin watch','Downloads the GPX and opens Garmin Connect Courses. Choose Import, pick the file, then Send to Device.',()=>{downloadFile(f);window.open('https://connect.garmin.com/modern/courses','_blank','noopener')}),
    opt('Copy share link','A link anyone can open to view this route on the map, no sign-in needed. The route is inside the link; nothing is uploaded.',()=>{closeM('#mShare');copyShareLink(f)}),
    opt('Copy Google Drive link','Copies the file\'s Drive link. Only people the file is shared with in Drive can open it.',async()=>{
      try{const j=await (await api('files/'+encodeURIComponent(f.id)+'?fields=webViewLink&supportsAllDrives=true')).json();await navigator.clipboard.writeText(j.webViewLink);toast('Drive link copied')}catch(e){toast('Could not copy the link: '+e.message,1)}}),
    opt('Copy GPX text','Copies the file contents, to paste into another app.',async()=>{try{await navigator.clipboard.writeText(await getText(f.id));toast('GPX copied')}catch(e){toast('Could not copy: '+e.message,1)}})
  ];
  if(navigator.share&&navigator.canShare)list.push(opt('More apps…',"Opens your computer's share menu, where supported.",()=>{closeM('#mShare');nativeShare(f)}));
  $('#shList').replaceChildren(...list);
  openM('#mShare');
}
async function nativeShare(f0){
  const f=st.files[f0.id]||f0;
  let t;try{t=await getText(f.id)}catch(e){toast('Could not load '+f.name+': '+e.message,1);return}
  const file=gpxFile(f,t);
  if(!file){downloadFile(f);toast('Sharing files is not supported in this browser, so the GPX was downloaded instead.');return}
  const go=()=>navigator.share({files:[file],title:f.name.replace(/\.gpx$/i,'')});
  try{await go()}
  catch(e){
    if(e.name==='AbortError')return;
    if(e.name==='NotAllowedError'){ /* the download took too long for the browser's tap window: ask for one more tap */
      if(await ask('Share '+f.name+'?','The file is ready.','',{input:false,ok:'Share'})){try{await go()}catch(e2){if(e2.name!=='AbortError')toast('Share failed: '+e2.message,1)}}
      return;
    }
    toast('Share failed: '+e.message,1);
  }
}
async function deleteFile(f){
  if(!await ask('Delete '+f.name+'?','Moves the file to the Google Drive trash. You can restore it from Drive for 30 days.','',{input:false,ok:'Move to trash'}))return;
  try{
    await api('files/'+encodeURIComponent(f.id)+'?supportsAllDrives=true',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})});
    hideTrack(f.id);const n=st.nodes[f.parent];if(n)n.files=n.files.filter(x=>x.id!==f.id);delete st.files[f.id];renderTree();toast('Moved '+f.name+' to trash');
  }catch(e){toast('Delete failed: '+e.message,1)}
}

/* ---------- GPX ---------- */
function parseGPX(txt){
  const d=new DOMParser().parseFromString(txt,'application/xml');
  if(d.getElementsByTagName('parsererror').length)throw new Error('Not valid GPX/XML');
  const pick=(n,t)=>{const e=n.getElementsByTagNameNS('*',t)[0];return e?e.textContent:null};
  const pt=n=>{const la=parseFloat(n.getAttribute('lat')),lo=parseFloat(n.getAttribute('lon'));const e=pick(n,'ele');const tm=pick(n,'time');return isFinite(la)&&isFinite(lo)?{lat:la,lon:lo,ele:e!=null?parseFloat(e):null,time:tm}:null};
  const segs=[];
  for(const s of d.getElementsByTagNameNS('*','trkseg'))segs.push([...s.getElementsByTagNameNS('*','trkpt')].map(pt).filter(Boolean));
  for(const r of d.getElementsByTagNameNS('*','rte'))segs.push([...r.getElementsByTagNameNS('*','rtept')].map(pt).filter(Boolean));
  const wpts=[...d.documentElement.children].filter(c=>c.localName==='wpt').map(w=>({...pt(w),name:pick(w,'name')})).filter(w=>isFinite(w.lat));
  return {segs:segs.filter(s=>s.length),wpts};
}
function hav(a,b){const R=6371008.8,r=Math.PI/180,dl=(b.lat-a.lat)*r,dn=(b.lon-a.lon)*r;const x=Math.sin(dl/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(x))}
function stats(segs){
  let dist=0,gain=0,loss=0,minE=Infinity,maxE=-Infinity,t0=null,t1=null,n=0;
  for(const s of segs){let lastE=null;for(let i=0;i<s.length;i++){const p=s[i];n++;if(i)dist+=hav(s[i-1],p);if(p.ele!=null&&isFinite(p.ele)){minE=Math.min(minE,p.ele);maxE=Math.max(maxE,p.ele);if(lastE!=null){const de=p.ele-lastE;if(Math.abs(de)>=3){de>0?gain+=de:loss-=de;lastE=p.ele}}else lastE=p.ele}if(p.time){if(!t0)t0=p.time;t1=p.time}}}
  return {dist,gain,loss,minE:isFinite(minE)?minE:null,maxE:isFinite(maxE)?maxE:null,t0,t1,n};
}
const km=m=>(m/1000).toFixed(m<10000?2:1)+' km';
function fmtDur(a,b){const s=(new Date(b)-new Date(a))/1000;if(!(s>0))return null;const h=Math.floor(s/3600),m=Math.round(s%3600/60);return h+'h '+String(m).padStart(2,'0')+'m'}

/* ---------- track cache: memory, then this browser's IndexedDB (keyed by Drive's modifiedTime), then Drive ---------- */
st.loading=new Set();st.cache=new Map();
const idb=(()=>{let p=null;const open=()=>p||(p=new Promise((res,rej)=>{try{const r=indexedDB.open('gpxlib',1);r.onupgradeneeded=()=>r.result.createObjectStore('gpx');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}}));
  const tx=(mode,fn)=>open().then(db=>new Promise((res,rej)=>{const t=db.transaction('gpx',mode),os=t.objectStore('gpx');const r=fn(os);t.oncomplete=()=>res(r&&r.result);t.onerror=()=>rej(t.error)}));
  return{get:k=>tx('readonly',os=>os.get(k)).catch(()=>null),put:(k,v)=>tx('readwrite',os=>os.put(v,k)).catch(()=>{}),del:k=>tx('readwrite',os=>os.delete(k)).catch(()=>{}),clear:()=>tx('readwrite',os=>os.clear()).catch(()=>{})}})();
function forget(id){st.cache.delete(id);idb.del(id)}
async function fetchText(id,mt){
  const c=await idb.get(id);
  if(c&&((c.mt===mt&&mt)||!navigator.onLine))return c.txt;
  const txt=await (await api('files/'+encodeURIComponent(id)+'?alt=media&supportsAllDrives=true')).text();if(mt)idb.put(id,{mt,txt});return txt;
}
async function loadTrack(id){
  const f=st.files[id],mt=(f&&f.modifiedTime)||'';
  const m=st.cache.get(id);if(m&&m.mt===mt)return m;
  const txt=await fetchText(id,mt);
  const v={mt,txt,g:parseGPX(txt)};st.cache.set(id,v);return v;
}
function addTrack(id,v){
  const f=st.files[id];if(!f||st.layers[id])return;
  const g=v.g;
  if(!g.segs.length&&!g.wpts.length){toast(f.name+' has no points',1);return}
  const color=COLORS[st.colorIx++%COLORS.length];
  const grp=L.featureGroup();
  const lines=[];
  g.segs.forEach(s=>{const ll=s.map(p=>[p.lat,p.lon]);L.polyline(ll,{color:'#fff',weight:7,opacity:.75,smoothFactor:1.5,interactive:false}).addTo(grp);lines.push(L.polyline(ll,{color,weight:4,smoothFactor:1.5}).addTo(grp))});
  g.wpts.forEach(w=>{const m=L.circleMarker([w.lat,w.lon],{radius:5,color,fillColor:'#fff',fillOpacity:1,weight:2}).addTo(grp);if(w.name)m.bindTooltip(xmlEsc(w.name))});
  grp.on('click',e=>{if(dr.on)return;L.DomEvent.stopPropagation(e);selectTrack(id,true)});
  grp.on('contextmenu',e=>{if(dr.on)return;L.DomEvent.stopPropagation(e);L.DomEvent.preventDefault(e.originalEvent);selectTrack(id,true);const o=e.originalEvent,t=o.touches&&o.touches[0]||o;openCtx(t.clientX,t.clientY,id)});
  grp.addTo(map);
  st.layers[id]={grp,lines,color,name:f.name,stats:stats(g.segs),wpts:g.wpts.length,txt:v.txt,segs:g.segs};
}
async function showTrack(id,fit){
  const f=st.files[id]; if(!f)return;
  try{const v=await loadTrack(id);addTrack(id,v);if(fit&&st.layers[id]){fitLayer(id);showInfo(id)}}
  catch(e){toast('Could not load '+f.name+': '+e.message,1)}
}
let treeRaf=0;const treeSoon=()=>{if(!treeRaf)treeRaf=requestAnimationFrame(()=>{treeRaf=0;renderTree()})};
/* load many tracks at once: 6 downloads in parallel, ticks update immediately, progress in the footer */
async function showMany(ids){
  ids=ids.filter(id=>!st.layers[id]&&!st.loading.has(id));if(!ids.length){fitAll();return}
  ids.forEach(id=>st.loading.add(id));renderTree();
  let done=0,failed=0;const total=ids.length,foot=$('#foot'),prev=foot.textContent;
  const prog=()=>{foot.textContent='Loading tracks '+done+' / '+total+'…'};prog();
  let i=0;
  const worker=async()=>{while(i<ids.length){const id=ids[i++];if(!st.loading.has(id))continue;
    try{const v=await loadTrack(id);if(st.loading.has(id))addTrack(id,v)}catch(e){failed++}
    st.loading.delete(id);done++;prog();treeSoon()}};
  await Promise.all(Array.from({length:Math.min(6,ids.length)},worker));
  foot.textContent=st.target?'New routes save to: '+st.target.name:prev;
  if(failed)toast(failed+' track'+(failed>1?'s':'')+' could not be loaded.',1);
  fitAll();renderTree();
}
function hideTrack(id){if(st.selId===id)st.selId=null;const l=st.layers[id];if(l){map.removeLayer(l.grp);delete st.layers[id]}if(st.infoId===id)$('#info').style.display='none'}
function fitLayer(id){const b=st.layers[id]&&st.layers[id].grp.getBounds();if(b&&b.isValid())map.fitBounds(b,{padding:[40,40],maxZoom:16})}
function fitAll(){const ids=Object.keys(st.layers);if(!ids.length)return;const b=L.latLngBounds([]);ids.forEach(i=>b.extend(st.layers[i].grp.getBounds()));if(b.isValid())map.fitBounds(b,{padding:[40,40],maxZoom:16})}
function clearAll(){Object.keys(st.layers).forEach(hideTrack);st.colorIx=0;$('#info').style.display='none'}
function showInfo(id){
  const l=st.layers[id];if(!l)return;st.infoId=id;const s=l.stats;
  const box=$('#info');box.replaceChildren();
  const h=el('h3',{textContent:l.name.replace(/\.gpx$/i,'')});h.style.borderLeft='4px solid '+l.color;h.style.paddingLeft='8px';
  const items=[['Distance',km(s.dist)],['Climb',s.maxE!=null?Math.round(s.gain)+' m':'—'],['Descent',s.maxE!=null?Math.round(s.loss)+' m':'—'],['High point',s.maxE!=null?Math.round(s.maxE)+' m':'—']];
  if(s.t0&&s.t1&&fmtDur(s.t0,s.t1))items.push(['Duration',fmtDur(s.t0,s.t1)]);
  if(s.t0)items.push(['Date',new Date(s.t0).toLocaleDateString()]);
  const stw=el('div',{className:'st'});items.forEach(([k,v])=>stw.append(el('span',{},el('b',{textContent:v}),k)));
  const close=el('button',{textContent:'Close',onclick:()=>{box.style.display='none'}});close.style.cssText='float:right;min-height:30px;padding:2px 10px;font-size:13px;margin-left:6px';
  const shr=el('button',{textContent:id==='shared'?'Copy link':'Share',onclick:()=>{if(id==='shared'){navigator.clipboard.writeText(location.href).then(()=>toast('Link copied'),()=>toast('Copy the address from the address bar',1))}else if(st.files[id])shareFile(st.files[id])}});shr.style.cssText=close.style.cssText;
  box.append(close,shr,h,stw);
  const pts=l.segs.flat();
  if(pts.some(p=>p.ele!=null&&isFinite(p.ele))){
    const pd=profileData(pts);let up=-Infinity,dn=Infinity;pd.g.forEach(v=>{if(v!=null){if(v>up)up=v;if(v<dn)dn=v}});
    const climbDist=pts.reduce((a,p,i)=>i&&pd.e[i]!=null&&pd.e[i-1]!=null&&pd.e[i]>pd.e[i-1]?a+(pd.d[i]-pd.d[i-1]):a,0);
    if(isFinite(up)&&up>0.5)stw.append(el('span',{},el('b',{textContent:Math.round(up)+'%'}),'Steepest climb'));
    if(isFinite(dn)&&dn<-0.5)stw.append(el('span',{},el('b',{textContent:Math.round(-dn)+'%'}),'Steepest descent'));
    if(climbDist>200)stw.append(el('span',{},el('b',{textContent:(s.gain/climbDist*100).toFixed(1)+'%'}),'Avg climb grade'));
    box.append(profile(pts,l.color,pd));
    box.append(el('div',{className:'glg'},...GRADE_BANDS.map(b=>{const sp=el('span',{textContent:b[2]});sp.style.setProperty('--c',b[1]);return sp})));
  }
  box.style.display='block';
}
/* grade (%) at each point, measured over a ~100 m window so GPS noise doesn't create fake spikes */
function grades(d,e){
  const n=d.length,g=new Array(n).fill(null);let a=0,b=0;
  for(let i=0;i<n;i++){if(e[i]==null)continue;
    while(a<i&&d[i]-d[a]>50)a++;while(b<n-1&&d[b+1]-d[i]<=50)b++;
    let ia=a,ib=b;while(ia<i&&e[ia]==null)ia++;while(ib>i&&e[ib]==null)ib--;
    const run=d[ib]-d[ia];if(run>=20)g[i]=(e[ib]-e[ia])/run*100}
  return g;
}
function profileData(pts){const d=[0];for(let i=1;i<pts.length;i++)d.push(d[i-1]+hav(pts[i-1],pts[i]));const e=pts.map(p=>p.ele!=null&&isFinite(p.ele)?p.ele:null);return{d,e,g:grades(d,e)}}
const GRADE_BANDS=[[3,'#2f9e44','under 3%'],[6,'#94c11f','3–6%'],[10,'#f2b705','6–10%'],[15,'#f76707','10–15%'],[Infinity,'#d6336c','over 15%']];
const gradeColor=v=>{const a=Math.abs(v);for(const b of GRADE_BANDS)if(a<b[0])return b[1];return GRADE_BANDS[4][1]};
/* elevation profile: pts [{lat,lon,ele}] */
let hoverM=null;
function profile(pts,color,pd){
  pd=pd||profileData(pts);const d=pd.d,e=pd.e,g=pd.g;
  const ev=e.filter(x=>x!=null);let lo=Math.min(...ev),hi=Math.max(...ev);if(hi-lo<20){lo-=10;hi+=10}
  const wrap=el('div',{className:'prof'}),tip=el('div',{className:'tip'});
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');wrap.append(svg,tip);
  const draw=()=>{const W=wrap.clientWidth,H=wrap.clientHeight,L_=36,B=16,T=6,tot=d[d.length-1]||1;
    const x=v=>L_+(W-L_-4)*v/tot,y=v=>T+(H-T-B)*(1-(v-lo)/(hi-lo));
    let path='',first=true;for(let i=0;i<pts.length;i++){if(e[i]==null)continue;path+=(first?'M':'L')+x(d[i]).toFixed(1)+' '+y(e[i]).toFixed(1);first=false}
    const area=path+`L${x(tot).toFixed(1)} ${H-B}L${L_} ${H-B}Z`;
    /* line coloured by steepness */
    const band={};let prevC=null;
    for(let i=0;i<pts.length;i++){if(e[i]==null)continue;const c=g[i]==null?(prevC||GRADE_BANDS[0][1]):gradeColor(g[i]);const P=x(d[i]).toFixed(1)+' '+y(e[i]).toFixed(1);
      if(c!==prevC){if(prevC&&band.last)band[c]=(band[c]||'')+'M'+band.last;else band[c]=(band[c]||'')+'M'+P;prevC=c}
      band[c]+='L'+P;band.last=P}
    delete band.last;
    svg.innerHTML=`<path d="${area}" fill="${color}" opacity=".14"/>`+Object.entries(band).map(([c,pth])=>`<path d="${pth}" fill="none" stroke="${c}" stroke-width="2.4" stroke-linejoin="round"/>`).join('')+
      `<text x="${L_-4}" y="${T+8}" font-size="11" text-anchor="end" fill="currentColor" opacity=".7">${Math.round(hi)}</text><text x="${L_-4}" y="${H-B}" font-size="11" text-anchor="end" fill="currentColor" opacity=".7">${Math.round(lo)}</text>`+
      `<text x="${W-4}" y="${H-2}" font-size="11" text-anchor="end" fill="currentColor" opacity=".7">${km(tot)}</text><line id="pl" y1="${T}" y2="${H-B}" stroke="currentColor" opacity=".5" visibility="hidden"/>`;
    svg.onpointermove=ev=>{const r=svg.getBoundingClientRect(),px=ev.clientX-r.left;const dv=(px-L_)/(W-L_-4)*tot;let i=0;while(i<d.length-1&&d[i]<dv)i++;
      const ln=svg.querySelector('#pl');ln.setAttribute('x1',x(d[i]));ln.setAttribute('x2',x(d[i]));ln.setAttribute('visibility','visible');
      tip.style.display='block';tip.style.left=Math.min(W-150,Math.max(0,x(d[i])+6))+'px';tip.textContent=km(d[i])+(e[i]!=null?' · '+Math.round(e[i])+' m':'')+(g[i]!=null?' · '+(g[i]>0?'+':'')+g[i].toFixed(1)+'%':'');
      const ll=[pts[i].lat,pts[i].lon];if(!hoverM)hoverM=L.circleMarker(ll,{radius:6,color:'#fff',weight:2,fillColor:color,fillOpacity:1}).addTo(map);else hoverM.setLatLng(ll).setStyle({fillColor:color}).addTo(map)};
    svg.onpointerleave=()=>{tip.style.display='none';const ln=svg.querySelector('#pl');if(ln)ln.setAttribute('visibility','hidden');if(hoverM)map.removeLayer(hoverM)};
  };
  if(window.profRO)profRO.disconnect();window.profRO=new ResizeObserver(draw);profRO.observe(wrap);
  return wrap;
}

/* ---------- route drawing and editing ---------- */
const mobileQ=()=>matchMedia('(max-width:760px)').matches;
const dr={on:false,wps:[],legs:[],hist:[],marks:[],line:null,editFile:null};
let routeWarned=false;
function snap(){dr.hist.push({wps:dr.wps.slice(),legs:dr.legs.slice()});if(dr.hist.length>200)dr.hist.shift()}
const P=ll=>({lat:ll.lat,lon:ll.lng,ele:null});
function mkLeg(a,b){
  const leg={pts:[P(a),P(b)],pending:false};
  const mode=$('#dMode').value; if(mode==='straight')return leg;
  leg.pending=true;
  fetch('https://brouter.de/brouter?lonlats='+a.lng.toFixed(6)+','+a.lat.toFixed(6)+'|'+b.lng.toFixed(6)+','+b.lat.toFixed(6)+'&profile='+mode+'&alternativeidx=0&format=geojson')
    .then(r=>{if(!r.ok)return r.text().then(t=>{throw new Error(t.slice(0,140)||r.status)});return r.json()})
    .then(j=>{const c=j.features[0].geometry.coordinates;leg.pts=c.map(q=>({lat:+q[1],lon:+q[0],ele:q.length>2?+q[2]:null}))})
    .catch(e=>{if(!routeWarned){toast('Routing failed, using a straight line: '+e.message,1);routeWarned=true;setTimeout(()=>routeWarned=false,8000)}})
    .finally(()=>{leg.pending=false;if(dr.on)redraw()});
  return leg;
}
function routePts(){
  if(!dr.legs.length)return dr.wps.map(P);
  const out=[];dr.legs.forEach((l,i)=>out.push(...(i?l.pts.slice(1):l.pts)));return out;
}
function startDraw(){
  if(!st.target){toast('Choose a folder first.',1);return}
  dr.editFile=null;dr.copyOf=null;beginDraw([],[]);
  toast((mobileQ()?'Tap':'Click')+' the map to add points. Drag a point to move it; tap a point to remove it.');
}
/* Only files this app created (tagged with a private app property) can ever be overwritten.
   Anything else (recorded activities, imports) opens as a copy and saves as a new file. */
const isOwn=f=>!!(f&&f.appProperties&&f.appProperties.gpxlib==='1');
async function editTrack(f,asCopy){
  if(!isOwn(f))asCopy=true;
  if(!st.layers[f.id]){await showTrack(f.id,true);renderTree()}
  const l=st.layers[f.id];if(!l)return;
  const pts=l.segs.flat();if(pts.length<2){toast('This file has no track to edit.',1);return}
  if(l.segs.length>1)toast('This file has '+l.segs.length+' segments; they will be joined into one when saved.');
  const k=Math.max(1,Math.ceil((pts.length-1)/150)),wps=[],legs=[];
  for(let i=0;i<pts.length-1;i+=k){const j=Math.min(i+k,pts.length-1);wps.push(L.latLng(pts[i].lat,pts[i].lon));legs.push({pts:pts.slice(i,j+1),pending:false})}
  wps.push(L.latLng(pts[pts.length-1].lat,pts[pts.length-1].lon));
  $('#dMode').value='straight';
  if(asCopy){dr.editFile=null;dr.copyOf=f;beginDraw(wps,legs);toast('Editing a copy of '+f.name+'. The original stays untouched; saving creates a new file.');return}
  map.removeLayer(l.grp);dr.editFile=f;dr.copyOf=null;
  beginDraw(wps,legs);
  toast('Editing '+f.name+'. Drag points to reshape; new points attach to the end.');
}
function beginDraw(wps,legs){
  dr.on=true;dr.wps=wps;dr.legs=legs;dr.hist=[];redraw();
  $('#drawbar').style.display='flex';map.getContainer().style.cursor='crosshair';$('#side').classList.remove('open');document.body.classList.add('drawing');
  $('#dSave').textContent=dr.editFile?'Save changes':dr.copyOf?'Save as new file':'Save to Drive';
}
function endDraw(){
  const f=dr.editFile;dr.on=false;dr.wps=[];dr.legs=[];dr.editFile=null;dr.copyOf=null;redraw();
  $('#drawbar').style.display='none';map.getContainer().style.cursor='';document.body.classList.remove('drawing');$('#info').style.display='none';
  if(f&&st.layers[f.id])st.layers[f.id].grp.addTo(map);
}
function redraw(){
  if(dr.line){map.removeLayer(dr.line);dr.line=null}
  dr.marks.forEach(m=>map.removeLayer(m));dr.marks=[];
  if(!dr.on)return;
  const pts=routePts();
  dr.line=L.polyline(pts.map(p=>[p.lat,p.lon]),{color:'#d4581c',weight:5,opacity:.9}).addTo(map);
  dr.wps.forEach((p,i)=>{
    const m=L.marker(p,{draggable:true,icon:L.divIcon({className:'vtx',iconSize:[12,12]})}).addTo(map);
    m.on('dragend',e=>moveWp(i,e.target.getLatLng()));
    m.on('click',()=>removeWp(i));
    dr.marks.push(m);
  });
  drawInfo(pts);
}
function drawInfo(pts){
  let d=0;for(let i=1;i<pts.length;i++)d+=hav(pts[i-1],pts[i]);
  $('#dDist').textContent=km(d)+(dr.legs.some(l=>l.pending)?' …':'');
  const box=$('#info');box.replaceChildren();
  if(pts.length<2){box.style.display='none';return}
  const s=stats([pts]);
  box.append(el('h3',{textContent:dr.editFile?'Editing '+dr.editFile.name.replace(/\.gpx$/i,''):dr.copyOf?'Copy of '+dr.copyOf.name.replace(/\.gpx$/i,''):'New route'}));
  const stw=el('div',{className:'st'});[['Distance',km(d)],['Climb',s.maxE!=null?Math.round(s.gain)+' m':'—'],['Descent',s.maxE!=null?Math.round(s.loss)+' m':'—'],['Points',String(dr.wps.length)]].forEach(([k,v])=>stw.append(el('span',{},el('b',{textContent:v}),k)));
  box.append(stw);
  if(pts.some(p=>p.ele!=null&&isFinite(p.ele)))box.append(profile(pts,'#d4581c'));
  else box.append(el('p',{textContent:'Elevation appears when points are snapped to trails or roads.',style:'margin:6px 0 0;font-size:13px;color:var(--mute)'}));
  box.style.display='block';
}
function addWp(ll){snap();const prev=dr.wps[dr.wps.length-1];dr.wps.push(ll);if(prev)dr.legs.push(mkLeg(prev,ll));redraw()}
function moveWp(i,ll){snap();dr.wps=dr.wps.slice();dr.legs=dr.legs.slice();dr.wps[i]=ll;if(i>0)dr.legs[i-1]=mkLeg(dr.wps[i-1],ll);if(i<dr.legs.length)dr.legs[i]=mkLeg(ll,dr.wps[i+1]);redraw()}
function removeWp(i){
  snap();dr.wps=dr.wps.slice();dr.legs=dr.legs.slice();
  if(dr.wps.length<=1){dr.wps=[];dr.legs=[]}
  else if(i===0){dr.wps.shift();dr.legs.shift()}
  else if(i===dr.wps.length-1){dr.wps.pop();dr.legs.pop()}
  else{const nl=mkLeg(dr.wps[i-1],dr.wps[i+1]);dr.legs.splice(i-1,2,nl);dr.wps.splice(i,1)}
  redraw();
}
map.on('click',e=>{if(dr.on)addWp(e.latlng)});
$('#dUndo').onclick=()=>{const h=dr.hist.pop();if(!h){toast('Nothing to undo');return}dr.wps=h.wps;dr.legs=h.legs;redraw()};
$('#dRev').onclick=()=>{if(dr.wps.length<2)return;snap();dr.wps=dr.wps.slice().reverse();dr.legs=dr.legs.slice().reverse().map(l=>({pts:l.pts.slice().reverse(),pending:false}));redraw()};
$('#dLoop').onclick=()=>{if(dr.wps.length<2)return;addWp(dr.wps[0])};
$('#dBack').onclick=()=>{if(dr.wps.length<2)return;snap();const rl=dr.legs.slice().reverse().map(l=>({pts:l.pts.slice().reverse(),pending:false}));dr.wps=dr.wps.concat(dr.wps.slice(0,-1).reverse());dr.legs=dr.legs.concat(rl);redraw()};
$('#dClear').onclick=()=>{if(!dr.wps.length)return;snap();dr.wps=[];dr.legs=[];redraw()};
$('#dCancel').onclick=endDraw;
const xmlEsc=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function toGPX(name,pts){
  const now=new Date().toISOString();
  const tp=p=>`    <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">${p.ele!=null&&isFinite(p.ele)?`<ele>${(+p.ele).toFixed(1)}</ele>`:''}${p.time?`<time>${xmlEsc(p.time)}</time>`:''}</trkpt>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="GPX Library" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${xmlEsc(name)}</name><time>${now}</time></metadata>\n  <trk><name>${xmlEsc(name)}</name><trkseg>\n${pts.map(tp).join('\n')}\n  </trkseg></trk>\n</gpx>\n`;
}
$('#dSave').onclick=async()=>{
  const pts=routePts();
  if(pts.length<2){toast('Add at least two points.',1);return}
  if(dr.legs.some(l=>l.pending)){toast('Still routing, try again in a second.',1);return}
  $('#dSave').disabled=true;
  try{
    if(dr.editFile){
      const f=dr.editFile;
      /* double-check with Drive right before writing: never overwrite a file the app didn't create */
      const meta=await (await api('files/'+encodeURIComponent(f.id)+'?fields=appProperties&supportsAllDrives=true')).json();
      if(!meta.appProperties||meta.appProperties.gpxlib!=='1'){toast('This file was not created by GPX Library, so it can only be saved as a new copy.',1);dr.editFile=null;dr.copyOf=f;return}
      if(!await ask('Save changes to '+f.name+'?','Overwrites the file in Google Drive. Drive keeps the previous version in its version history.','',{input:false,ok:'Overwrite'}))return;
      await api(UPLOAD+'/'+encodeURIComponent(f.id)+'?uploadType=media&supportsAllDrives=true',{method:'PATCH',headers:{'Content-Type':'application/gpx+xml'},body:toGPX(f.name.replace(/\.gpx$/i,''),pts)});
      forget(f.id);toast('Saved '+f.name);
      dr.editFile=null;endDraw();hideTrack(f.id);await showTrack(f.id,true);renderTree();
    }else{
      const dest=dr.copyOf&&st.files[dr.copyOf.id]&&dr.copyOf.parent?{id:dr.copyOf.parent,name:(st.roots.find(r=>r.id===dr.copyOf.parent)||{}).name||(st.fname&&st.fname[dr.copyOf.parent])||st.target.name}:st.target;
      const v=await askName('Save route','Saves a new GPX file into "'+dest.name+'" in Google Drive.'+(dr.copyOf?' The original file is not changed.':' Click a folder name in the list to change where it goes.'),dr.copyOf?dr.copyOf.name.replace(/\.gpx$/i,'')+' (edited)':'New route '+new Date().toLocaleDateString());
      if(!v)return;
      const nm=/\.gpx$/i.test(v)?v:v+'.gpx';
      const bd='gpxlib'+Math.random().toString(36).slice(2);
      const mp=`--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({name:nm,parents:[dest.id],mimeType:'application/gpx+xml',appProperties:{gpxlib:'1'}})}\r\n--${bd}\r\nContent-Type: application/gpx+xml\r\n\r\n${toGPX(v.replace(/\.gpx$/i,''),pts)}\r\n--${bd}--`;
      const j=await (await api(UPLOAD+'?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,modifiedTime,appProperties',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+bd},body:mp})).json();
      toast('Saved '+j.name+' to Drive');
      endDraw();
      const tid=dest.id;await loadNode(tid);st.open.add(tid);renderTree();
      await showTrack(j.id,true);renderTree();
    }
  }catch(e){toast('Save failed: '+e.message,1)}
  finally{$('#dSave').disabled=false}
};

/* ---------- sign-in screen ---------- */
{
const svg=$('#topo'),NS='http://www.w3.org/2000/svg';
let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
function smooth(pts){const n=pts.length;let d=`M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;for(let i=0;i<n;i++){const p0=pts[(i-1+n)%n],p1=pts[i],p2=pts[(i+1)%n],p3=pts[(i+2)%n];d+=`C${(p1[0]+(p2[0]-p0[0])/6).toFixed(1)} ${(p1[1]+(p2[1]-p0[1])/6).toFixed(1)} ${(p2[0]-(p3[0]-p1[0])/6).toFixed(1)} ${(p2[1]-(p3[1]-p1[1])/6).toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`}return d+'Z'}
function drawTopo(){
  const W=innerWidth*1.12,H=innerHeight*1.12;seed=7;
  svg.setAttribute('viewBox',`0 0 ${W} ${H}`);
  const peaks=[[.72,.3,.55],[.22,.72,.42],[.88,.85,.3],[.12,.18,.28]].map(([x,y,r])=>({x:x*W,y:y*H,R:r*Math.max(W,H),a:rnd()*6,b:rnd()*6}));
  let out='';
  for(const pk of peaks){const step=Math.max(W,H)/70;for(let k=1;k*step<pk.R;k++){const r=k*step,pts=[];for(let i=0;i<56;i++){const t=i/56*Math.PI*2;const rr=r*(1+.16*Math.sin(3*t+pk.a+k*.07)+.08*Math.sin(5*t+pk.b-k*.05)+.04*Math.sin(9*t+k*.3));pts.push([pk.x+rr*Math.cos(t)*1.15,pk.y+rr*Math.sin(t)*.9])}out+=`<path class="ring${k%5===0?' idx':''}" d="${smooth(pts)}"/>`}}
  const p=peaks[0],q=peaks[1];
  const route=`M${q.x-W*.12} ${q.y+H*.2} C${q.x+W*.02} ${q.y-H*.05} ${q.x+W*.18} ${q.y+H*.08} ${(q.x+p.x)/2} ${(q.y+p.y)/2+H*.05} S${p.x-W*.12} ${p.y+H*.12} ${p.x} ${p.y}`;
  out+=`<path class="halo" pathLength="1" d="${route}"/><path class="route" pathLength="1" d="${route}"/>`;
  out+=`<circle class="pin" cx="${q.x-W*.12}" cy="${q.y+H*.2}" r="6"/><circle class="ping" cx="${p.x}" cy="${p.y}" r="10"/><circle cx="${p.x}" cy="${p.y}" r="8" fill="#ff6a2b" stroke="#fff" stroke-width="3"/>`;
  svg.innerHTML=out;
}
let rt,topoOn=false;const onRs=()=>{clearTimeout(rt);rt=setTimeout(drawTopo,200)};
window.startTopo=()=>{if(topoOn)return;topoOn=true;drawTopo();addEventListener('resize',onRs)};
/* after sign-in, drop the animated SVG so it costs nothing while you use the map */
window.stopTopo=()=>{if(!topoOn)return;topoOn=false;removeEventListener('resize',onRs);setTimeout(()=>{if(!topoOn)svg.replaceChildren()},700)};
$('#loginBtn').onclick=async()=>{const b=$('#loginBtn');b.disabled=true;try{await signIn((st.email||ls.get('gpx.email'))?'':'select_account')}finally{b.disabled=false}};
const offUI=()=>{const off=!navigator.onLine;$('#offBadge').hidden=!off;$('#loginOff').hidden=!(off&&ls.get('gpx.email'));document.body.classList.toggle('offline',off)};
addEventListener('online',()=>{offUI();toast('Back online')});addEventListener('offline',()=>{offUI();toast('You are offline. Tracks and map areas you have already opened still work.')});offUI();
$('#loginOff').onclick=()=>{st.email=ls.get('gpx.email');$('#login').dataset.reauth='';enterApp(false)};
if('serviceWorker' in navigator&&(location.protocol==='https:'||location.hostname==='localhost'))addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
$('#loginOther').onclick=()=>{$('#login').dataset.reauth='';clearAll();st.email=null;signIn('select_account')};
$('#loginSet').onclick=()=>$('#setBtn').click();
}
/* ---------- search, filters and heatmap ---------- */
st.sum=new Map();                     /* id -> {mt,dist,gain,date,bb:[s,w,n,e],line:[[lat,lon]…]} */
const fv={q:'',dMin:null,dMax:null,cMin:null,cMax:null,from:null,to:null,area:false};
const num=v=>v===''||v==null?null:+v;
function filterActive(){return !!(fv.q||fv.dMin!=null||fv.dMax!=null||fv.cMin!=null||fv.cMax!=null||fv.from||fv.to||fv.area)}
const needSums=()=>fv.dMin!=null||fv.dMax!=null||fv.cMin!=null||fv.cMax!=null||fv.from||fv.to||fv.area;
function summarize(g){
  const s_=stats(g.segs);let S=90,W=180,N=-90,E=-180;const all=g.segs.flat();
  all.forEach(p=>{if(p.lat<S)S=p.lat;if(p.lat>N)N=p.lat;if(p.lon<W)W=p.lon;if(p.lon>E)E=p.lon});
  const lines=g.segs.map(sg=>{const k=Math.max(1,Math.ceil(sg.length/300));const o=[];for(let i=0;i<sg.length;i+=k)o.push([+sg[i].lat.toFixed(5),+sg[i].lon.toFixed(5)]);const l=sg[sg.length-1];o.push([+l.lat.toFixed(5),+l.lon.toFixed(5)]);return o});
  return{dist:s_.dist,gain:s_.maxE!=null?s_.gain:null,date:s_.t0||null,bb:all.length?[S,W,N,E]:null,lines};
}
async function getSum(id){
  const f=st.files[id],mt=(f&&f.modifiedTime)||'';
  const m=st.sum.get(id);if(m&&m.mt===mt)return m;
  const c=await idb.get('sum:'+id);if(c&&c.mt===mt&&mt){st.sum.set(id,c);return c}
  const v={mt,...summarize(st.cache.has(id)?st.cache.get(id).g:parseGPX(await fetchText(id,mt)))};
  st.sum.set(id,v);if(mt)idb.put('sum:'+id,v);return v;
}
/* load every subfolder of the library folders (names only) */
let indexing=null;
async function loadAllFolders(){
  const q=st.roots.map(r=>r.id);const seen=new Set();
  while(q.length){const batch=q.splice(0,6);await Promise.all(batch.map(async id=>{if(seen.has(id))return;seen.add(id);if(!st.nodes[id]){try{await loadNode(id)}catch(e){return}}st.nodes[id].folders.forEach(f=>q.push(f.id))}))}
}
function libraryFiles(){const out=[],seen=new Set();const walk=id=>{const n=st.nodes[id];if(!n||seen.has(id))return;seen.add(id);n.files.forEach(f=>out.push(f));n.folders.forEach(f=>walk(f.id))};st.roots.forEach(r=>walk(r.id));return out}
async function indexLibrary(withSums){
  if(indexing)return indexing;
  indexing=(async()=>{
    const foot=$('#foot'),prevT=st.target?'New routes save to: '+st.target.name:'';
    foot.textContent='Scanning folders…';await loadAllFolders();
    if(withSums){
      const files=libraryFiles().filter(f=>{const m=st.sum.get(f.id);return !(m&&m.mt===(f.modifiedTime||''))});
      let i=0,done=0;const total=files.length;
      const work=async()=>{while(i<files.length){const f=files[i++];try{await getSum(f.id)}catch(e){}done++;if(done%3===0||done===total){foot.textContent='Analysing tracks '+done+' / '+total+'…';treeSoon();if(heat)heat.redraw()}}};
      await Promise.all(Array.from({length:Math.min(6,total)},work));
    }
    foot.textContent=prevT;
  })().finally(()=>{indexing=null;treeSoon();if(heat)heat.redraw()});
  return indexing;
}
function folderPath(fid){const parts=[];let p=fid,g=0;while(p&&g++<20){const r=st.roots.find(x=>x.id===p);parts.unshift(r?r.name:(st.fname&&st.fname[p])||'');if(r)break;p=st.fpar&&st.fpar[p]}return parts.filter(Boolean).join(' › ')}
function matches(f){
  if(fv.q&&!f.name.toLowerCase().includes(fv.q))return false;
  if(!needSums())return true;
  const m=st.sum.get(f.id);if(!m)return false;
  const km_=m.dist/1000;
  if(fv.dMin!=null&&km_<fv.dMin)return false;if(fv.dMax!=null&&km_>fv.dMax)return false;
  if(fv.cMin!=null&&!(m.gain>=fv.cMin))return false;if(fv.cMax!=null&&m.gain!=null&&m.gain>fv.cMax)return false;
  if(fv.from||fv.to){if(!m.date)return false;const d=m.date.slice(0,10);if(fv.from&&d<fv.from)return false;if(fv.to&&d>fv.to)return false}
  if(fv.area){if(!m.bb)return false;const b=map.getBounds();if(m.bb[2]<b.getSouth()||m.bb[0]>b.getNorth()||m.bb[3]<b.getWest()||m.bb[1]>b.getEast())return false}
  return true;
}
function renderResults(){
  const files=libraryFiles(),res=files.filter(matches).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
  const busy=!!indexing;
  const head=el('div',{className:'rhead'},el('span',{textContent:(busy?'Searching… ':'')+res.length+' of '+files.length+' tracks match'}));
  if(res.length)head.append(el('button',{textContent:'Show all on map',onclick:()=>showMany(res.map(f=>f.id))}),el('button',{textContent:'Hide all',onclick:()=>{res.forEach(f=>{st.loading.delete(f.id);if(st.layers[f.id])hideTrack(f.id)});renderTree()}}));
  const ul=el('ul');res.slice(0,500).forEach(f=>{const m=st.sum.get(f.id);const bits=[folderPath(f.parent)];if(m){bits.push(km(m.dist));if(m.gain!=null)bits.push(Math.round(m.gain)+' m climb');if(m.date)bits.push(new Date(m.date).toLocaleDateString())}ul.append(fileLi(f,bits.filter(Boolean).join(' · ')))});
  if(res.length>500)ul.append(el('li',{className:'empty',textContent:'Showing the first 500. Narrow the search to see more.'}));
  if(!res.length&&!busy)ul.append(el('li',{className:'empty',textContent:'No tracks match.'}));
  $('#tree').replaceChildren(head,ul);
}
let fT;
function readFilters(){
  fv.q=$('#fq').value.trim().toLowerCase();fv.dMin=num($('#fdMin').value);fv.dMax=num($('#fdMax').value);fv.cMin=num($('#fcMin').value);fv.cMax=num($('#fcMax').value);
  fv.from=$('#ftFrom').value||null;fv.to=$('#ftTo').value||null;fv.area=$('#fArea').checked;
  const nf=[fv.dMin,fv.dMax,fv.cMin,fv.cMax,fv.from,fv.to].filter(v=>v!=null).length+(fv.area?1:0);
  $('#fBtn').textContent=nf?'Filters ('+nf+')':'Filters';$('#fBtn').classList.toggle('on',nf>0);
  if(filterActive())indexLibrary(needSums());
  renderTree();if(heat)heat.redraw();
}
['#fq','#fdMin','#fdMax','#fcMin','#fcMax','#ftFrom','#ftTo'].forEach(s_=>$(s_).addEventListener('input',()=>{clearTimeout(fT);fT=setTimeout(readFilters,250)}));
$('#fArea').onchange=readFilters;
$('#fBtn').onclick=()=>{const p=$('#fpanel');p.hidden=!p.hidden;$('#fBtn').setAttribute('aria-expanded',String(!p.hidden));ls.set('gpx.fopen',p.hidden?'':'1')};
if(ls.get('gpx.fopen')){$('#fpanel').hidden=false;$('#fBtn').setAttribute('aria-expanded','true')}
$('#fClear').onclick=()=>{['#fq','#fdMin','#fdMax','#fcMin','#fcMax','#ftFrom','#ftTo'].forEach(s_=>$(s_).value='');$('#fArea').checked=false;readFilters()};
map.on('moveend',()=>{if(fv.area)treeSoon()});

/* heatmap: every track in the library drawn as a faint line; overlaps add up to bright orange/yellow */
const HeatLayer=L.Layer.extend({
  onAdd(m){this._m=m;this._c=L.DomUtil.create('canvas','heat');m.getPanes().overlayPane.appendChild(this._c);m.on('moveend resize',this.redraw,this);m.on('zoomstart',this._hide,this);this.redraw()},
  onRemove(m){m.off('moveend resize',this.redraw,this);m.off('zoomstart',this._hide,this);this._c.remove()},
  _hide(){this._c.style.opacity=0},
  redraw(){
    const m=this._m;if(!m)return;const c=this._c,sz=m.getSize(),dpr=Math.min(2,devicePixelRatio||1);
    c.width=sz.x*dpr;c.height=sz.y*dpr;c.style.width=sz.x+'px';c.style.height=sz.y+'px';c.style.opacity=1;
    L.DomUtil.setPosition(c,m.containerPointToLayerPoint([0,0]));
    const x=c.getContext('2d');x.setTransform(dpr,0,0,dpr,0,0);x.clearRect(0,0,sz.x,sz.y);
    x.globalCompositeOperation='lighter';x.lineCap='round';x.lineJoin='round';
    const z=m.getZoom();x.lineWidth=z<8?3:z<12?2.5:3.5;x.strokeStyle='rgba(255,84,26,'+(z<8?0.75:z<11?0.45:0.28)+')';
    const b=m.getBounds().pad(.2),S=b.getSouth(),N=b.getNorth(),W=b.getWest(),E=b.getEast();
    const pick=filterActive()?f=>matches(f):()=>true;
    for(const f of libraryFiles()){const s_=st.sum.get(f.id);if(!s_||!s_.bb||!pick(f))continue;const bb=s_.bb;if(bb[2]<S||bb[0]>N||bb[3]<W||bb[1]>E)continue;
      x.beginPath();for(const ln of s_.lines){ln.forEach((p,i)=>{const q=m.latLngToContainerPoint(p);i?x.lineTo(q.x,q.y):x.moveTo(q.x,q.y)})}x.stroke()}
  }
});
let heat=null;
function toggleHeat(){
  if(heat){map.removeLayer(heat);heat=null;renderTop();return}
  heat=new HeatLayer();heat.addTo(map);renderTop();
  indexLibrary(true).then(()=>{if(heat){const b=L.latLngBounds([]);libraryFiles().forEach(f=>{const s_=st.sum.get(f.id);if(s_&&s_.bb)b.extend([[s_.bb[0],s_.bb[1]],[s_.bb[2],s_.bb[3]]])});if(b.isValid()&&!Object.keys(st.layers).length)map.fitBounds(b,{padding:[30,30]})}});
}
/* ---------- read-only share links ----------
   The route itself is packed into the link (#r=…): simplified points + elevation, compressed.
   Nothing is uploaded anywhere, and the part after # is never sent to the web server. */
function b64u(bytes){let s_='';for(let i=0;i<bytes.length;i+=0x8000)s_+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));return btoa(s_).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function unb64u(t){t=t.replace(/-/g,'+').replace(/_/g,'/');const s_=atob(t+'==='.slice((t.length+3)%4));const o=new Uint8Array(s_.length);for(let i=0;i<s_.length;i++)o[i]=s_.charCodeAt(i);return o}
async function pack(str){
  const raw=new TextEncoder().encode(str);
  if(window.CompressionStream){const buf=await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();return 'z'+b64u(new Uint8Array(buf))}
  return 'u'+b64u(raw);
}
async function unpack(t){
  const kind=t[0],bytes=unb64u(t.slice(1));
  if(kind==='z'){if(!window.DecompressionStream)throw new Error('This browser is too old to open share links');const buf=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();return new TextDecoder().decode(buf)}
  return new TextDecoder().decode(bytes);
}
/* Google polyline-style number encoding */
function encNums(nums){let o='';for(let v of nums){v=v<0?~(v<<1):v<<1;while(v>=0x20){o+=String.fromCharCode((0x20|(v&0x1f))+63);v>>=5}o+=String.fromCharCode(v+63)}return o}
function decNums(str){const o=[];let i=0;while(i<str.length){let r=0,sh=0,b;do{b=str.charCodeAt(i++)-63;r|=(b&0x1f)<<sh;sh+=5}while(b>=0x20);o.push(r&1?~(r>>1):r>>1)}return o}
function simplifyForLink(pts,maxPts){
  const out=[pts[0]];let last=pts[0];
  for(let i=1;i<pts.length-1;i++){if(hav(last,pts[i])>=12){out.push(pts[i]);last=pts[i]}}
  out.push(pts[pts.length-1]);
  if(out.length<=maxPts)return out;
  const k=out.length/maxPts,o2=[];for(let i=0;i<maxPts-1;i++)o2.push(out[Math.floor(i*k)]);o2.push(out[out.length-1]);return o2;
}
async function makeShareLink(name,pts){
  const sp=simplifyForLink(pts,1500);
  const coords=[],eles=[];let pl=0,pn=0,pe=0,hasE=sp.some(p=>p.ele!=null&&isFinite(p.ele));
  for(const p of sp){const la=Math.round(p.lat*1e5),lo=Math.round(p.lon*1e5);coords.push(la-pl,lo-pn);pl=la;pn=lo;if(hasE){const e=Math.round((p.ele!=null&&isFinite(p.ele)?p.ele:pe));eles.push(e-pe);pe=e}}
  const payload=JSON.stringify({v:1,n:name,c:encNums(coords),e:hasE?encNums(eles):''});
  return location.origin+location.pathname+'#r='+await pack(payload);
}
async function readShareLink(hash){
  const j=JSON.parse(await unpack(hash.slice(3)));
  const c=decNums(j.c),e=j.e?decNums(j.e):null,pts=[];let la=0,lo=0,el_=0;
  for(let i=0;i<c.length;i+=2){la+=c[i];lo+=c[i+1];const p={lat:la/1e5,lon:lo/1e5,ele:null};if(e){el_+=e[i/2];p.ele=el_}pts.push(p)}
  return{name:String(j.n||'Shared route').slice(0,200),pts};
}
async function copyShareLink(f0){
  const f=st.files[f0.id]||f0;
  try{
    const g=st.layers[f.id]?{segs:st.layers[f.id].segs}:(await loadTrack(f.id)).g;
    const pts=g.segs.flat();if(pts.length<2){toast('This file has no track to share.',1);return}
    const url=await makeShareLink(f.name.replace(/\.gpx$/i,''),pts);
    try{await navigator.clipboard.writeText(url);toast('Share link copied. Anyone with the link can view this route, no sign-in needed.')}
    catch(e){await ask('Share link','Copy this link. Anyone with it can view the route without signing in.',url,{ok:'Done'})}
  }catch(e){toast('Could not make a link: '+e.message,1)}
}
async function openViewer(){
  let r;try{r=await readShareLink(location.hash)}catch(e){document.documentElement.classList.remove('viewer');toast('This share link is broken or incomplete.',1);return false}
  document.documentElement.classList.add('viewer');hideLogin();map.invalidateSize();
  const id='shared';Object.keys(st.layers).forEach(hideTrack);
  st.files[id]={id,name:r.name+'.gpx',parent:null};
  addTrack(id,{txt:toGPX(r.name,r.pts),g:{segs:[r.pts],wpts:[]}});
  $('#vName').textContent=r.name;document.title=r.name+' · GPX Library';
  $('#vDl').onclick=()=>downloadFile(st.files[id]);
  fitLayer(id);showInfo(id);
  return true;
}
addEventListener('hashchange',()=>{if(/^#r=/.test(location.hash))openViewer();else if(document.documentElement.classList.contains('viewer'))location.reload()});
/* ---------- misc ---------- */
window.addEventListener('unhandledrejection',e=>{const m=(e.reason&&e.reason.message)||String(e.reason||'');if(m&&m!=='Signed out')toast('Something went wrong: '+m,1)});
/* restore a session from this tab after a refresh */
(async()=>{if(/^#r=/.test(location.hash)&&await openViewer())return;let sv=null;try{sv=JSON.parse(ss.get('gpx.sess')||'null')}catch(e){}
  if(sv&&sv.t&&sv.email&&sv.exp>Date.now()+30000){st.token=sv.t;st.exp=sv.exp;st.email=sv.email;enterApp(false)}
  else{ss.del('gpx.sess');showLogin(false)}})();

document.addEventListener('click',e=>{if(!e.target.closest('.acts,#ctx'))closeCtx()});
document.addEventListener('contextmenu',e=>{if(!e.target.closest('#ctx'))$('#ctx').classList.remove('on')},true);
map.on('movestart zoomstart',()=>$('#ctx').classList.remove('on'));
window.addEventListener('keydown',e=>{if(e.key==='Escape')closeCtx()});
/* drag the panel edge to resize it */
{const sw0=parseInt(ls.get('gpx.sw')||'',10);if(sw0>=240)document.body.style.setProperty('--sw',sw0+'px');
const rz=$('#resizer');let drag=false;
rz.addEventListener('pointerdown',e=>{drag=true;rz.setPointerCapture(e.pointerId);rz.classList.add('drag');document.body.classList.add('resizing');e.preventDefault()});
rz.addEventListener('pointermove',e=>{if(!drag)return;const w=Math.round(Math.max(240,Math.min(e.clientX,innerWidth*.7)));document.body.style.setProperty('--sw',w+'px');map.invalidateSize({pan:false})});
const end=()=>{if(!drag)return;drag=false;rz.classList.remove('drag');document.body.classList.remove('resizing');ls.set('gpx.sw',parseInt(getComputedStyle(document.body).getPropertyValue('--sw'),10)||330);map.invalidateSize()};
rz.addEventListener('pointerup',end);rz.addEventListener('pointercancel',end);
rz.addEventListener('dblclick',()=>{document.body.style.removeProperty('--sw');ls.del('gpx.sw');map.invalidateSize()});}
const side=$('#side'),mobile=()=>matchMedia('(max-width:760px)').matches;
const closeSide=()=>side.classList.remove('open');
$('#menuBtn').onclick=()=>side.classList.add('open');
$('#closeSide').onclick=closeSide;$('#scrim').onclick=closeSide;
/* swipe the panel left to close it */
let sx=null,sy=null;
side.addEventListener('touchstart',e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY},{passive:true});
side.addEventListener('touchmove',e=>{if(sx==null)return;const dx=e.touches[0].clientX-sx,dy=e.touches[0].clientY-sy;if(dx<0&&Math.abs(dx)>Math.abs(dy)){side.style.transition='none';side.style.transform='translateX('+dx+'px)'}},{passive:true});
side.addEventListener('touchend',e=>{if(sx==null)return;const dx=e.changedTouches[0].clientX-sx,dy=e.changedTouches[0].clientY-sy;side.style.transition='';side.style.transform='';if(dx<-60&&Math.abs(dx)>Math.abs(dy))closeSide();sx=null});
window.addEventListener('keydown',e=>{if(e.key==='Escape')closeSide()});
st.closeIfMobile=()=>{if(mobile())closeSide()};

if(!cidNow())setTimeout(()=>openM('#mSet'),400);
}
