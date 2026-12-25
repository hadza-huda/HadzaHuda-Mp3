(() => {
"use strict";

const $ = id => document.getElementById(id);
const audio = $("audio");

let tracks = [];
let playlists = [];
let currentIndex = -1;
let shuffleOn = false;
let repeatMode = 0;
let selectedPlaylistId = "all";

let nativePlaying = false;
let nativeQueueTracks = [];

let audioContext = null;
let filters = [];
let sourceNode = null;

const DB_NAME = "aira-mp3-db";
const DB_VERSION = 2;
const TRACK_STORE = "tracks";
const PLAYLIST_STORE = "playlists";

/* =========================
   ANDROID BRIDGE
========================= */

function androidBridge() {
    return window.AndroidAudio ||
        window.AndroidAudioBridge ||
        null;
}

function isAndroidTrack(track) {
    return !!(track && track.androidUri);
}

function trackKey(track) {
    if (track.id != null) return "local:" + track.id;
    if (track.androidUri) return "android:" + track.androidUri;
    return null;
}

function stopNativePlayer() {
    const bridge = androidBridge();

    if (nativeQueueTracks.length && bridge &&
        typeof bridge.stopAudio === "function") {
        bridge.stopAudio();
    }

    nativePlaying = false;
    nativeQueueTracks = [];
}

/* =========================
   REPEAT MODE
========================= */

function setRepeatMode(mode) {
    repeatMode = ((mode % 3) + 3) % 3;

    const button = $("repeat");

    const labels = [
        "Repeat Off",
        "Repeat One",
        "Repeat All"
    ];

    button.classList.toggle("active", repeatMode !== 0);
    button.dataset.mode = String(repeatMode);
    button.title = labels[repeatMode];
    button.setAttribute("aria-label", labels[repeatMode]);

    const bridge = androidBridge();

    if (bridge && typeof bridge.setRepeatMode === "function") {
        bridge.setRepeatMode(repeatMode);
    }
}

/* =========================
   INDEXED DATABASE
========================= */

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = event => {
            const db = req.result;

            if (!db.objectStoreNames.contains(TRACK_STORE)) {
                db.createObjectStore(TRACK_STORE, {
                    keyPath: "id",
                    autoIncrement: true
                });
            }

            if (!db.objectStoreNames.contains(PLAYLIST_STORE)) {
                db.createObjectStore(PLAYLIST_STORE, {
                    keyPath: "id"
                });
            }
        };

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function dbAll() {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const req = db.transaction(TRACK_STORE)
            .objectStore(TRACK_STORE)
            .getAll();

        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

async function dbAdd(record) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const req = db.transaction(TRACK_STORE, "readwrite")
            .objectStore(TRACK_STORE)
            .add(record);

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function dbDelete(id) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const req = db.transaction(TRACK_STORE, "readwrite")
            .objectStore(TRACK_STORE)
            .delete(id);

        req.onsuccess = resolve;
        req.onerror = () => reject(req.error);
    });
}

async function dbClear() {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const req = db.transaction(TRACK_STORE, "readwrite")
            .objectStore(TRACK_STORE)
            .clear();

        req.onsuccess = resolve;
        req.onerror = () => reject(req.error);
    });
}

async function dbPlaylistAll() {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const req = db.transaction(PLAYLIST_STORE)
            .objectStore(PLAYLIST_STORE)
            .getAll();

        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

async function dbPlaylistSave(playlist) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const req = db.transaction(PLAYLIST_STORE, "readwrite")
            .objectStore(PLAYLIST_STORE)
            .put(playlist);

        req.onsuccess = resolve;
        req.onerror = () => reject(req.error);
    });
}

async function dbPlaylistDelete(id) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const req = db.transaction(PLAYLIST_STORE, "readwrite")
            .objectStore(PLAYLIST_STORE)
            .delete(id);

        req.onsuccess = resolve;
        req.onerror = () => reject(req.error);
    });
}

/* =========================
   UTILITAS
========================= */

function fmt(sec) {
    if (!Number.isFinite(sec)) return "00:00";

    return `${Math.floor(sec / 60)
        .toString().padStart(2, "0")}:${Math.floor(sec % 60)
        .toString().padStart(2, "0")}`;
}

