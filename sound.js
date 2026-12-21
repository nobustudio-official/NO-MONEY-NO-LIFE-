// =========================
// BGM
// =========================

// 基本音量
const BGM_VOLUME = 0.10;
let currentBGMVolume = BGM_VOLUME;
const SE_VOLUME = 0.50;
const bgmStates = new Map();

function createBGM(path, { immediate = false } = {}) {
    const audio = new Audio();
    audio.preload = "none";
    audio.src = path;
    bgmStates.set(audio, { gain: null, enabled: false, version: 0, level: BGM_VOLUME, onStarted: null, immediate });
    audio.addEventListener?.('pause', () => {
        if (requestedBGM === audio && bgmStates.get(audio).enabled) requestBGMRecovery();
    });
    return audio;
}

//冒険
const adventureBGM =
    createBGM("BGM/冒険.mp3");

let bgmAudioContext = null;

let adventureBGMGain = null;
let townBGMGain = null;
let dividendBGMGain = null;
let dividendBGMFadeMultiplier = 1;
let grasslandBGMGain = null;
let desertBGMGain = null;
let volcanoBGMGain = null;
let forestBGMGain = null;
let snowBGMGain = null;
let ancientRuinsBGMGain = null;
let undergroundBGMGain = null;
let bossVictoryBGMGain = null;
let bossBattleBGMGain = null;
let maouFastBGMGain = null;
let maouFinalBGMGain = null;
let maouEndBGMGain = null;

let pendingBGMPlayback = null;
let bgmRecoveryQueued = false, bgmAutoResume = null;
const BGM_SWITCH_FADE_MS = 500;
let requestedBGM = null, bgmSwitch = null, bgmSwitchVersion = 0;
let applyBGMSwitchMix = null;

function cancelBGMSwitch() {
    bgmAutoResume = null;
    bgmSwitchVersion++;
    bgmSwitch?.cleanup?.();
    bgmSwitch = null;
    applyBGMSwitchMix = null;
}

