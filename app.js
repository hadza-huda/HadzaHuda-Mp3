
/* =====================================================
   DARUSSALAM MUSIC
   Pemutar musik lokal + scan otomatis Android
   IndexedDB + Android ContentResolver Stream
   ===================================================== */

const $ = id => document.getElementById(id);
const audio = $("audio");

let tracks = [];
let savedTracks = [];
let androidTracks = [];
let current = -1;

let shuffle = false;
let repeat = false;
let speedIndex = 0;
const speeds = [1, 1.25, 1.5, 0.75];

let objectUrl = null;
let coverUrl = null;
let db = null;

let audioCtx = null;
let source = null;
let filters = [];
let eqEnabled = true;

const DB_NAME = "darussalam-music-db";
const STORE = "tracks";

const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000];

/* =====================================================
   DATABASE
   ===================================================== */

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = event => {
      const database = event.target.result;

      if (!database.objectStoreNames.contains(STORE)) {
        database.createObjectStore(STORE, {
          keyPath: "id",
          autoIncrement: true
        });
      }
    };

    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };

    request.onerror = () => reject(request.error);
  });
}

function store(mode = "readonly") {
  return db.transaction(STORE, mode).objectStore(STORE);
}

function getAll() {
  return new Promise((resolve, reject) => {
    const request = store().getAll();

    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

function saveTrack(track) {
  return new Promise((resolve, reject) => {
    const request = store("readwrite").add(track);

    request.onsuccess = () => {
      track.id = request.result;
      resolve(track);
    };

    request.onerror = () => reject(request.error);
  });
}

function updateRecord(track) {
  return new Promise((resolve, reject) => {
    const request = store("readwrite").put(track);

    request.onsuccess = () => resolve(track);
    request.onerror = () => reject(request.error);
  });
}

function clearDatabase() {
  return new Promise((resolve, reject) => {
    const request = store("readwrite").clear();

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

/* =====================================================
   NOTIFIKASI
   ===================================================== */

let toastTimer;

function toast(message) {
  const el = $("toast");

  if (!el) return;

  el.textContent = message;
  el.classList.add("show");

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    el.classList.remove("show");
  }, 2500);
}

/* =====================================================
   DATA LAGU
   ===================================================== */

function isAndroidTrack(track) {
  return Boolean(track && track.androidUri && track.streamUrl);
}

function trackKey(track) {
  if (!track) return "";

  if (isAndroidTrack(track)) {
    return "android:" + track.androidUri;
  }

  return "local:" + track.id;
}

function mergeTracks() {
  const previousKey = current >= 0 && tracks[current]
    ? trackKey(tracks[current])
    : "";

  const uniqueAndroid = [];
  const seenUris = new Set();

  androidTracks.forEach(track => {
    const uri = track.androidUri || track.uri;

    if (!uri || seenUris.has(uri)) return;

    seenUris.add(uri);
    uniqueAndroid.push(track);
  });

  androidTracks = uniqueAndroid;

  // Lagu manual dan lagu hasil scan tetap ditampilkan.
  // Tidak menghapus duplikat antara kedua sumber tersebut.
  tracks = [...savedTracks, ...androidTracks];

  if (previousKey) {
    current = tracks.findIndex(track => trackKey(track) === previousKey);
  }

  if (current < 0 && tracks.length) current = 0;

  render();
}

/* =====================================================
   ANDROID AUDIO SCAN CALLBACK
   ===================================================== */

window.onAndroidAudioScan = function(result) {
  try {
    let items = result;

    if (typeof result === "string") {
      items = JSON.parse(result);
    }

    if (!Array.isArray(items)) {
      items = items && Array.isArray(items.tracks)
        ? items.tracks
        : [];
    }

    androidTracks = items.map((item, index) => {
      const uri = item.androidUri || item.uri || item.contentUri || "";

      return {
        androidUri: uri,
        streamUrl: item.streamUrl || item.url || uri,
        title: item.title || item.name || item.filename ||
          ("Audio " + (index + 1)),
        artist: item.artist || "Unknown Artist",
        album: item.album || "",
        duration: Number(item.duration) || 0,
        type: "android"
      };
    }).filter(track => track.streamUrl);

    mergeTracks();

    toast("Scan selesai: " + androidTracks.length + " audio ditemukan.");
  } catch (error) {
    console.error("Gagal membaca hasil scan:", error);
    toast("Hasil scan audio tidak dapat dibaca.");
  }
};

window.onAndroidAudioPermissionDenied = function() {
  toast("Izin akses audio belum diberikan.");
};

/* =====================================================
   FORMAT WAKTU
   ===================================================== */

function fmt(seconds) {
  seconds = Number(seconds);

  if (!Number.isFinite(seconds) || seconds < 0) {
    seconds = 0;
  }

  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);

  return String(minutes).padStart(2, "0") + ":" +
    String(secs).padStart(2, "0");
}

/* =====================================================
   COVER / GAMBAR
   ===================================================== */

function defaultCover() {
  return "data:image/svg+xml;charset=UTF-8," +
    encodeURIComponent(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#173d35"/>
            <stop offset="1" stop-color="#071c19"/>
          </linearGradient>
        </defs>
        <rect width="400" height="400" rx="30" fill="url(#g)"/>
        <text x="200" y="245" font-size="150" text-anchor="middle"
          fill="#e8c878">♫</text>
        <text x="200" y="320" font-size="27" text-anchor="middle"
          fill="#ffffff" font-family="Arial">DARUSSALAM</text>
      </svg>
    `);
}

function setArt(blob) {
  const art = $("art");

  if (!art) return;

  if (coverUrl) {
    URL.revokeObjectURL(coverUrl);
    coverUrl = null;
  }

  if (blob instanceof Blob) {
    coverUrl = URL.createObjectURL(blob);
    art.src = coverUrl;
  } else {
    art.src = defaultCover();
  }
}

/* =====================================================
   PEMUTARAN AUDIO
   ===================================================== */

function releaseAudioUrl() {
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
}

function stopAudio() {
  if (!audio) return;

  audio.pause();
  audio.removeAttribute("src");
  audio.load();

  releaseAudioUrl();

  if ($("title")) $("title").textContent = "Belum ada lagu";
  if ($("artist")) $("artist").textContent = "Pilih lagu untuk memulai";
  if ($("seek")) $("seek").value = 0;
  if ($("elapsed")) $("elapsed").textContent = "00:00";
  if ($("total")) $("total").textContent = "00:00";
  if ($("play")) $("play").textContent = "▶";

  setArt(null);
  updateMediaSession(null);
}

function loadTrack(index, autoplay = false) {
  if (!tracks.length || index < 0 || index >= tracks.length) {
    return;
  }

  current = index;

  const track = tracks[index];

  audio.pause();
  releaseAudioUrl();

  if (isAndroidTrack(track)) {
    audio.src = track.streamUrl;
  } else if (track.blob instanceof Blob) {
    objectUrl = URL.createObjectURL(track.blob);
    audio.src = objectUrl;
  } else {
    toast("File audio tidak tersedia.");
    return;
  }

  audio.playbackRate = speeds[speedIndex];

  if ($("title")) {
    $("title").textContent = track.title || track.name || "Tanpa Judul";
  }

  if ($("artist")) {
    $("artist").textContent = track.artist || track.album || "Unknown Artist";
  }

  setArt(track.cover || null);

  if ($("seek")) $("seek").value = 0;
  if ($("elapsed")) $("elapsed").textContent = "00:00";
  if ($("total")) $("total").textContent = "00:00";

  render();
  updateMediaSession(track);

  if (autoplay) {
    audio.play().catch(error => {
      console.warn("Audio belum dapat diputar:", error);
      toast("Tekan tombol Play untuk memutar audio.");
    });
  }
}

function togglePlay() {
  if (!tracks.length) {
    toast("Belum ada lagu. Tambahkan atau scan audio dahulu.");
    return;
  }

  if (current < 0) {
    loadTrack(0, true);
    return;
  }

  if (audio.paused) {
    if (!audio.src) {
      loadTrack(current, true);
    } else {
      audio.play().catch(error => {
        console.warn(error);
        toast("Audio tidak dapat diputar.");
      });
    }
  } else {
    audio.pause();
  }
}

function stopCurrentTrack() {
  if (!audio) return;

  audio.pause();

  try {
    audio.currentTime = 0;
  } catch (error) {
    console.warn(error);
  }

  if ($("seek")) $("seek").value = 0;
  if ($("elapsed")) $("elapsed").textContent = "00:00";
  if ($("play")) $("play").textContent = "▶";

  render();
}

function next() {
  if (!tracks.length) return;

  let index;

  if (shuffle && tracks.length > 1) {
    do {
      index = Math.floor(Math.random() * tracks.length);
    } while (index === current);
  } else {
    index = (current + 1) % tracks.length;
  }

  loadTrack(index, true);
}

function prev() {
  if (!tracks.length) return;

  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }

  const index = current <= 0
    ? tracks.length - 1
    : current - 1;

  loadTrack(index, true);
}

/* =====================================================
   TAMPILAN PLAYLIST
   ===================================================== */

function render() {
  const list = $("list");

  if (!list) return;

  list.replaceChildren();

  if (!tracks.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Belum ada lagu. Tambahkan audio atau tekan Scan Audio.";
    list.appendChild(empty);
    return;
  }

  tracks.forEach((track, index) => {
    const item = document.createElement("div");
    item.className = "track";

    if (index === current) {
      item.classList.add("active");
    }

    const thumb = document.createElement("div");
    thumb.className = "thumb";

    if (track.cover instanceof Blob) {
      const image = document.createElement("img");
      image.src = URL.createObjectURL(track.cover);
      image.alt = "Cover";
      thumb.appendChild(image);
    } else {
      thumb.textContent = "♫";
    }

    const info = document.createElement("div");
    info.className = "track-info";

    const name = document.createElement("strong");
    name.textContent = track.title || track.name || "Tanpa Judul";

    const artist = document.createElement("small");
    artist.textContent = track.artist || "Unknown Artist";

    info.append(name, artist);

    const playButton = document.createElement("button");
    playButton.type = "button";
    playButton.className = "track-play";
    playButton.textContent = index === current && !audio.paused ? "Ⅱ" : "▶";
    playButton.title = "Putar lagu";

    playButton.addEventListener("click", () => {
      if (index === current) {
        togglePlay();
      } else {
        loadTrack(index, true);
      }
    });

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "track-delete";
    deleteButton.textContent = "×";
    deleteButton.title = "Hapus lagu";

    deleteButton.addEventListener("click", event => {
      event.stopPropagation();
      deleteTrack(index);
    });

    item.append(thumb, info, playButton, deleteButton);

    item.addEventListener("dblclick", () => {
      loadTrack(index, true);
    });

    list.appendChild(item);
  });
}

/* =====================================================
   TAMBAH AUDIO MANUAL
   ===================================================== */

function isAudioFile(file) {
  return Boolean(
    file &&
    (
      file.type.startsWith("audio/") ||
      /\.(mp3|m4a|aac|wav|ogg|flac|opus|wma|webm)$/i.test(file.name)
    )
  );
}

async function addFiles(fileList) {
  const files = Array.from(fileList || []);
  const audioFiles = files.filter(isAudioFile);

  if (!audioFiles.length) {
    toast("Tidak ada file audio yang dipilih.");
    return;
  }

  let added = 0;

  for (const file of audioFiles) {
    try {
      const track = {
        title: file.name.replace(/\.[^/.]+$/, ""),
        artist: "Audio Lokal",
        album: "",
        duration: 0,
        blob: file,
        cover: null,
        type: "local"
      };

      await saveTrack(track);
      savedTracks.push(track);
      added++;
    } catch (error) {
      console.error("Gagal menyimpan audio:", error);
    }
  }

  mergeTracks();

  toast(added + " audio berhasil ditambahkan.");

  if (current < 0 && tracks.length) {
    loadTrack(0, false);
  }
}

$("files")?.addEventListener("change", event => {
  addFiles(event.target.files);
  event.target.value = "";
});

$("folder")?.addEventListener("change", event => {
  addFiles(event.target.files);
  event.target.value = "";
});

/* =====================================================
   HAPUS LAGU
   ===================================================== */

async function deleteTrack(index) {
  const track = tracks[index];

  if (!track) return;

  if (isAndroidTrack(track)) {
    androidTracks = androidTracks.filter(item =>
      item.androidUri !== track.androidUri
    );
  } else {
    try {
      store("readwrite").delete(track.id);
    } catch (error) {
      console.error(error);
    }

    savedTracks = savedTracks.filter(item => item.id !== track.id);
  }

  if (index === current) {
    stopAudio();
    current = -1;
  } else if (index < current) {
    current--;
  }

  mergeTracks();

  if (current < 0 && tracks.length) {
    current = 0;
    loadTrack(0, false);
  }

  toast("Lagu dihapus.");
}

$("clear")?.addEventListener("click", async () => {
  if (!tracks.length) {
    toast("Playlist sudah kosong.");
    return;
  }

  const confirmed = confirm("Hapus semua lagu dari playlist?");

  if (!confirmed) return;

  stopAudio();

  try {
    await clearDatabase();
  } catch (error) {
    console.error(error);
  }

  savedTracks = [];
  androidTracks = [];
  tracks = [];
  current = -1;

  render();
  toast("Semua lagu telah dihapus.");
});

/* =====================================================
   TOMBOL PEMUTAR
   ===================================================== */

$("play")?.addEventListener("click", togglePlay);
$("stop")?.addEventListener("click", stopCurrentTrack);
$("next")?.addEventListener("click", next);
$("prev")?.addEventListener("click", prev);

$("shuffle")?.addEventListener("click", () => {
  shuffle = !shuffle;
  $("shuffle").classList.toggle("active", shuffle);
  toast(shuffle ? "Shuffle aktif" : "Shuffle nonaktif");
});

$("repeat")?.addEventListener("click", () => {
  repeat = !repeat;
  $("repeat").classList.toggle("active", repeat);
  toast(repeat ? "Repeat aktif" : "Repeat nonaktif");
});

$("speed")?.addEventListener("click", () => {
  speedIndex = (speedIndex + 1) % speeds.length;
  audio.playbackRate = speeds[speedIndex];

  $("speed").textContent = speeds[speedIndex] + "x";
});

$("volume")?.addEventListener("input", event => {
  audio.volume = Number(event.target.value);
});

$("volumeBtn")?.addEventListener("click", () => {
  const volume = $("volume");

  if (volume) {
    volume.focus();
    volume.click();
  }
});

$("seek")?.addEventListener("input", event => {
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;

  audio.currentTime =
    (Number(event.target.value) / 1000) * audio.duration;
});

/* =====================================================
   EVENT AUDIO
   ===================================================== */

audio?.addEventListener("timeupdate", () => {
  if (!audio.duration || !Number.isFinite(audio.duration)) return;

  if ($("seek")) {
    $("seek").value = (audio.currentTime / audio.duration) * 1000;
  }

  if ($("elapsed")) {
    $("elapsed").textContent = fmt(audio.currentTime);
  }

  if ($("total")) {
    $("total").textContent = fmt(audio.duration);
  }
});

audio?.addEventListener("loadedmetadata", () => {
  if ($("total")) {
    $("total").textContent = fmt(audio.duration);
  }
});

audio?.addEventListener("play", () => {
  if ($("play")) $("play").textContent = "Ⅱ";

  render();

  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(console.warn);
  }
});

audio?.addEventListener("pause", () => {
  if ($("play")) $("play").textContent = "▶";
  render();
});

audio?.addEventListener("ended", () => {
  if (repeat) {
    audio.currentTime = 0;
    audio.play().catch(console.warn);
  } else if (shuffle || current < tracks.length - 1) {
    next();
  }
});

audio?.addEventListener("error", () => {
  if (audio.src) {
    toast("Audio gagal diputar atau file tidak dapat diakses.");
  }
});

/* =====================================================
   EDIT COVER
   ===================================================== */

$("editCover")?.addEventListener("click", () => {
  if (current < 0 || !tracks[current]) {
    toast("Pilih lagu terlebih dahulu.");
    return;
  }

  if (isAndroidTrack(tracks[current])) {
    toast("Cover lagu hasil scan tidak dapat diedit di sini.");
    return;
  }

  $("coverFile")?.click();
});

$("coverFile")?.addEventListener("change", async event => {
  const file = event.target.files?.[0];

  if (!file || current < 0) return;

  const track = tracks[current];

  if (isAndroidTrack(track)) return;

  track.cover = file;

  try {
    await updateRecord(track);

    savedTracks = savedTracks.map(item =>
      item.id === track.id ? track : item
    );

    setArt(file);
    render();
    toast("Cover berhasil diperbarui.");
  } catch (error) {
    console.error(error);
    toast("Gagal menyimpan cover.");
  }

  event.target.value = "";
});

/* =====================================================
   EQUALIZER
   ===================================================== */

function setupAudioGraph() {
  if (audioCtx || !audio) return;

  try {
    const AudioContextClass =
      window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) {
      toast("Equalizer tidak didukung perangkat ini.");
      return;
    }

    audioCtx = new AudioContextClass();

    source = audioCtx.createMediaElementSource(audio);

    const types = [
      "lowshelf",
      "peaking",
      "peaking",
      "peaking",
      "highshelf"
    ];

    filters = EQ_FREQUENCIES.map((frequency, index) => {
      const filter = audioCtx.createBiquadFilter();

      filter.type = types[index];
      filter.frequency.value = frequency;
      filter.Q.value = index === 0 || index === 4 ? 0.7 : 1;
      filter.gain.value = 0;

      return filter;
    });

    source.connect(filters[0]);

    for (let i = 0; i < filters.length - 1; i++) {
      filters[i].connect(filters[i + 1]);
    }

    filters[filters.length - 1].connect(audioCtx.destination);

    applyEqualizer();
  } catch (error) {
    console.error("Equalizer gagal dibuat:", error);
    toast("Equalizer tidak dapat diaktifkan.");
  }
}

function applyEqualizer() {
  const sliders = $("eq")?.querySelectorAll("input[data-band]");

  if (!sliders) return;

  sliders.forEach(slider => {
    const index = Number(slider.dataset.band);
    const filter = filters[index];

    if (!filter) return;

    const value = Number(slider.value) || 0;

    filter.gain.value = eqEnabled ? value : 0;
  });
}

$("eq")?.querySelectorAll("input[data-band]").forEach(slider => {
  slider.addEventListener("input", () => {
    setupAudioGraph();
    applyEqualizer();
  });
});

const eqToggle = $("eqToggle");

if (eqToggle) {
  eqEnabled = eqToggle.checked;

  eqToggle.addEventListener("change", () => {
    eqEnabled = eqToggle.checked;
    setupAudioGraph();
    applyEqualizer();

    toast(eqEnabled ? "Equalizer aktif" : "Equalizer nonaktif");
  });
}

$("eqReset")?.addEventListener("click", () => {
  $("eq")?.querySelectorAll("input[data-band]").forEach(slider => {
    slider.value = 0;
  });

  applyEqualizer();
  toast("Equalizer direset.");
});

/* =====================================================
   SCAN AUDIO ANDROID
   ===================================================== */

function startAndroidScan() {
  try {
    if (window.AndroidAudio &&
        typeof window.AndroidAudio.scanAudio === "function") {
      window.AndroidAudio.scanAudio();
      toast("Sedang memindai audio...");
      return;
    }

    if (window.AndroidAudioBridge &&
        typeof window.AndroidAudioBridge.scanAudio === "function") {
      window.AndroidAudioBridge.scanAudio();
      toast("Sedang memindai audio...");
      return;
    }

    toast("Fitur scan Android belum tersedia di aplikasi ini.");
  } catch (error) {
    console.error("Scan audio gagal:", error);
    toast("Gagal memulai scan audio.");
  }
}

$("scanAudio")?.addEventListener("click", startAndroidScan);

/* =====================================================
   TAMPIL / SEMBUNYIKAN PLAYLIST
   ===================================================== */

$("playlistToggle")?.addEventListener("click", () => {
  const panel = $("playlistPanel");
  const button = $("playlistToggle");

  if (!panel || !button) return;

  const isHidden = panel.classList.toggle("hidden");

  button.textContent = isHidden ? "Playlist ▼" : "Playlist ▲";

  if (!isHidden) {
    panel.scrollIntoView({
      behavior: "smooth",
      block: "nearest"
    });
  }
});

/* =====================================================
   MEDIA SESSION ANDROID
   ===================================================== */

function updateMediaSession(track) {
  if (!("mediaSession" in navigator)) return;

  if (!track) {
    navigator.mediaSession.metadata = null;
    return;
  }

  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || "Darussalam Music",
      artist: track.artist || "Unknown Artist",
      album: track.album || "Darussalam Music"
    });
  } catch (error) {
    console.warn("MediaSession metadata:", error);
  }
}

if ("mediaSession" in navigator) {
  try {
    navigator.mediaSession.setActionHandler("play", () => {
      togglePlay();
    });

    navigator.mediaSession.setActionHandler("pause", () => {
      audio.pause();
    });

    navigator.mediaSession.setActionHandler("previoustrack", prev);
    navigator.mediaSession.setActionHandler("nexttrack", next);
    navigator.mediaSession.setActionHandler("stop", stopCurrentTrack);
  } catch (error) {
    console.warn("MediaSession action:", error);
  }
}

/* =====================================================
   INISIALISASI APLIKASI
   ===================================================== */

async function init() {
  try {
    if (audio) {
      audio.volume = $("volume")
        ? Number($("volume").value)
        : 1;
    }

    if ($("art")) {
      $("art").src = defaultCover();
    }

    if ($("speed")) {
      $("speed").textContent = speeds[speedIndex] + "x";
    }

    if (eqToggle) {
      eqEnabled = eqToggle.checked;
    }

    await openDB();

    savedTracks = await getAll();

    mergeTracks();

    if (tracks.length) {
      loadTrack(0, false);
    }

    // Scan otomatis ketika aplikasi dibuka.
    setTimeout(() => {
      startAndroidScan();
    }, 700);

    toast("Darussalam Music siap digunakan.");
  } catch (error) {
    console.error("Inisialisasi gagal:", error);
    toast("Gagal membuka penyimpanan audio.");
  }
}

/* =====================================================
   SERVICE WORKER
   ===================================================== */

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js")
      .catch(error => {
        console.warn("Service Worker tidak aktif:", error);
      });
  });
}

/* =====================================================
   JALANKAN APLIKASI
   ===================================================== */

init();