function visibleTracks() {
    if (selectedPlaylistId === "all") {
        return tracks;
    }

    const playlist = playlists.find(
        p => p.id === selectedPlaylistId
    );

    if (!playlist) return [];

    return tracks.filter(track =>
        playlist.trackIds.includes(trackKey(track))
    );
}

/* =========================
   DRAWER
========================= */

function showDrawer(which) {
    closeDrawers();

    const drawer = which === "eq"
        ? $("eqDrawer")
        : $("playlistDrawer");

    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");

    $("scrim").classList.add("show");
}

function closeDrawers() {
    ["eqDrawer", "playlistDrawer"].forEach(id => {
        $(id).classList.remove("open");
        $(id).setAttribute("aria-hidden", "true");
    });

    $("scrim").classList.remove("show");
}

$("openEq").onclick = $("eqButton").onclick =
    () => showDrawer("eq");

$("openPlaylist").onclick = $("playlistButton").onclick = () => {
    renderPlaylist();
    showDrawer("playlist");
};

$("closeEq").onclick =
$("closePlaylist").onclick =
$("scrim").onclick = closeDrawers;

/* =========================
   MANAJEMEN PLAYLIST
========================= */

function renderPlaylistOptions() {
    const select = $("playlistSelect");
    const previous = selectedPlaylistId;

    select.innerHTML = "";

    const allOption = document.createElement("option");
    allOption.value = "all";
    allOption.textContent = "Semua Lagu";
    select.appendChild(allOption);

    playlists.forEach(playlist => {
        const option = document.createElement("option");
        option.value = playlist.id;
        option.textContent = playlist.name;
        select.appendChild(option);
    });

    const stillExists = previous === "all" ||
        playlists.some(p => p.id === previous);

    selectedPlaylistId = stillExists ? previous : "all";
    select.value = selectedPlaylistId;
}

async function createPlaylist() {
    const input = $("newPlaylistName");
    const name = input.value.trim();

    if (!name) {
        alert("Masukkan nama playlist terlebih dahulu.");
        input.focus();
        return;
    }

    const duplicate = playlists.some(
        p => p.name.toLowerCase() === name.toLowerCase()
    );

    if (duplicate) {
        alert("Nama playlist tersebut sudah digunakan.");
        return;
    }

    const playlist = {
        id: "playlist-" + Date.now() + "-" +
            Math.random().toString(36).slice(2, 8),
        name,
        trackIds: []
    };

    try {
        await dbPlaylistSave(playlist);

        playlists.push(playlist);
        selectedPlaylistId = playlist.id;

        input.value = "";

        renderPlaylistOptions();
        renderPlaylist();

    } catch (e) {
        console.error(e);
        alert("Playlist gagal disimpan.");
    }
}

$("createPlaylist").onclick = createPlaylist;

$("playlistSelect").onchange = () => {
    selectedPlaylistId = $("playlistSelect").value;
    renderPlaylist();
};

async function addTrackToPlaylist(track) {
    const playlist = playlists.find(
        p => p.id === selectedPlaylistId
    );

    if (!playlist) {
        alert("Pilih atau buat playlist terlebih dahulu.");
        return;
    }

    const key = trackKey(track);

    if (!key) {
        alert("Lagu ini tidak memiliki identitas yang valid.");
        return;
    }

    if (playlist.trackIds.includes(key)) {
        alert("Lagu sudah ada di playlist " + playlist.name);
        return;
    }

    playlist.trackIds.push(key);

    try {
        await dbPlaylistSave(playlist);
        renderPlaylist();

    } catch (e) {
        playlist.trackIds.pop();
        console.error(e);
        alert("Gagal menyimpan lagu ke playlist.");
    }
}

$("addCurrentToPlaylist").onclick = () => {
    const track = tracks[currentIndex];

    if (!track) {
        alert("Belum ada lagu yang sedang dipilih.");
        return;
    }

    addTrackToPlaylist(track);
};

/* =========================
   RENDER DAFTAR LAGU
========================= */