// Never seek an incoming track over the outgoing one. The separate victory
// element can buffer silently during combat but does not play until defeat.
// Pause the outgoing song before preparing the destination at zero.
// This queue owns audio only; callers never wait for it to advance the game.
function requestBGMSwitch(audio, { gainNode = null, gainSetter, areaKey = null, resume = false, startAt = null, duration } = {}) {
    resumeBGMContext();
    const state = bgmStates.get(audio);
    const fadeDuration = duration ?? (state.immediate ? 0 : BGM_SWITCH_FADE_MS);
    if (requestedBGM === audio && (bgmSwitch || state.enabled && (!audio.paused || state.bufferSource || pendingBGMPlayback?.audio === audio))) {
        bgmSwitch?.advance?.();
        return;
    }
    const previous = bgmSwitch;
    cancelBGMSwitch();
    if (previous?.phase === 'preparing' && previous.audio !== audio) pauseBGM(previous.audio);
    requestedBGM = audio;
    requestedAreaBGMKey = areaKey;
    // Returning to the still-playing outgoing track cancels the queued change.
    if (state.enabled && (!audio.paused || state.bufferSource)) {
        for (const track of bgmStates.keys()) if (track !== audio) pauseBGM(track);
        setBGMLevel(audio, currentBGMVolume * (audio === dividendBGM ? dividendBGMFadeMultiplier : 1));
        return;
    }
    const version = bgmSwitchVersion;
    const change = bgmSwitch = { audio, phase:'fading', cleanup:null };
    const current = () => bgmSwitch === change && version === bgmSwitchVersion;
    const outgoing = [...bgmStates].filter(([track, entry]) => track !== audio && entry.enabled && (!track.paused || entry.bufferSource));
    // Cancel unresolved play requests, too: they must not revive behind the new song.
    for (const [track, entry] of bgmStates) if (track !== audio && !outgoing.some(([playing]) => playing === track) && entry.enabled) pauseBGM(track);
    const weights = new Map(outgoing.map(([track, entry]) => {
        const base = currentBGMVolume * (track === dividendBGM ? dividendBGMFadeMultiplier : 1);
        return [track, base > 0 ? entry.level / base : 0];
    }));
    let progress = 0;
    applyBGMSwitchMix = () => {
        const eased = progress * progress * (3 - 2 * progress);
        for (const [track] of outgoing) setBGMLevel(track, currentBGMVolume *
            (track === dividendBGM ? dividendBGMFadeMultiplier : 1) * weights.get(track) * (1 - eased));
    };
    function beginIncoming() {
        if (!current()) return;
        for (const [track] of outgoing) pauseBGM(track);
        applyBGMSwitchMix = null;
        change.phase = 'preparing';
        // Gate both native output and Web Audio BEFORE load(), seeking or play().
        // Only reuse a fresh, paused head prepared for this fight. A previously
        // played song still needs a decoder reset (especially on Safari).
        let startPosition = resume ? audio.currentTime : 0;
        audio.muted = true;
        silenceBGM(audio);
        audio.pause();
        const gain = setupBGMGain(audio, gainNode);
        if (gain) { gainSetter?.(gain); gain.gain.value = 0; audio.volume = 1; }
        setBGMLevel(audio, 0);
        let cued = false, headReady = false, playbackReady = false;
        const ready = event => {
            if (!current()) return;
            const metadataReady = typeof audio.readyState !== 'number' || audio.readyState >= 1;
            if (metadataReady && !cued) {
                try {
                    if (startAt) {
                        const position = Number(startAt(audio));
                        startPosition = Number.isFinite(position) ? Math.max(0, position) : 0;
                    }
                    // Metadata can precede seekable data. A nonzero ending timeline seek
                    // would otherwise be clamped to zero while appearing to succeed.
                    const ranges = audio.seekable;
                    const canSeek = !startAt || startPosition === 0 || !ranges || Array.from({length:ranges.length}, (_,i) => i)
                        .some(i => startPosition >= ranges.start(i) && startPosition <= ranges.end(i));
                    if (canSeek) {
                        // A boss track already at zero can use the initial buffer
                        // without triggering a second media seek.
                        if (!state.immediate || startPosition !== 0 || audio.currentTime !== 0) audio.currentTime = startPosition;
                        cued = true;
                    }
                } catch { return; }
            }
            // Latch seek completion. Playback naturally advances beyond zero;
            // a delayed playing notification must not keep the song silent.
            if (cued && !audio.seeking && (event?.type === 'seeked' || Math.abs(audio.currentTime - startPosition) < .25)) headReady = true;
            if (event?.type === 'playing') playbackReady = true;
            if (!headReady || !state.enabled || !playbackReady || audio.paused || audio.seeking
                || (typeof audio.readyState === 'number' && audio.readyState < 2)) return;
            change.cleanup();
            bgmSwitch = null;
            activeAreaBGMKey = areaKey;
            // With Web Audio the native element is already unmuted before
            // play(); only the zero-gain output gate is opened here.
            audio.muted = false;
            setBGMLevel(audio, currentBGMVolume * (audio === dividendBGM ? dividendBGMFadeMultiplier : 1));
        };
        const onStarted = () => { playbackReady = true; ready(); };
        const events = ['loadedmetadata', 'loadeddata', 'seeked', 'canplay', 'canplaythrough', 'progress', 'durationchange', 'playing', 'timeupdate'];
        change.cleanup = () => {
            events.forEach(type => audio.removeEventListener?.(type, ready));
            if (state.onStarted === onStarted) state.onStarted = null;
        };
        change.advance = () => ready();
        state.onStarted = onStarted;
        events.forEach(type => audio.addEventListener?.(type, ready));
        const usePreparedHead = state.preparedHead && !resume && !startAt
            && !audio.error && !audio.seeking && audio.currentTime === 0
            && (audio.readyState >= 2 || audio.networkState === 2);
        state.preparedHead = false;
        audio.preload = 'auto';
        if (!usePreparedHead) audio.load?.();
        ready();
        // Mobile preload may stop at metadata (or not start at all). A silent
        // play request drives loading and is immediately eligible for the
        // existing gesture retry path if autoplay permission is rejected.
        if (!cued && (!state.immediate || startPosition !== 0 || audio.currentTime !== 0)) { try { audio.currentTime = startPosition; } catch {} }
        playBGM(audio);
    }
    const startedAt = performance.now();
    const tick = now => {
        if (!current()) return;
        progress = Math.min(1, (now - startedAt) / fadeDuration);
        applyBGMSwitchMix();
        if (progress < 1) requestAnimationFrame(tick);
        else beginIncoming();
    };
    if (fadeDuration > 0 && outgoing.some(([track, entry]) => entry.level > 0 && weights.get(track) > 0)) requestAnimationFrame(tick);
    else beginIncoming();
}

