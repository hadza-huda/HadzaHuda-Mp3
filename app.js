(() => {
"use strict";

const $ = id => document.getElementById(id);
const audio = $("audio");

let tracks = [];
let currentIndex = -1;
let shuffleOn = false;
let repeatOn = false;
let nativePlaying = false;
let nativeQueueTracks = [];

let audioContext = null;
let filters = [];
let sourceNode = null;

const DB_NAME = "aira-mp3-db";
const STORE = "tracks";

/* =================================
   ANDROID BRIDGE
================================= */

function androidBridge() {
    return window.AndroidAudio || window.AndroidAudioBridge || null;
}

function isAndroidTrack(track) {
    return !!(track && track.androidUri);
}

function stopNativePlayer() {
    const bridge = androidBridge();

    if (nativePlaying && bridge && typeof bridge.stopAudio === "function") {
        bridge.stopAudio();
    }

    nativePlaying = false;
    nativeQueueTracks = [];
}

/* =================================
   DATABASE
================================= */

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);

        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains(STORE)) {
                req.result.createObjectStore(STORE, {
                    keyPath: "id",
                    autoIncrement: true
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
        const r = db.transaction(STORE)
            .objectStore(STORE)
            .getAll();

        r.onsuccess = () => resolve(r.result || []);
        r.onerror = () => reject(r.error);
    });
}

async function dbAdd(record) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const r = db.transaction(STORE, "readwrite")
            .objectStore(STORE)
            .add(record);

        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
    });
}

async function dbDelete(id) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const r = db.transaction(STORE, "readwrite")
            .objectStore(STORE)
            .delete(id);

        r.onsuccess = resolve;
        r.onerror = () => reject(r.error);
    });
}

async function dbClear() {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const r = db.transaction(STORE, "readwrite")
            .objectStore(STORE)
            .clear();

        r.onsuccess = resolve;
        r.onerror = () => reject(r.error);
    });
}

/* =================================
   FORMAT WAKTU
================================= */

function fmt(sec) {
    if (!Number.isFinite(sec)) return "00:00";

    return `${Math.floor(sec / 60)
        .toString()
        .padStart(2, "0")}:${Math.floor(sec % 60)
        .toString()
        .padStart(2, "0")}`;
}

/* =================================
   DRAWER
================================= */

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

/* =================================
   PLAYLIST
================================= */

function renderPlaylist() {
    const host = $("playlist");
    host.innerHTML = "";

    $("playlistCount").textContent =
        `Daftar Lagu (${tracks.length})`;

    if (!tracks.length) {
        host.innerHTML =
            '<div class="empty">Belum ada lagu. Tambahkan audio atau scan perangkat.</div>';
        return;
    }

    tracks.forEach((t, i) => {
        const row = document.createElement("div");

        row.className = "track" +
            (i === currentIndex ? " current" : "");

        const img = document.createElement("img");
        img.src = t.coverUrl || "cover.jpg";
        img.alt = "";

        const info = document.createElement("div");
        info.className = "track-info";

        const name = document.createElement("strong");
        name.textContent = t.title || "Audio";

        const artist = document.createElement("small");
        artist.textContent = t.artist || "Audio lokal";

        info.append(name, artist);

        const play = document.createElement("button");
        play.className = "track-play";
        play.textContent = "▶";
        play.title = "Putar";
        play.onclick = () => playTrack(i);

        const del = document.createElement("button");
        del.className = "track-delete";
        del.textContent = "×";
        del.title = "Hapus dari daftar";

        del.onclick = async () => {
            if (i === currentIndex) {
                stopNativePlayer();
                audio.pause();
                audio.removeAttribute("src");
                currentIndex = -1;
                updateNowPlaying();
            }

            if (t.id != null) {
                await dbDelete(t.id);
            }

            if (t.url) {
                URL.revokeObjectURL(t.url);
            }

            tracks.splice(i, 1);

            if (currentIndex > i) {
                currentIndex--;
            }

            renderPlaylist();
        };

        row.append(img, info, play, del);
        host.append(row);
    });
}

/* =================================
   INFORMASI LAGU
================================= */

function updateNowPlaying() {
    const t = tracks[currentIndex];

    $("title").textContent =
        t?.title || "Selamat Datang di AIRA MP3";

    $("artist").textContent =
        t?.artist || "Pilih lagu dari playlist";

    $("art").src = t?.coverUrl || "cover.jpg";

    renderPlaylist();
}