function renderPlaylist() {
    renderPlaylistOptions();

    const host = $("playlist");
    const list = visibleTracks();

    host.innerHTML = "";

    $("playlistCount").textContent =
        selectedPlaylistId === "all"
            ? `Semua Lagu (${tracks.length})`
            : `${playlists.find(p => p.id === selectedPlaylistId)?.name || "Playlist"} (${list.length})`;

    if (!list.length) {
        host.innerHTML =
            '<div class="empty">Belum ada lagu di daftar ini.</div>';
        return;
    }

    list.forEach(track => {
        const i = tracks.indexOf(track);

        const row = document.createElement("div");

        row.className = "track" +
            (i === currentIndex ? " current" : "");

        const img = document.createElement("img");
        img.src = track.coverUrl || "cover.jpg";
        img.alt = "";

        const info = document.createElement("div");
        info.className = "track-info";

        const name = document.createElement("strong");
        name.textContent = track.title || "Audio";

        const artist = document.createElement("small");
        artist.textContent = track.artist || "Audio lokal";

        info.append(name, artist);

        const play = document.createElement("button");
        play.className = "track-play";
        play.textContent = "▶";
        play.title = "Putar";
        play.onclick = () => playTrack(i);

        const add = document.createElement("button");
        add.className = "track-add";
        add.textContent = "+";
        add.title = "Tambahkan ke playlist yang dipilih";
        add.onclick = () => addTrackToPlaylist(track);

        const del = document.createElement("button");
        del.className = "track-delete";
        del.textContent = "×";
        del.title = "Hapus lagu";

        del.onclick = async () => {
            if (selectedPlaylistId !== "all") {
                const playlist = playlists.find(
                    p => p.id === selectedPlaylistId
                );

                if (playlist) {
                    playlist.trackIds =
                        playlist.trackIds.filter(
                            key => key !== trackKey(track)
                        );

                    await dbPlaylistSave(playlist);
                }

                renderPlaylist();
                return;
            }

            if (!confirm("Hapus lagu ini dari koleksi AIRA MP3?")) {
                return;
            }

            if (i === currentIndex) {
                stopNativePlayer();
                audio.pause();
                audio.removeAttribute("src");
                currentIndex = -1;
                updateNowPlaying();
            }

            if (track.id != null) {
                await dbDelete(track.id);
            }

            if (track.url) URL.revokeObjectURL(track.url);

            const key = trackKey(track);

            playlists.forEach(async playlist => {
                playlist.trackIds =
                    playlist.trackIds.filter(k => k !== key);

                await dbPlaylistSave(playlist);
            });

            tracks.splice(i, 1);

            if (currentIndex > i) currentIndex--;

            renderPlaylist();
        };

        row.append(img, info, play, add, del);
        host.append(row);
    });
}

/* =========================
   INFORMASI LAGU
========================= */

function updateNowPlaying() {
    const track = tracks[currentIndex];

    $("title").textContent =
        track?.title || "Selamat Datang di AIRA MP3";

    $("artist").textContent =
        track?.artist || "Pilih lagu dari playlist";

    $("art").src = track?.coverUrl || "cover.jpg";

    renderPlaylist();
}

/* =========================
   ANTREAN ANDROID
========================= */

function buildNativeQueue(selectedTrack) {
    let queue = visibleTracks().filter(isAndroidTrack);

    queue = queue.filter(track => track !== selectedTrack);

    if (shuffleOn && queue.length > 1) {
        for (let i = queue.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [queue[i], queue[j]] = [queue[j], queue[i]];
        }
    }

    // Lagu yang dipilih selalu berada di urutan pertama.
    queue.unshift(selectedTrack);

    nativeQueueTracks = queue;

    return queue;
}

/* =========================
   PUTAR LAGU
========================= */

async function playTrack(i) {
    if (i < 0 || i >= tracks.length) return;

    currentIndex = i;

    const track = tracks[i];

    updateNowPlaying();
    closeDrawers();

    if (isAndroidTrack(track)) {
        const bridge = androidBridge();

        if (bridge && typeof bridge.playQueue === "function") {
            try {
                audio.pause();

                const queue = buildNativeQueue(track);

                const data = queue.map(item => ({
                    uri: item.androidUri,
                    title: item.title || "Audio",
                    artist: item.artist || "Audio perangkat"
                }));

                bridge.playQueue(JSON.stringify(data), 0);

                if (typeof bridge.setRepeatMode === "function") {
                    bridge.setRepeatMode(repeatMode);
                }

                nativePlaying = true;
                $("playPause").textContent = "Ⅱ";

            } catch (e) {
                console.error("Pemutar Android gagal:", e);
                nativePlaying = false;
                $("playPause").textContent = "▶";
            }

            return;
        }

        console.warn("AndroidAudio belum tersedia.");

        if (track.streamUrl) {
            stopNativePlayer();
            audio.src = track.streamUrl;

            try {
                await audio.play();
            } catch (e) {
                console.warn("Pemutaran WebView gagal:", e);
            }
        }

        return;
    }

    stopNativePlayer();

    audio.src = track.url || track.streamUrl || "";

    try {
        await audio.play();
    } catch (e) {
        console.warn("Pemutaran gagal:", e);
    }
}