function resumeBGMContext() {
    if (!bgmAudioContext || !["suspended", "interrupted"].includes(bgmAudioContext.state)) return;
    try {
        bgmAudioContext.resume().catch(error => console.warn("【BGM】音声処理を再開できません:", error));
    } catch (error) {
        console.warn("【BGM】音声処理を再開できません:", error);
    }
}

// CPU turns can run without a new gesture or an SE ending for several seconds.
// Retry only rejected victory requests, never a play() that is still pending.
const victoryRetryDelays = [100, 200, 400, 800];
function retryVictoryAfterFailure(request, error) {
    if (request.audio !== bossVictoryBGM || requestedBGM !== bossVictoryBGM || document.hidden) return;
    const attempt = request.failures = (request.failures || 0) + 1;
    if (error?.name === 'NotAllowedError' && attempt >= 3 && !request.fallback) {
        playVictoryInContext(request);
    }
    if (attempt > victoryRetryDelays.length || !window.setTimeout) return;
    request.timer = window.setTimeout(() => {
        if (pendingBGMPlayback === request && !document.hidden) retryBGMPlayback();
    }, victoryRetryDelays[attempt - 1]);
}

// If Safari keeps declining the new media element, the already running game
// context can play this track. No second source is started after a scene change.
async function playVictoryInContext(request) {
    const audio = request.audio, state = bgmStates.get(audio);
    if (!state.gain || bgmAudioContext?.state !== 'running' || !window.fetch) return;
    const controller = request.fallback = new AbortController();
    try {
        const response = await window.fetch(audio.src, { signal: controller.signal, cache: 'force-cache' });
        if (!response.ok) return;
        const bytes = await response.arrayBuffer();
        if (pendingBGMPlayback !== request) return;
        // Downsample the long fallback only; keep the ordinary streaming path intact.
        const decoder = window.OfflineAudioContext ? new OfflineAudioContext(2, 1, 24000) : bgmAudioContext;
        const buffer = await decoder.decodeAudioData(bytes);
        if (pendingBGMPlayback !== request || request.inFlight || requestedBGM !== audio ||
            state.version !== request.version || document.hidden || !audio.paused) return;
        const source = bgmAudioContext.createBufferSource();
        source.buffer = buffer;
        source.loop = audio.loop;
        source.connect(state.gain);
        source.start(0, audio.currentTime || 0);
        state.bufferSource = source;
        clearPendingBGM();
        if (bgmSwitch?.audio === audio) {
            bgmSwitch.cleanup();
            bgmSwitch = null;
            activeAreaBGMKey = null;
        }
        setBGMLevel(audio, currentBGMVolume);
    } catch (error) {
        if (!controller.signal.aborted) console.warn('【BGM】凱旋曲の代替再生失敗:', error);
    }
}