/* =================================
   ANTREAN ANDROID
================================= */

function buildNativeQueue(selectedTrack) {
    let queue = tracks.filter(isAndroidTrack);

    if (shuffleOn && queue.length > 1) {
        queue = queue.filter(t => t !== selectedTrack);

        for (let i = queue.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [queue[i], queue[j]] = [queue[j], queue[i]];
        }

        queue.unshift(selectedTrack);
    }

    nativeQueueTracks = queue;

    return queue;
}

/* =================================
   PUTAR LAGU
================================= */

async function playTrack(i) {
    if (i < 0 || i >= tracks.length) return;

    currentIndex = i;

    const t = tracks[i];

    updateNowPlaying();
    closeDrawers();

    if (isAndroidTrack(t)) {
        const bridge = androidBridge();

        if (bridge && typeof bridge.playQueue === "function") {
            try {
                audio.pause();

                const queue = buildNativeQueue(t);

                const data = queue.map(item => ({
                    uri: item.androidUri,
                    title: item.title || "Audio",
                    artist: item.artist || "Audio perangkat"
                }));

                bridge.playQueue(JSON.stringify(data), 0);

                nativePlaying = true;
                $("playPause").textContent = "Ⅱ";

            } catch (e) {
                console.error("Pemutar Android gagal:", e);
            }

            return;
        }

        console.warn("AndroidAudio belum tersedia.");

        if (t.streamUrl) {
            audio.src = t.streamUrl;

            try {
                await audio.play();
            } catch (e) {
                console.warn("Pemutaran WebView gagal:", e);
            }
        }

        return;
    }

    stopNativePlayer();

    audio.src = t.url || t.streamUrl || t.androidUri;

    try {
        await audio.play();
    } catch (e) {
        console.warn("Pemutaran gagal:", e);
    }
}

/* =================================
   PLAY / PAUSE
================================= */

function playPause() {
    const t = tracks[currentIndex];
    const bridge = androidBridge();

    if (isAndroidTrack(t) && bridge) {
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
        if (tracks.length) {
            playTrack(0);
        }
        return;
    }

    if (audio.paused) {
        audio.play().catch(console.warn);
    } else {
        audio.pause();
    }
}

/* =================================
   STOP
================================= */

function stopAudio() {
    const t = tracks[currentIndex];
    const bridge = androidBridge();

    if (isAndroidTrack(t) && bridge) {
        if (typeof bridge.stopAudio === "function") {
            bridge.stopAudio();
        }

        nativePlaying = false;
        $("playPause").textContent = "▶";
        return;
    }

    audio.pause();
    audio.currentTime = 0;
}

/* =================================
   NEXT / PREVIOUS
================================= */

function nextTrack() {
    if (!tracks.length) return;

    const t = tracks[currentIndex];
    const bridge = androidBridge();

    if (isAndroidTrack(t) && bridge && nativeQueueTracks.length) {
        const position = nativeQueueTracks.indexOf(t);
        const nextPosition = position + 1;

        if (nextPosition < nativeQueueTracks.length) {
            const next = nativeQueueTracks[nextPosition];
            currentIndex = tracks.indexOf(next);
            updateNowPlaying();

            if (typeof bridge.nextAudio === "function") {
                bridge.nextAudio();
            }

            nativePlaying = true;
            $("playPause").textContent = "Ⅱ";
        }

        return;
    }

    let n;

    if (shuffleOn && tracks.length > 1) {
        do {
            n = Math.floor(Math.random() * tracks.length);
        } while (n === currentIndex);
    } else {
        n = (currentIndex + 1) % tracks.length;
    }

    playTrack(n);
}

