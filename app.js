(() => {
"use strict";
const $ = id => document.getElementById(id);
const audio = $("audio");
let tracks = [], currentIndex = -1, shuffleOn = false, repeatOn = false;
let audioContext = null, filters = [], sourceNode = null;
const DB_NAME = "aira-mp3-db", STORE = "tracks";

function openDB(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB_NAME,1);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE,{keyPath:"id",autoIncrement:true});};
  req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
 });
}
async function dbAll(){
 const db=await openDB();
 return new Promise((resolve,reject)=>{const r=db.transaction(STORE).objectStore(STORE).getAll();r.onsuccess=()=>resolve(r.result||[]);r.onerror=()=>reject(r.error);});
}
async function dbAdd(record){
 const db=await openDB();
 return new Promise((resolve,reject)=>{const r=db.transaction(STORE,"readwrite").objectStore(STORE).add(record);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
}
async function dbDelete(id){
 const db=await openDB();
 return new Promise((resolve,reject)=>{const r=db.transaction(STORE,"readwrite").objectStore(STORE).delete(id);r.onsuccess=resolve;r.onerror=()=>reject(r.error);});
}
async function dbClear(){
 const db=await openDB();
 return new Promise((resolve,reject)=>{const r=db.transaction(STORE,"readwrite").objectStore(STORE).clear();r.onsuccess=resolve;r.onerror=()=>reject(r.error);});
}
function fmt(sec){if(!Number.isFinite(sec))return "00:00";return `${Math.floor(sec/60).toString().padStart(2,"0")}:${Math.floor(sec%60).toString().padStart(2,"0")}`;}
function showDrawer(which){
 closeDrawers();
 const drawer=which==="eq"?$("eqDrawer"):$("playlistDrawer");
 drawer.classList.add("open");drawer.setAttribute("aria-hidden","false");
 $("scrim").classList.add("show");
}
function closeDrawers(){
 ["eqDrawer","playlistDrawer"].forEach(id=>{$(id).classList.remove("open");$(id).setAttribute("aria-hidden","true");});
 $("scrim").classList.remove("show");
}
$("openEq").onclick=$("eqButton").onclick=()=>showDrawer("eq");
$("openPlaylist").onclick=$("playlistButton").onclick=()=>{renderPlaylist();showDrawer("playlist");};
$("closeEq").onclick=$("closePlaylist").onclick=$("scrim").onclick=closeDrawers;

function renderPlaylist(){
 const host=$("playlist");host.innerHTML="";
 $("playlistCount").textContent=`Daftar Lagu (${tracks.length})`;
 if(!tracks.length){host.innerHTML='<div class="empty">Belum ada lagu. Tambahkan audio atau scan perangkat.</div>';return;}
 tracks.forEach((t,i)=>{
  const row=document.createElement("div");row.className="track"+(i===currentIndex?" current":"");
  const img=document.createElement("img");img.src=t.coverUrl||"cover.jpg";img.alt="";
  const info=document.createElement("div");info.className="track-info";
  const name=document.createElement("strong");name.textContent=t.title||"Audio";
  const artist=document.createElement("small");artist.textContent=t.artist||"Audio lokal";
  info.append(name,artist);
  const play=document.createElement("button");play.className="track-play";play.textContent="▶";play.title="Putar";
  play.onclick=()=>playTrack(i);
  const del=document.createElement("button");del.className="track-delete";del.textContent="×";del.title="Hapus dari daftar";
  del.onclick=async()=>{if(t.id!=null)await dbDelete(t.id);if(t.url)URL.revokeObjectURL(t.url);tracks.splice(i,1);if(currentIndex===i){audio.pause();audio.removeAttribute("src");currentIndex=-1;updateNowPlaying();}else if(currentIndex>i)currentIndex--;renderPlaylist();};
  row.append(img,info,play,del);host.append(row);
 });
}
function updateNowPlaying(){
 const t=tracks[currentIndex];
 $("title").textContent=t?.title||"Selamat Datang di AIRA MP3";
 $("artist").textContent=t?.artist||"Pilih lagu dari playlist";
 $("art").src=t?.coverUrl||"cover.jpg";
 renderPlaylist();
}
async function playTrack(i){
 if(i<0||i>=tracks.length)return;
 currentIndex=i;const t=tracks[i];
 audio.src=t.url||t.streamUrl||t.androidUri;
 updateNowPlaying();
 try{await audio.play();}catch(e){console.warn("Pemutaran gagal:",e);}
 closeDrawers();
}
function playPause(){
 if(!audio.src){if(tracks.length)playTrack(0);return;}
 if(audio.paused)audio.play().catch(console.warn);else audio.pause();
}
function stopAudio(){audio.pause();audio.currentTime=0;}
function nextTrack(){
 if(!tracks.length)return;
 let n;
 if(shuffleOn&&tracks.length>1){do{n=Math.floor(Math.random()*tracks.length);}while(n===currentIndex);}
 else n=(currentIndex+1)%tracks.length;
 playTrack(n);
}
function prevTrack(){if(!tracks.length)return;if(audio.currentTime>3){audio.currentTime=0;return;}playTrack((currentIndex-1+tracks.length)%tracks.length);}
$("playPause").onclick=playPause;
$("stop").onclick=stopAudio;
$("next").onclick=nextTrack;
$("prev").onclick=prevTrack;
$("shuffle").onclick=()=>{shuffleOn=!shuffleOn;$("shuffle").classList.toggle("active",shuffleOn);};
$("repeat").onclick=()=>{repeatOn=!repeatOn;$("repeat").classList.toggle("active",repeatOn);};
audio.onplay=()=>$("playPause").textContent="Ⅱ";
audio.onpause=()=>$("playPause").textContent="▶";
audio.ontimeupdate=()=>{$("currentTime").textContent=fmt(audio.currentTime);$("duration").textContent=fmt(audio.duration);if(Number.isFinite(audio.duration))$("seek").value=audio.currentTime/audio.duration*100;};
audio.onloadedmetadata=()=>{$("duration").textContent=fmt(audio.duration);};
audio.onended=()=>{if(repeatOn){audio.currentTime=0;audio.play();}else nextTrack();};
$("seek").oninput=()=>{if(Number.isFinite(audio.duration))audio.currentTime=Number($("seek").value)/100*audio.duration;};
$("volume").oninput=()=>{audio.volume=Number($("volume").value);$("volumeValue").textContent=Math.round(audio.volume*100)+"%";};
audio.volume=1;

async function addFile(file){
 if(!file||!file.type.startsWith("audio/"))return;
 const url=URL.createObjectURL(file);
 const record={title:file.name.replace(/\.[^.]+$/,""),artist:"Audio lokal",blob:file};
 try{record.id=await dbAdd(record);record.url=url;tracks.push(record);}catch(e){console.error(e);URL.revokeObjectURL(url);}
}
$("manualAdd").onclick=()=>$("fileInput").click();
$("folderAdd").onclick=()=>$("folderInput").click();
$("fileInput").onchange=async e=>{for(const f of e.target.files)await addFile(f);e.target.value="";renderPlaylist();};
$("folderInput").onchange=async e=>{for(const f of e.target.files)await addFile(f);e.target.value="";renderPlaylist();};
$("clearPlaylist").onclick=async()=>{if(!confirm("Hapus semua lagu dari playlist?"))return;await dbClear();tracks.forEach(t=>{if(t.url)URL.revokeObjectURL(t.url);});tracks=[];currentIndex=-1;stopAudio();audio.removeAttribute("src");updateNowPlaying();};
$("scanAudio").onclick=()=>{
 const bridge=window.AndroidAudio||window.AndroidAudioBridge;
 if(bridge&&typeof bridge.scanAudio==="function")bridge.scanAudio();
 else alert("Scan Audio tersedia saat AIRA MP3 dijalankan melalui aplikasi Android.");
};
window.onAndroidAudioScan=async payload=>{
 try{
  const list=typeof payload==="string"?JSON.parse(payload):payload;
  for(const item of (Array.isArray(list)?list:(list?.tracks||[]))){
   const uri=item.streamUrl||item.androidUri||item.uri;
   if(!uri||tracks.some(t=>t.androidUri===uri||t.streamUrl===uri))continue;
   tracks.push({title:item.title||"Audio",artist:item.artist||"Audio perangkat",album:item.album||"",duration:item.duration||0,androidUri:item.androidUri||uri,streamUrl:item.streamUrl||uri});
  }
  renderPlaylist();
 }catch(e){console.error("Hasil scan tidak dapat dibaca",e);}
};

function setupEQ(){
 const bands=[60,230,910,3600,14000];
 const types=["lowshelf","peaking","peaking","peaking","highshelf"];
 const values=[0,0,0,0,0];
 function apply(){
  if(filters.length)filters.forEach((f,i)=>f.gain.value=$("eqToggle").checked?values[i]:0);
 }
 async function ensure(){
  if(audioContext)return;
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
  audioContext=new AC();
  sourceNode=audioContext.createMediaElementSource(audio);
  let previous=sourceNode;
  filters=bands.map((freq,i)=>{const f=audioContext.createBiquadFilter();f.type=types[i];f.frequency.value=freq;previous.connect(f);previous=f;return f;});
  previous.connect(audioContext.destination);
 }
 $("eqToggle").onchange=async()=>{if($("eqToggle").checked){await ensure();if(audioContext?.state==="suspended")await audioContext.resume();}apply();};
 document.querySelectorAll("[data-band]").forEach(slider=>{
  slider.oninput=()=>{const i=Number(slider.dataset.band);values[i]=Number(slider.value);$("eqValue"+i).textContent=values[i]+" dB";apply();};
 });
 $("eqReset").onclick=()=>{values.fill(0);document.querySelectorAll("[data-band]").forEach((s,i)=>{s.value=0;$("eqValue"+i).textContent="0 dB";});$("eqToggle").checked=false;apply();document.querySelectorAll("[data-preset]").forEach(b=>b.classList.remove("selected"));document.querySelector('[data-preset="normal"]').classList.add("selected");};
 const presets={normal:[0,0,0,0,0],vocal:[-2,2,4,3,-1],pop:[2,1,0,2,2],rock:[4,2,-1,2,4],bass:[7,4,0,-1,-2],classical:[0,1,0,2,3]};
 document.querySelectorAll("[data-preset]").forEach(btn=>btn.onclick=()=>{const v=presets[btn.dataset.preset];v.forEach((x,i)=>{values[i]=x;const s=document.querySelector(`[data-band="${i}"]`);s.value=x;$("eqValue"+i).textContent=x+" dB";});$("eqToggle").checked=true;ensure().then(()=>{if(audioContext?.state==="suspended")audioContext.resume();apply();});document.querySelectorAll("[data-preset]").forEach(b=>b.classList.toggle("selected",b===btn));});
}
setupEQ();

(async()=>{
 try{
  const saved=await dbAll();
  for(const t of saved){t.url=URL.createObjectURL(t.blob);tracks.push(t);}
 }catch(e){console.warn("Penyimpanan lokal tidak tersedia",e);}
 renderPlaylist();updateNowPlaying();
 if("serviceWorker" in navigator){navigator.serviceWorker.register("./service-worker.js").catch(()=>{});}
})();
})();