function clearPendingBGM() {
    const request = pendingBGMPlayback;
    pendingBGMPlayback = null;
    if (request?.timer) window.clearTimeout(request.timer);
    request?.fallback?.abort();
}

function retryBGMPlayback() {
    // Both calls must happen within the gesture, without awaiting resume().
    resumeBGMContext();
    const request = pendingBGMPlayback;
    if (!request || request.inFlight) return;
    const state = bgmStates.get(request.audio);
    if (!state.enabled || state.version !== request.version) return;
    setBGMLevel(request.audio, state.level);
    if (request.timer) { window.clearTimeout(request.timer); request.timer = null; }
    request.inFlight = true;
    const failed = error => {
        if (pendingBGMPlayback !== request) return;
        request.inFlight = false;
        retryVictoryAfterFailure(request, error);
        console.warn("【BGM】再生失敗:", error);
    };
    try {
        Promise.resolve(request.audio.play()).then(() => {
            // A late completion must never revive a track that was stopped.
            if (!state.enabled) {
                silenceBGM(request.audio);
                request.audio.pause();
                return;
            }
            if (state.version !== request.version) return;
            setBGMLevel(request.audio, state.level);
            if (pendingBGMPlayback === request) clearPendingBGM();
            state.onStarted?.();
        }, failed);
    } catch (error) {
        failed(error);
    }
}

function playBGM(bgm) {
    const state = bgmStates.get(bgm);
    state.enabled = true;
    pendingBGMPlayback = { audio: bgm, inFlight: false, version: ++state.version };
    bgm.muted = !state.gain && bgmSwitch?.audio === bgm && bgmSwitch.phase === 'preparing';
    retryBGMPlayback();
}

function silenceBGM(bgm) {
    // Web playback keeps the media element stable and silences its GainNode.
    const gain = bgmStates.get(bgm).gain;
    if (gain) {
        gain.gain.cancelScheduledValues(0);
        gain.gain.value = 0;
    } else bgm.volume = 0;
}

function deactivateBGM(bgm) {
    const state = bgmStates.get(bgm);
    state.enabled = false;
    state.onStarted = null;
    state.version++;
    if (pendingBGMPlayback?.audio === bgm) clearPendingBGM();
    if (state.bufferSource) {
        state.bufferSource.stop();
        state.bufferSource.disconnect();
        state.bufferSource = null;
    }
    silenceBGM(bgm);
}

function pauseBGM(bgm) {
    if (bgmSwitch?.audio === bgm) cancelBGMSwitch();
    if (requestedBGM === bgm) { requestedBGM = null; requestedAreaBGMKey = null; }
    deactivateBGM(bgm);
    bgm.pause();
}

function setBGMLevel(bgm, volume) {
    const state = bgmStates.get(bgm);
    state.level = Math.max(0, Math.min(1, Number(volume) || 0));
    const preparing = bgmSwitch?.audio === bgm && bgmSwitch.phase === 'preparing';
    const level = state.enabled && !preparing ? state.level : 0;
    if (state.gain) {
        state.gain.gain.value = level;
    } else bgm.volume = level;
}

// Recovery is event-driven. Never restart intentionally stopped music or seek
// a playing song when SE overlap or the browser interrupts the audio device.
function requestBGMRecovery(reason) {
    if (reason === 'se-ended') bgmAutoResume = null;
    if (document.hidden || !requestedBGM || !bgmStates.get(requestedBGM)?.enabled || bgmRecoveryQueued
        || requestedBGM === dividendBGM && dividendBGMFadeMultiplier === 0) return;
    bgmRecoveryQueued = true;
    Promise.resolve().then(() => { bgmRecoveryQueued = false; recoverBGM(true); });
}
function recoverBGM(automatic = false) {
    if (document.hidden || requestedBGM === dividendBGM && dividendBGMFadeMultiplier === 0) return;
    if (automatic !== true) bgmAutoResume = null;
    bgmSwitch?.advance?.();
    const audio = requestedBGM, state = bgmStates.get(audio);
    if (state?.enabled && !state.bufferSource && audio.paused && !pendingBGMPlayback && (!bgmSwitch || bgmSwitch.phase === 'preparing')) {
        // Do not fight a browser that immediately pauses audio again. A new
        // SE-end signal or real user gesture permits the next attempt.
        if (automatic === true && bgmAutoResume?.audio === audio && Math.abs(audio.currentTime - bgmAutoResume.time) < .25) return;
        if (automatic === true) bgmAutoResume = {audio,time:audio.currentTime};
        // Keep currentTime and the decoder: this is a resume, not a song change.
        playBGM(audio);
    } else retryBGMPlayback();
}