/* =========================
   PLAY / PAUSE
========================= */

function playPause() {
    const track = tracks[currentIndex];
    const bridge = androidBridge();

    if (isAndroidTrack(track) && bridge) {
        if (nativePlaying) {
            if (typeof bridge.pauseAudio === "function") {
                bridge.pauseAudio();
            }

            nativePlaying = false;
            $("playPause").textContent = "▶";

        } else {
            if (typeof bridge.resumeAudio === "function") {
                bridge.resumeAudio();
            }

            nativePlaying = true;
            $("playPause").textContent = "Ⅱ";
        }

        return;
    }

    if (!audio.src) {
        const list = visibleTracks();

        if (list.length) {
            playTrack(tracks.indexOf(list[0]));
        }

        return;
    }

    if (audio.paused) {
        audio.play().catch(console.warn);
    } else {
        audio.pause();
    }
}

/* =========================
   STOP
========================= */

function stopAudio() {
    const track = tracks[currentIndex];
    const bridge = androidBridge();

    if (isAndroidTrack(track) && bridge) {
        if (typeof bridge.stopAudio === "function") {
            bridge.stopAudio();
        }

        nativePlaying = false;
        nativeQueueTracks = [];
        $("playPause").textContent = "▶";
        return;
    }

    audio.pause();
    audio.currentTime = 0;
}

/* =========================
   NEXT / PREVIOUS
========================= */

function nextTrack() {
    const list = visibleTracks();

    if (!list.length) return;

    const track = tracks[currentIndex];
    const bridge = androidBridge();

    if (isAndroidTrack(track) &&
        bridge &&
        nativeQueueTracks.length) {

        const position = nativeQueueTracks.indexOf(track);

        if (position >= 0 &&
            position + 1 < nativeQueueTracks.length) {

            const next = nativeQueueTracks[position + 1];

            currentIndex = tracks.indexOf(next);
            updateNowPlaying();

            if (typeof bridge.nextAudio === "function") {
                bridge.nextAudio();
            }

            nativePlaying = true;
            $("playPause").textContent = "Ⅱ";

        } else if (repeatMode === 2) {
            const first = nativeQueueTracks[0];

            currentIndex = tracks.indexOf(first);
            updateNowPlaying();

            if (typeof bridge.nextAudio === "function") {
                bridge.nextAudio();
            }

        }

        return;
    }

    let position = list.indexOf(track);
    let nextPosition;

    if (shuffleOn && list.length > 1) {
        do {
            nextPosition = Math.floor(Math.random() * list.length);
        } while (nextPosition === position);

    } else {
        nextPosition = position + 1;

        if (nextPosition >= list.length) {
            if (repeatMode === 2) {
                nextPosition = 0;
            } else {
                return;
            }
        }
    }

    playTrack(tracks.indexOf(list[nextPosition]));
}

function prevTrack() {
    const list = visibleTracks();

    if (!list.length) return;

    const track = tracks[currentIndex];
    const bridge = androidBridge();

    if (isAndroidTrack(track) &&
        bridge &&
        nativeQueueTracks.length) {

        const position = nativeQueueTracks.indexOf(track);

        if (position > 0) {
            currentIndex = tracks.indexOf(
                nativeQueueTracks[position - 1]
            );

        } else if (repeatMode === 2) {
            currentIndex = tracks.indexOf(
                nativeQueueTracks[nativeQueueTracks.length - 1]
            );
        }

        if (typeof bridge.previousAudio === "function") {
            bridge.previousAudio();
        }

        updateNowPlaying();
        nativePlaying = true;
        $("playPause").textContent = "Ⅱ";
        return;
    }

    if (audio.currentTime > 3) {
        audio.currentTime = 0;
        return;
    }

    let position = list.indexOf(track);
    let previousPosition = position - 1;

    if (previousPosition < 0) {
        previousPosition = repeatMode === 2
            ? list.length - 1
            : 0;
    }

    playTrack(tracks.indexOf(list[previousPosition]));
}