function prevTrack() {
    if (!tracks.length) return;

    const t = tracks[currentIndex];
    const bridge = androidBridge();

    if (isAndroidTrack(t) && bridge && nativeQueueTracks.length) {
        const position = nativeQueueTracks.indexOf(t);

        if (position > 0) {
            const previous = nativeQueueTracks[position - 1];
            currentIndex = tracks.indexOf(previous);

            if (typeof bridge.previousAudio === "function") {
                bridge.previousAudio();
            }
        } else if (typeof bridge.previousAudio === "function") {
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

    playTrack((currentIndex - 1 + tracks.length) % tracks.length);
}

/* =================================
   TOMBOL PEMUTAR
================================= */

$("playPause").onclick = playPause;
$("stop").onclick = stopAudio;
$("next").onclick = nextTrack;
$("prev").onclick = prevTrack;

$("shuffle").onclick = () => {
    shuffleOn = !shuffleOn;
    $("shuffle").classList.toggle("active", shuffleOn);
};

$("repeat").onclick = () => {
    repeatOn = !repeatOn;
    $("repeat").classList.toggle("active", repeatOn);
};

/* =================================
   AUDIO EVENTS
================================= */

audio.onplay = () => {
    $("playPause").textContent = "Ⅱ";
};

audio.onpause = () => {
    $("playPause").textContent = "▶";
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
    if (repeatOn) {
        audio.currentTime = 0;
        audio.play();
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

/* =================================
   TAMBAH FILE AUDIO
================================= */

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
    }
}

$("manualAdd").onclick = () => $("fileInput").click();
$("folderAdd").onclick = () => $("folderInput").click();

$("fileInput").onchange = async e => {
    for (const f of e.target.files) {
        await addFile(f);
    }

    e.target.value = "";
    renderPlaylist();
};

$("folderInput").onchange = async e => {
    for (const f of e.target.files) {
        await addFile(f);
    }

    e.target.value = "";
    renderPlaylist();
};

/* =================================
   HAPUS SEMUA LAGU
================================= */

$("clearPlaylist").onclick = async () => {
    if (!confirm("Hapus semua lagu dari playlist?")) return;

    stopNativePlayer();

    tracks.forEach(t => {
        if (t.url) URL.revokeObjectURL(t.url);
    });

    await dbClear();

    tracks = [];
    currentIndex = -1;

    audio.pause();
    audio.removeAttribute("src");

    updateNowPlaying();
};

/* =================================
   SCAN AUDIO ANDROID
================================= */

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

        for (const item of items) {
            const uri = item.uri || item.androidUri;

            if (!uri) continue;

            const exists = tracks.some(t =>
                t.androidUri === uri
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
        }

        renderPlaylist();

    } catch (e) {
        console.error("Hasil scan tidak dapat dibaca", e);
    }
};

window.onAndroidAudioPermissionDenied = () => {
    alert("Izin membaca audio belum diberikan.");
};

/* =================================
   EQUALIZER
================================= */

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
            filters.forEach((f, i) => {
                f.gain.value =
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

        filters = bands.map((freq, i) => {
            const f = audioContext.createBiquadFilter();

            f.type = types[i];
            f.frequency.value = freq;

            previous.connect(f);
            previous = f;

            return f;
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

        document.querySelectorAll("[data-band]").forEach((s, i) => {
            s.value = 0;
            $("eqValue" + i).textContent = "0 dB";
        });

        $("eqToggle").checked = false;
        apply();

        document.querySelectorAll("[data-preset]").forEach(b => {
            b.classList.remove("selected");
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

    document.querySelectorAll("[data-preset]").forEach(btn => {
        btn.onclick = () => {
            const v = presets[btn.dataset.preset];

            v.forEach((x, i) => {
                values[i] = x;

                const s =
                    document.querySelector(`[data-band="${i}"]`);

                s.value = x;
                $("eqValue" + i).textContent = x + " dB";
            });

            $("eqToggle").checked = true;

            ensure().then(() => {
                if (audioContext?.state === "suspended") {
                    audioContext.resume();
                }

                apply();
            });

            document.querySelectorAll("[data-preset]").forEach(b => {
                b.classList.toggle("selected", b === btn);
            });
        };
    });
}

setupEQ();

/* =================================
   LOAD DATABASE DAN SERVICE WORKER
================================= */

(async () => {
    try {
        const saved = await dbAll();

        for (const t of saved) {
            t.url = URL.createObjectURL(t.blob);
            tracks.push(t);
        }

    } catch (e) {
        console.warn(
            "Penyimpanan lokal tidak tersedia",
            e
        );
    }

    renderPlaylist();
    updateNowPlaying();

    if ("serviceWorker" in navigator) {
        navigator.serviceWorker
            .register("./service-worker.js")
            .catch(() => {});
    }
})();

})();