for (const event of ["pointerdown", "touchend", "keydown"]) {
    // Listen before the CPU's input guard. This only recovers audio; the guard
    // still consumes the gesture before it can select a game action.
    const target = window.addEventListener ? window : document;
    target.addEventListener(event, recoverBGM, { capture: true, passive: true });
}
document.addEventListener("visibilitychange", recoverBGM);

adventureBGM.loop = true;
adventureBGM.volume = BGM_VOLUME;
adventureBGM.preload = "none";


// =========================
// BGM共通再生処理
// Web / スマホ対応
// =========================

function setupBGM(
    bgm,
    gainNode,
    gainSetter,
    options = {}
) {
    // Event music shares the decoder reset and silent seek gate with area music.
    // No caller needs to wait for audio preparation to advance the game.
    requestBGMSwitch(bgm, { gainNode, gainSetter, ...options });
}

// =========================
// BGM GainNode設定
// =========================

function setAdventureBGMGain(
    gain
) {

    adventureBGMGain =
        gain;

}


function setDividendBGMGain(gain) {
    dividendBGMGain = gain;
}

function startDividendBGM({ startAt = null } = {}) {
    dividendBGMFadeMultiplier = 1;
    // Ending entry may reuse the dividend song; align its timeline while output is still gated.
    if (startAt) pauseBGM(dividendBGM);
    setupBGM(dividendBGM, dividendBGMGain, setDividendBGMGain, { startAt });
    return dividendBGM;
}

function setDividendBGMFade(multiplier) {
    dividendBGMFadeMultiplier = Math.max(0, Math.min(1, Number(multiplier) || 0));
    setBGMLevel(dividendBGM, currentBGMVolume * dividendBGMFadeMultiplier);
    applyBGMSwitchMix?.();
}

function stopDividendBGM() {
    pauseBGM(dividendBGM);
    dividendBGM.currentTime = 0;
    dividendBGM.preload = "none";
    setDividendBGMFade(1);
}

window.DividendBGMController = Object.freeze({
    start: startDividendBGM,
    setFade: setDividendBGMFade,
    stop: stopDividendBGM
});

function setAncientRuinsBGMGain(gain) {
    ancientRuinsBGMGain = gain;
}


function setBossVictoryBGMGain(
    gain
) {

    bossVictoryBGMGain =
        gain;

}


function setBossBattleBGMGain(
    gain
) {

    bossBattleBGMGain =
        gain;

}

function setMaouFastBGMGain(
    gain
) {

    maouFastBGMGain =
        gain;

}


function setMaouFinalBGMGain(
    gain
) {

    maouFinalBGMGain =
        gain;

}


function setMaouEndBGMGain(
    gain
) {

    maouEndBGMGain =
        gain;

}

// =========================
// 冒険BGM
// =========================

function setupAdventureBGM() {
    setupBGM(adventureBGM, adventureBGMGain, setAdventureBGMGain);
}

// =========================
// 各BGMのWeb / スマホ用設定
// =========================