/* =========================
   TOMBOL PEMUTAR
========================= */

$("playPause").onclick = playPause;
$("stop").onclick = stopAudio;
$("next").onclick = nextTrack;
$("prev").onclick = prevTrack;

$("shuffle").onclick = () => {
    shuffleOn = !shuffleOn;
    $("shuffle").classList.toggle("active", shuffleOn);
};

$("repeat").onclick = () => {
    setRepeatMode(repeatMode + 1);
};

/* =========================
   AUDIO EVENTS
========================= */

audio.onplay = () => {
    $("playPause").textContent = "Ⅱ";
};

audio.onpause = () => {
    if (!nativePlaying) {
        $("playPause").textContent = "▶";
    }
};

audio.ontimeupdate = () => {
    $("currentTime").textContent = fmt(audio.currentTime);
    $("duration").textContent = fmt(audio.duration);

    if (Number.isFinite(audio.duration)) {
        $("seek").value =
            audio.currentTime / audio.duration * 100;
    }
};

audio.onloadedmetadata = () => {
    $("duration").textContent = fmt(audio.duration);
};

audio.onended = () => {
    if (repeatMode === 1) {
        audio.currentTime = 0;
        audio.play().catch(console.warn);
    } else {
        nextTrack();
    }
};

$("seek").oninput = () => {
    if (Number.isFinite(audio.duration)) {
        audio.currentTime =
            Number($("seek").value) / 100 * audio.duration;
    }
};

$("volume").oninput = () => {
    audio.volume = Number($("volume").value);

    $("volumeValue").textContent =
        Math.round(audio.volume * 100) + "%";
};

audio.volume = 1;

/* =========================
   TAMBAH FILE AUDIO
========================= */

async function addFile(file) {
    if (!file || !file.type.startsWith("audio/")) return;

    const url = URL.createObjectURL(file);

    const record = {
        title: file.name.replace(/\.[^.]+$/, ""),
        artist: "Audio lokal",
        blob: file
    };

    try {
        record.id = await dbAdd(record);
        record.url = url;
        tracks.push(record);

    } catch (e) {
        console.error(e);
        URL.revokeObjectURL(url);
        alert("Gagal menyimpan file audio.");
    }
}

$("manualAdd").onclick = () => $("fileInput").click();
$("folderAdd").onclick = () => $("folderInput").click();

$("fileInput").onchange = async e => {
    for (const file of e.target.files) {
        await addFile(file);
    }

    e.target.value = "";
    renderPlaylist();
};

$("folderInput").onchange = async e => {
    for (const file of e.target.files) {
        await addFile(file);
    }

    e.target.value = "";
    renderPlaylist();
};

/* =========================
   HAPUS SEMUA LAGU
========================= */

$("clearPlaylist").onclick = async () => {
    if (!confirm(
        "Hapus semua lagu dari koleksi AIRA MP3? Nama playlist akan tetap disimpan."
    )) return;

    stopNativePlayer();

    tracks.forEach(track => {
        if (track.url) URL.revokeObjectURL(track.url);
    });

    await dbClear();

    tracks = [];
    currentIndex = -1;

    // Nama playlist tetap ada, tetapi isi lagu dikosongkan.
    for (const playlist of playlists) {
        playlist.trackIds = [];
        await dbPlaylistSave(playlist);
    }

    audio.pause();
    audio.removeAttribute("src");

    updateNowPlaying();
};

/* =========================
   SCAN AUDIO ANDROID
========================= */

$("scanAudio").onclick = () => {
    const bridge = androidBridge();

    if (bridge && typeof bridge.scanAudio === "function") {
        bridge.scanAudio();
    } else {
        alert(
            "Scan Audio tersedia saat AIRA MP3 dijalankan melalui aplikasi Android."
        );
    }
};

window.onAndroidAudioScan = async payload => {
    try {
        const list = typeof payload === "string"
            ? JSON.parse(payload)
            : payload;

        const items = Array.isArray(list)
            ? list
            : (list?.tracks || []);

        let added = 0;

        for (const item of items) {
            const uri = item.uri || item.androidUri;

            if (!uri) continue;

            const exists = tracks.some(track =>
                track.androidUri === uri
            );

            if (exists) continue;

            tracks.push({
                title: item.title || "Audio",
                artist: item.artist || "Audio perangkat",
                album: item.album || "",
                duration: item.duration || 0,
                androidUri: uri,
                streamUrl: item.streamUrl || ""
            });

            added++;
        }

        renderPlaylist();

        if (added > 0) {
            console.log(added + " lagu ditemukan.");
        }

    } catch (e) {
        console.error("Hasil scan tidak dapat dibaca", e);
    }
};