function setupBGMGain(
    bgm,
    gainNode
) {

    if (location.protocol === "file:") {

        return;

    }

    const state = bgmStates.get(bgm);
    if (gainNode || state.gain) {
        state.gain = gainNode || state.gain;
        return state.gain;
    }


    if (!bgmAudioContext) {

        const AudioContext =
            window.AudioContext ||
            window.webkitAudioContext;

        bgmAudioContext =
            new AudioContext();
        bgmAudioContext.addEventListener?.('statechange', requestBGMRecovery);

    }


    const newGain =
        bgmAudioContext.createGain();

    const source =
        bgmAudioContext.createMediaElementSource(
            bgm
        );

    source.connect(
        newGain
    );

    newGain.connect(
        bgmAudioContext.destination
    );

    newGain.gain.value = state.enabled ? currentBGMVolume : 0;
    state.gain = newGain;

    return newGain;

}

//街
const townBGM =
    createBGM("BGM/街.mp3");

townBGM.loop = true;
townBGM.volume = BGM_VOLUME;
townBGM.preload = "none";

// 配当中
const dividendBGM = createBGM("BGM/配当.mp3");
dividendBGM.loop = true;
dividendBGM.volume = BGM_VOLUME;
dividendBGM.preload = "none";

// 草原・火山エリア
const grasslandBGM = createBGM("BGM/草原.mp3");
grasslandBGM.loop = true;
grasslandBGM.volume = BGM_VOLUME;
grasslandBGM.preload = "none";

const desertBGM = createBGM("BGM/砂漠.mp3");
desertBGM.loop = true;
desertBGM.volume = BGM_VOLUME;
desertBGM.preload = "none";

const volcanoBGM = createBGM("BGM/火山.mp3");
volcanoBGM.loop = true;
volcanoBGM.volume = BGM_VOLUME;
volcanoBGM.preload = "none";

const forestBGM = createBGM("BGM/森.mp3");
forestBGM.loop = true;
forestBGM.volume = BGM_VOLUME;
forestBGM.preload = "none";

const snowBGM = createBGM("BGM/雪山.mp3");
snowBGM.loop = true;
snowBGM.volume = BGM_VOLUME;
snowBGM.preload = "none";

const ancientRuinsBGM = createBGM("BGM/古代遺跡.mp3");
ancientRuinsBGM.loop = true;
ancientRuinsBGM.volume = BGM_VOLUME;
ancientRuinsBGM.preload = "none";

// 地下労働施設の本体実装時に、エリアBGMとして切り替える。
const undergroundBGM = createBGM("BGM/地下.mp3");
undergroundBGM.loop = true;
undergroundBGM.volume = BGM_VOLUME;
undergroundBGM.preload = "none";

//凱旋
const bossVictoryBGM =
    createBGM("BGM/凱旋.mp3", { immediate: true });
bossVictoryBGM.loop = true;
bossVictoryBGM.volume = BGM_VOLUME;
bossVictoryBGM.preload = "none";

// Begin fetching at normal boss battle entry, without requesting a music switch.
// A retry of the same fight can keep its unused buffer.
function prepareBossVictoryBGM() {
    const audio = bossVictoryBGM;
    const state = bgmStates.get(audio);
    if (state.enabled || requestedBGM === audio || !audio.paused) return;
    if (state.preparedHead && !audio.error && audio.preload === "auto") return;
    audio.muted = true;
    silenceBGM(audio);
    audio.preload = "auto";
    audio.load?.();
    state.preparedHead = true;
}

//ボス戦
const bossBattleBGM =
    createBGM("BGM/ボス戦.mp3", { immediate: true });

bossBattleBGM.loop = true;
bossBattleBGM.volume = BGM_VOLUME;
bossBattleBGM.preload = "none";

function setupBossBattleBGM() {
    const state = bgmStates.get(bossBattleBGM);
    if (!state.enabled || (bossBattleBGM.paused && pendingBGMPlayback?.audio !== bossBattleBGM)) {
        setupBGM(bossBattleBGM, bossBattleBGMGain, setBossBattleBGMGain);
        return;
    }
    // Keep the arrival track running through the challenge and encounter screens.
    resumeBGMContext();
    setBGMLevel(bossBattleBGM, currentBGMVolume);
    if (pendingBGMPlayback?.audio === bossBattleBGM) retryBGMPlayback();
}

//魔王-fast
const maouFastBGM =
    createBGM("BGM/魔王-fast.mp3", { immediate: true });

maouFastBGM.loop = true;
maouFastBGM.volume = BGM_VOLUME;
maouFastBGM.preload = "none";

//魔王-final
const maouFinalBGM =
    createBGM("BGM/魔王-final.mp3", { immediate: true });

maouFinalBGM.loop = true;
maouFinalBGM.volume = BGM_VOLUME;
maouFinalBGM.preload = "none";

//魔王-end
const maouEndBGM =
    createBGM("BGM/魔王-end.mp3", { immediate: true });

maouEndBGM.loop = true;
maouEndBGM.volume = BGM_VOLUME;
maouEndBGM.preload = "none";


// =========================
// すべてのBGMを停止
// =========================

function stopAllBGM() {

    cancelBGMSwitch();
    requestedBGM = null;
    clearPendingBGM();
    activeAreaBGMKey = null;
    requestedAreaBGMKey = null;

    // Mute every track first, then pause; a slow pause must not leave another audible.
    for (const bgm of bgmStates.keys()) deactivateBGM(bgm);
    for (const bgm of bgmStates.keys()) {
        bgm.pause();
        bgm.preload = "none";
    }

}

// Region and event requests share one guarded switch; explicit stops remain immediate.
let activeAreaBGMKey = null;
let requestedAreaBGMKey = null;
let pausedAreaBGM = null;
const AREA_BGM_TRACKS = {
    adventure: { audio: adventureBGM, getGain: () => adventureBGMGain, setGain: value => { adventureBGMGain = value; } },
    town: { audio: townBGM, getGain: () => townBGMGain, setGain: value => { townBGMGain = value; } },
    dividend: { audio: dividendBGM, getGain: () => dividendBGMGain, setGain: value => { dividendBGMGain = value; } },
    grassland: { audio: grasslandBGM, getGain: () => grasslandBGMGain, setGain: value => { grasslandBGMGain = value; } },
    desert: { audio: desertBGM, getGain: () => desertBGMGain, setGain: value => { desertBGMGain = value; } },
    volcano: { audio: volcanoBGM, getGain: () => volcanoBGMGain, setGain: value => { volcanoBGMGain = value; } },
    forest: { audio: forestBGM, getGain: () => forestBGMGain, setGain: value => { forestBGMGain = value; } },
    snow: { audio: snowBGM, getGain: () => snowBGMGain, setGain: value => { snowBGMGain = value; } },
    ruins: { audio: ancientRuinsBGM, getGain: () => ancientRuinsBGMGain, setGain: setAncientRuinsBGMGain },
    underground: { audio: undergroundBGM, getGain: () => undergroundBGMGain, setGain: value => { undergroundBGMGain = value; } }
};

function pauseAreaBGM() {
    const playingKey = Object.keys(AREA_BGM_TRACKS).find(key => {
        const audio = AREA_BGM_TRACKS[key].audio;
        return bgmStates.get(audio).enabled && !audio.paused;
    });
    const pause = { key: requestedAreaBGMKey || playingKey };
    pausedAreaBGM = pause;
    stopAllBGM();

    return () => {
        if (pausedAreaBGM !== pause) return;
        pausedAreaBGM = null;
        if (pause.key) transitionAreaBGM(pause.key, 0, {resume: pause.key === playingKey});
    };
}