window.onAndroidAudioPermissionDenied = () => {
    alert("Izin membaca audio belum diberikan.");
};

/* =========================
   EQUALIZER
========================= */

function setupEQ() {
    const bands = [60, 230, 910, 3600, 14000];

    const types = [
        "lowshelf",
        "peaking",
        "peaking",
        "peaking",
        "highshelf"
    ];

    const values = [0, 0, 0, 0, 0];

    function apply() {
        if (filters.length) {
            filters.forEach((filter, i) => {
                filter.gain.value =
                    $("eqToggle").checked ? values[i] : 0;
            });
        }
    }

    async function ensure() {
        if (audioContext) return;

        const AC =
            window.AudioContext ||
            window.webkitAudioContext;

        if (!AC) return;

        audioContext = new AC();

        sourceNode =
            audioContext.createMediaElementSource(audio);

        let previous = sourceNode;

        filters = bands.map((frequency, i) => {
            const filter = audioContext.createBiquadFilter();

            filter.type = types[i];
            filter.frequency.value = frequency;

            previous.connect(filter);
            previous = filter;

            return filter;
        });

        previous.connect(audioContext.destination);
    }

    $("eqToggle").onchange = async () => {
        if ($("eqToggle").checked) {
            await ensure();

            if (audioContext?.state === "suspended") {
                await audioContext.resume();
            }
        }

        apply();
    };

    document.querySelectorAll("[data-band]").forEach(slider => {
        slider.oninput = () => {
            const i = Number(slider.dataset.band);

            values[i] = Number(slider.value);

            $("eqValue" + i).textContent =
                values[i] + " dB";

            apply();
        };
    });

    $("eqReset").onclick = () => {
        values.fill(0);

        document.querySelectorAll("[data-band]").forEach((slider, i) => {
            slider.value = 0;
            $("eqValue" + i).textContent = "0 dB";
        });

        $("eqToggle").checked = false;
        apply();

        document.querySelectorAll("[data-preset]").forEach(button => {
            button.classList.remove("selected");
        });

        document.querySelector('[data-preset="normal"]')
            .classList.add("selected");
    };

    const presets = {
        normal: [0, 0, 0, 0, 0],
        vocal: [-2, 2, 4, 3, -1],
        pop: [2, 1, 0, 2, 2],
        rock: [4, 2, -1, 2, 4],
        bass: [7, 4, 0, -1, -2],
        classical: [0, 1, 0, 2, 3]
    };

    document.querySelectorAll("[data-preset]").forEach(button => {
        button.onclick = () => {
            const valuesForPreset = presets[button.dataset.preset];

            valuesForPreset.forEach((value, i) => {
                values[i] = value;

                const slider =
                    document.querySelector(`[data-band="${i}"]`);

                slider.value = value;
                $("eqValue" + i).textContent = value + " dB";
            });

            $("eqToggle").checked = true;

            ensure().then(() => {
                if (audioContext?.state === "suspended") {
                    audioContext.resume();
                }

                apply();
            });

            document.querySelectorAll("[data-preset]").forEach(item => {
                item.classList.toggle("selected", item === button);
            });
        };
    });
}

setupEQ();

/* =========================
   LOAD DATA DAN SERVICE WORKER
========================= */

(async () => {
    try {
        const savedTracks = await dbAll();

        for (const track of savedTracks) {
            if (track.blob) {
                track.url = URL.createObjectURL(track.blob);
            }

            tracks.push(track);
        }

        playlists = await dbPlaylistAll();

        playlists.forEach(playlist => {
            if (!Array.isArray(playlist.trackIds)) {
                playlist.trackIds = [];
            }
        });

    } catch (e) {
        console.warn(
            "Penyimpanan lokal tidak tersedia",
            e
        );
    }

    setRepeatMode(0);
    renderPlaylistOptions();
    renderPlaylist();
    updateNowPlaying();

    if ("serviceWorker" in navigator) {
        navigator.serviceWorker
            .register("./sw.js")
            .catch(error => {
                console.warn("Service Worker gagal:", error);
            });
    }
})();

})();