function transitionAreaBGM(key, duration = BGM_SWITCH_FADE_MS, {resume = false} = {}) {
    const targetKey = AREA_BGM_TRACKS[key] ? key : 'adventure';
    if (pausedAreaBGM) { pausedAreaBGM.key = targetKey; return; }
    resumeBGMContext();
    if (requestedBGM === bossBattleBGM || requestedBGM === bossVictoryBGM
        || !bossBattleBGM.paused || pendingBGMPlayback?.audio === bossBattleBGM) return;
    const target = AREA_BGM_TRACKS[targetKey];
    requestBGMSwitch(target.audio, { gainNode:target.getGain(), gainSetter:target.setGain, areaKey:targetKey, resume, duration });
}

// End battle/ceremony music and return directly to the active player's region.
function resumeMapBGM() {
    stopAllBGM();
    const index = window.getCurrentPlayerIndex?.() ?? window.onlineGame?.sync?.state?.activePlayerIndex ?? 0;
    const player = window.players?.[index];
    if (player?.underground) transitionAreaBGM('underground', 0);
    else if (player && window.MapAreaAudio?.updateForPlayer) window.MapAreaAudio.updateForPlayer(player, { immediate: true });
    else setupAdventureBGM();
}

// =========================
// すべてのBGMの音量を設定
// =========================

function setBGMVolume(volume) {
    currentBGMVolume = Math.max(0, Math.min(1, Number(volume) || 0));
    for (const bgm of bgmStates.keys()) {
        const multiplier = bgm === dividendBGM ? dividendBGMFadeMultiplier : 1;
        setBGMLevel(bgm, currentBGMVolume * multiplier);
    }
    applyBGMSwitchMix?.();
}

// Scene guards must include music still fading/loading, not only already-playing media.
window.isBGMRequested = audio => requestedBGM === audio;
window.transitionAreaBGM = transitionAreaBGM;
window.pauseAreaBGM = pauseAreaBGM;
const bgmSlider = document.getElementById('bgmVolumeSlider');
bgmSlider?.addEventListener?.('input', () => {
    setBGMVolume(Number(bgmSlider.value) / 100);
    document.getElementById('bgmVolumeValue').textContent = `${bgmSlider.value}%`;
});

// =========================
// SE
// =========================



//開始音
const startSound =
    new Audio("sounds/シャララン.wav");
startSound.preload = "auto";

//サイコロ回転中
const diceSound =
    new Audio("sounds/サイコロ.wav");
diceSound.preload = "auto";

//サイコロ停止
const stopSound =
    new Audio("sounds/サイコロ停止.mp3");
stopSound.preload = "auto";

//ボタン音
function createDeferredSE(src) {
    const audio = new Audio();
    audio.volume = SE_VOLUME;
    audio.preload = window.mobilePerformanceEnabled === false && window.mobileRuntimeTuning !== true ? "auto" : "none";
    audio.src = src;
    return audio;
}
const buttonSound = createDeferredSE("sounds/決定ボタン.mp3");

//ルーレット回転中
const rouletteSound =
    new Audio("sounds/ルーレット回転中.mp3");
rouletteSound.preload = "auto";

//ルーレット停止
const roulettestopSound =
    new Audio("sounds/ルーレット停止.mp3");
roulettestopSound.preload = "auto";

//プレイヤー切り替え
const switchingSound = createDeferredSE("sounds/プレイヤー切り替え.mp3");

//仮面割れる
const kamenSound =
    new Audio("sounds/ガラスが割れる2.mp3");
kamenSound.preload = "auto";

//魔王第二形態
const secondFormSound =
    new Audio("sounds/忍び寄る恐怖.mp3");
secondFormSound.preload = "auto";

//瞬間移動
const warpSound =
    new Audio("sounds/瞬間移動.mp3");
warpSound.preload = "auto";

//叩き派遣
const tatakiSound = createDeferredSE("sounds/叩き派遣.mp3");

//ロストマジック，ロスノート
const lostSound = createDeferredSE("sounds/ドンドンパフパフ.mp3");

//闇みずほ
const sendSound = createDeferredSE("sounds/金額表示.mp3");

//闇ヤマト・闇スーモ
const send2Sound = createDeferredSE("sounds/回想.mp3");
