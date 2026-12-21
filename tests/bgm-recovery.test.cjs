const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const read = file => fs.readFileSync(require.resolve('../' + file), 'utf8');
const sound = read('sound.js');
const game = read('game.js');
const bossCase = game.indexOf('case "monster":', game.indexOf('function handleSquareEvent('));
assert.ok(bossCase >= 0);
const bossArrival = 'switch ("monster") {' + game.slice(bossCase, game.indexOf('break;', bossCase) + 6) + '}';
const flush = () => new Promise(resolve => setImmediate(resolve));

function runtime(protocol = 'https:') {
    const tracks = [], contexts = [], warnings = [], frames = [];
    let now = 0;
    class Audio extends EventTarget {
        constructor(src) {
            super();
            Object.assign(this, { src, paused: true, currentTime: 0, volume: 1, attempts: 0, behavior: null });
            tracks.push(this);
        }
        pause() { const playing=!this.paused;this.paused = true;if(playing)this.dispatchEvent(new Event('pause')); }
        play() {
            this.attempts++;
            if (this.behavior) return this.behavior();
            this.paused = false;
            return Promise.resolve();
        }
    }
    class AudioContext extends EventTarget {
        constructor() { super();this.state = 'running'; this.currentTime = 0; this.destination = {}; this.resumes = 0; contexts.push(this); }
        createGain() { return { connect() {}, gain: { value: 1, cancelScheduledValues() {} } }; }
        createMediaElementSource(audio) {
            assert.equal(audio.routed, undefined, 'reuse the original media source and gain');
            audio.routed = true;
            return { connect(gain) { audio.gain = gain.gain; } };
        }
        resume() { this.resumes++; this.state = 'running';this.dispatchEvent(new Event('statechange'));return Promise.resolve(); }
    }
    const document = new EventTarget();
    document.hidden = false;
    document.getElementById = () => null;
    const context = { Audio, AudioContext, document, location: { protocol },
        console: { warn: (...args) => warnings.push(args) }, performance: { now: () => now },
        requestAnimationFrame: callback => frames.push(callback),
        player: { position: 7 }, currentBossSquareId: 7,
        // The live challenge popup now owns starting the boss-arrival music.
        showBossChallengePopup() { context.gateShown = true; context.setupBossBattleBGM(); } };
    context.window = context;
    vm.createContext(context);
    vm.runInContext(sound, context, { filename: 'sound.js' });
    return { contexts, warnings, document, context,
        run: code => vm.runInContext(code, context),
        track: name => tracks.find(audio => audio.src === 'BGM/' + name + '.mp3'),
        tap: (type = 'touchend') => document.dispatchEvent(new Event(type)),
        tick(time) { now = time; for (const callback of frames.splice(0)) callback(now); } };
}

function reject(audio) {
    audio.behavior = () => Promise.reject(Object.assign(new Error('Playback not allowed'), { name: 'NotAllowedError' }));
}

test('boss arrival retries rejected playback on the next tap at the current slider volume', async () => {
    const f = runtime(), boss = f.track('ボス戦');
    f.run('setupAdventureBGM(); setBGMVolume(.23);');
    await flush();
    reject(boss);
    f.run(bossArrival);
    f.tick(500);
    await flush();
    assert.equal(f.context.gateShown, true);
    assert.equal(f.track('冒険').paused, true);
    assert.equal(boss.paused, true);
    assert.equal(f.warnings.length, 1);
    // Map updates must not replace the pending boss music with a region track.
    f.run('transitionAreaBGM("grassland", 0)');
    assert.equal(f.track('草原').attempts, 0);
    f.run('setBGMVolume(.37)');
    boss.behavior = null;
    f.tap();
    await flush();
    assert.equal(boss.attempts, 2);
    assert.equal(boss.paused, false);
    assert.equal(boss.volume, 1);
    assert.equal(boss.gain.value, .37);
    f.tap();
    assert.equal(boss.attempts, 2, 'successful playback is not restarted on every tap');
});

for (const state of ['suspended', 'interrupted']) {
    test(`${state} BGM context resumes on touch without restarting the song`, async () => {
        const f = runtime(), boss = f.track('ボス戦');
        f.run(bossArrival);
        await flush();
        boss.currentTime = 25;
        f.contexts[0].state = state;
        f.tap();
        assert.equal(f.contexts[0].state, 'running');
        assert.equal(f.contexts[0].resumes, 1);
        assert.equal(boss.currentTime, 25);
        assert.equal(boss.attempts, 1);
    });
}

test('updating the same region resumes a suspended context before returning', async () => {
    const f = runtime();
    f.run('transitionAreaBGM("adventure", 0)');
    await flush();
    f.contexts[0].state = 'suspended';
    f.run('transitionAreaBGM("adventure", 0)');
    assert.equal(f.contexts[0].resumes, 1);
    assert.equal(f.track('冒険').attempts, 1);
});

for (const stop of ['stopAllBGM()', 'pauseBGM(bossBattleBGM)']) {
    test(`${stop} cancels failed playback so a later tap cannot revive it`, async () => {
        const f = runtime(), boss = f.track('ボス戦');
        reject(boss);
        f.run(bossArrival);
        await flush();
        f.run(stop);
        boss.behavior = null;
        f.tap();
        await flush();
        assert.equal(boss.paused, true);
        assert.equal(boss.attempts, 1);
    });
}

test('a delayed failure from an old song cannot replace the newer pending song', async () => {
    const f = runtime(), boss = f.track('ボス戦'), adventure = f.track('冒険');
    let rejectOld;
    boss.behavior = () => new Promise((_, reject) => { rejectOld = reject; });
    f.run(bossArrival);
    reject(adventure);
    f.run('setupAdventureBGM()');
    await flush();
    rejectOld(new Error('Old request aborted'));
    await flush();
    adventure.behavior = null;
    f.tap();
    await flush();
    assert.equal(adventure.paused, false);
    assert.equal(adventure.attempts, 2);
    assert.equal(boss.attempts, 1);
});

test('pointer and touch events do not duplicate an unsettled play request', async () => {
    const f = runtime(), boss = f.track('ボス戦');
    reject(boss);
    f.run(bossArrival);
    await flush();
    let complete;
    boss.behavior = () => new Promise(resolve => { complete = resolve; });
    f.tap('pointerdown');
    f.tap('touchend');
    f.tap('keydown');
    assert.equal(boss.attempts, 2);
    complete();
    await flush();
});

test('hidden pages defer recovery until they become visible', async () => {
    const f = runtime(), boss = f.track('ボス戦');
    reject(boss);
    f.run(bossArrival);
    await flush();
    boss.behavior = null;
    f.document.hidden = true;
    f.tap('visibilitychange');
    assert.equal(boss.attempts, 1);
    f.document.hidden = false;
    f.tap('visibilitychange');
    await flush();
    assert.equal(boss.paused, false);
});

test('intentional event silence and dividend stopping cancel retries', async () => {
    const f = runtime(), adventure = f.track('冒険'), dividend = f.track('配当');
    reject(adventure);
    f.run('transitionAreaBGM("adventure", 0)');
    await flush();
    f.run('pauseAreaBGM()');
    adventure.behavior = null;
    f.tap();
    assert.equal(adventure.attempts, 1);
    reject(dividend);
    f.run('startDividendBGM()');
    await flush();
    f.run('stopDividendBGM()');
    dividend.behavior = null;
    f.tap();
    assert.equal(dividend.attempts, 1);
});

test('region changes fade out for 500ms and stop before the next track plays', async () => {
    const f = runtime(), old=f.track('冒険'), next=f.track('草原');
    f.run('setBGMVolume(.2); transitionAreaBGM("adventure", 0)'); await flush();
    next.behavior=()=>{assert.equal(old.paused,true);assert.equal(old.gain.value,0);assert.equal(next.currentTime,0);next.paused=false;return Promise.resolve()};
    f.run('transitionAreaBGM("grassland", 500)'); await flush();
    f.tick(250); assert.equal(old.gain.value,.1); assert.equal(next.attempts,0);
    f.tick(499); assert.equal(old.paused,false); assert.equal(next.attempts,0);
    f.tick(500); await flush();
    assert.equal(old.paused,true);assert.equal(next.attempts,1);assert.equal(next.gain.value,.2);
});

test('file playback can retry without creating a Web Audio context', async () => {
    const f = runtime('file:'), boss = f.track('ボス戦');
    reject(boss);
    f.run(bossArrival);
    await flush();
    boss.behavior = null;
    f.tap();
    await flush();
    assert.equal(boss.paused, false);
    assert.equal(f.contexts.length, 0);
    assert.equal(boss.volume, .1);
});

function mapAudio(f, regions = ['grassland']) {
    Object.assign(f.context, {
        gameOpeningComplete: true,
        players: regions.map((_, i) => ({ position: i + 1 })),
        getCurrentPlayerIndex: () => 0,
        mapData: regions.map((_, i) => ({ id: i + 1, x: i + 1, y: 0 })),
        MapRegionRules: { regionAt: (_, x) => ({ id: regions[x - 1] }) }
    });
    f.run(read('map-area-audio.js'));
}

test('repeated turn updates neither restart the fade nor cue the incoming song more than once', async () => {
    const f=runtime();mapAudio(f,['grassland','capital']);
    f.run('MapAreaAudio.updateForPlayer(players[0],{immediate:true})');await flush();
    const incoming=f.track('冒険');let position=31,finishPlay;const seeks=[];
    Object.defineProperty(incoming,'currentTime',{get:()=>position,set:value=>{seeks.push(value);position=value}});
    incoming.behavior=()=>new Promise(resolve=>finishPlay=()=>{incoming.paused=false;resolve()});
    f.run('MapAreaAudio.updateForPlayer(players[1])');f.tick(250);
    f.run('MapAreaAudio.updateForPlayer(players[1]);MapAreaAudio.updateForPlayer(players[1])');
    assert.equal(incoming.attempts,0);assert.deepEqual(seeks,[]);
    f.tick(500);assert.equal(f.track('草原').paused,true);assert.equal(incoming.attempts,1);assert.deepEqual(seeks,[0]);
    f.run('MapAreaAudio.updateForPlayer(players[1])');assert.equal(incoming.attempts,1);
    finishPlay();await flush();assert.equal(incoming.gain.value,.1);
    incoming.currentTime=4;f.run('MapAreaAudio.updateForPlayer(players[1])');assert.equal(incoming.currentTime,4);assert.equal(incoming.attempts,1);
});

test('a failed pending region request is retried by a gesture without map refreshes seeking again', async () => {
    const f = runtime(); mapAudio(f, ['grassland', 'capital']);
    f.run('MapAreaAudio.updateForPlayer(players[0], {immediate:true})');
    await flush();
    const incoming = f.track('冒険'); reject(incoming);
    f.run('MapAreaAudio.updateForPlayer(players[1])'); f.tick(500);
    await flush(); incoming.currentTime = 2;
    f.run('MapAreaAudio.updateForPlayer(players[1])');
    assert.equal(incoming.attempts, 1);
    assert.equal(incoming.currentTime, 2, 'a duplicate region request must not rewind an existing request');
    incoming.behavior = null; f.tap(); await flush();
    assert.equal(incoming.attempts, 2);
    assert.equal(incoming.currentTime, 2);
    assert.equal(incoming.paused, false);
});

test('two players in the same region keep the current song position across repeated turn updates', async () => {
    const f = runtime(); mapAudio(f, ['grassland', 'grassland']);
    f.run('MapAreaAudio.updateForPlayer(players[0], {immediate:true})');
    await flush(); f.track('草原').currentTime = 23;
    f.run('MapAreaAudio.updateForPlayer(players[1]); MapAreaAudio.updateForPlayer(players[1]);');
    assert.equal(f.track('草原').currentTime, 23);
    assert.equal(f.track('草原').attempts, 1);
});

test('a delayed region play cannot become audible after a newer destination has replaced it', async () => {
    const f=runtime();mapAudio(f,['grassland','capital','forest']);
    f.run('MapAreaAudio.updateForPlayer(players[0],{immediate:true})');await flush();
    const old=f.track('冒険');let finishOld;
    old.behavior=()=>new Promise(resolve=>finishOld=()=>{old.paused=false;resolve()});
    f.run('MapAreaAudio.updateForPlayer(players[1])');f.tick(500);
    f.run('MapAreaAudio.updateForPlayer(players[2])');await flush();finishOld();await flush();
    assert.equal(old.attempts,1);assert.equal(old.paused,true);assert.equal(old.gain.value,0);
    assert.equal(f.track('森').paused,false);assert.equal(f.track('森').gain.value,.1);
});

test('slow incoming media stays silent after the old track stops, then starts at the set volume', async () => {
    const f=runtime();mapAudio(f,['grassland','capital']);
    f.run('MapAreaAudio.updateForPlayer(players[0],{immediate:true})');await flush();
    const incoming=f.track('冒険'),outgoing=f.track('草原');let ready;
    incoming.behavior=()=>new Promise(resolve=>ready=()=>{incoming.paused=false;resolve()});
    f.run('MapAreaAudio.updateForPlayer(players[1])');f.tick(500);
    assert.equal(outgoing.paused,true);assert.equal(incoming.gain.value,0);
    f.run('setBGMVolume(.2)');assert.equal(incoming.gain.value,0);
    ready();await flush();assert.equal(incoming.attempts,1);assert.equal(incoming.gain.value,.2);
});

test('an unfinished incoming seek stays silent through volume changes until seeked', async () => {
    const f=runtime();mapAudio(f,['grassland','capital']);
    f.run('MapAreaAudio.updateForPlayer(players[0],{immediate:true})');await flush();
    const incoming=f.track('冒険'),events=new EventTarget();
    incoming.addEventListener=events.addEventListener.bind(events);incoming.removeEventListener=events.removeEventListener.bind(events);
    incoming.readyState=4;incoming.seeking=true;
    f.run('MapAreaAudio.updateForPlayer(players[1])');f.tick(500);await flush();
    assert.equal(incoming.gain.value,0);assert.equal(f.track('草原').paused,true);
    f.run('setBGMVolume(.3)');assert.equal(incoming.gain.value,0);
    incoming.seeking=false;events.dispatchEvent(new Event('seeked'));await flush();
    assert.equal(incoming.gain.value,.3);assert.equal(incoming.attempts,1);
});

test('stopping during media preparation cancels playback and cannot revive a song', async () => {
    const f=runtime();mapAudio(f,['grassland','capital']);
    f.run('MapAreaAudio.updateForPlayer(players[0],{immediate:true})');await flush();
    const incoming=f.track('冒険');let finish;
    incoming.behavior=()=>new Promise(resolve=>finish=()=>{incoming.paused=false;resolve()});
    f.run('MapAreaAudio.updateForPlayer(players[1])');f.tick(500);f.run('stopAllBGM()');finish();await flush();f.tick(4000);
    assert.equal(incoming.paused,true);assert.equal(incoming.gain.value,0);assert.equal(f.track('草原').paused,true);
});

test('returning from boss music plays the active region directly and a map refresh does not restart it', async () => {
    const tracks = { grassland: '草原', town: '街', desert: '砂漠', volcano: '火山', forest: '森', snow: '雪山', ruins: '古代遺跡' };
    for (const [region, name] of Object.entries(tracks)) {
        const f = runtime(); mapAudio(f, [region]);
        f.run('setupBGM(bossVictoryBGM, bossVictoryBGMGain, setBossVictoryBGMGain); resumeMapBGM();');
        await flush();
        assert.equal(f.track('凱旋').paused, true);
        assert.equal(f.track('冒険').attempts, 0);
        assert.equal(f.track(name).paused, false);
        assert.equal(f.track(name).gain.value, .1);
        f.track(name).currentTime = 12;
        f.run('MapAreaAudio.updateForPlayer(players[0]);');
        await flush();
        assert.equal(f.track(name).attempts, 1);
        assert.equal(f.track(name).currentTime, 12);
    }
});

test('the shared return follows the current player or online owner instead of the defeated boss location', async () => {
    for (const online of [false, true]) {
        const f = runtime(); mapAudio(f, ['grassland', 'forest']);
        if (online) {
            delete f.context.getCurrentPlayerIndex;
            f.context.onlineGame = { sync: { state: { activePlayerIndex: 1 } } };
        } else f.context.getCurrentPlayerIndex = () => 1;
        f.run('setupBGM(bossVictoryBGM, bossVictoryBGMGain, setBossVictoryBGMGain); resumeMapBGM();');
        await flush();
        assert.equal(f.track('森').paused, false);
        assert.equal(f.track('草原').attempts, 0);
        assert.equal(f.track('冒険').attempts, 0);
    }
});

test('map return preserves the underground track and the intentional adventure fallback', async () => {
    const underground = runtime(); mapAudio(underground);
    underground.context.players[0].underground = {};
    underground.run('resumeMapBGM()');
    await flush();
    assert.equal(underground.track('地下').paused, false);
    assert.equal(underground.track('冒険').attempts, 0);
    const fallback = runtime(); mapAudio(fallback, ['capital']);
    fallback.run('resumeMapBGM()');
    await flush();
    assert.equal(fallback.track('冒険').paused, false);
});

test('the actual offline boss aftermath returns straight to grassland before handing off the turn', async () => {
    const f = runtime(); mapAudio(f);
    const battle = read('battle-ui.js');
    f.context.document.querySelector = () => null;
    Object.assign(f.context, {
        bossDefeatedCount: 1, currentBossId: 1, bossFirstPlayer: null, bossRewardGiven: false,
        activeBattle: {}, previousBossSquareId: null,
        BOSS_CONTENTS: { 1: { hp: 100 }, 2: { hp: 200 } },
        getCurrentBossRewards: () => [], BossCeremonyRules: { ...require('../boss-ceremony-rules'), farthestPlayer: () => null },
        BossAftermath: { show: () => Promise.resolve() }, BossOpening: { show: () => Promise.resolve() },
        selectBossSquare: () => Promise.resolve({ id: 8 }), renderMap() {}, hideLayer() {},
        finishTurn() { f.context.turnFinished = true; }
    });
    f.run(battle.slice(battle.indexOf('async function showOfflineBossAftermath('), battle.indexOf('function startSharedBattle(')));
    await f.run('showOfflineBossAftermath(players[0], BOSS_CONTENTS[1])');
    await flush();
    assert.equal(f.context.turnFinished, true);
    assert.equal(f.track('冒険').attempts, 0);
    assert.equal(f.track('草原').attempts, 1);
    assert.equal(f.track('凱旋').paused, true);
});


test('battle music replaces a queued region using its own fade without letting the queued region play', async () => {
    const f=runtime();mapAudio(f,['grassland','capital']);
    f.run('MapAreaAudio.updateForPlayer(players[0],{immediate:true})');await flush();
    f.run('MapAreaAudio.updateForPlayer(players[1])');f.tick(200);
    f.run('setupBossBattleBGM();MapAreaAudio.updateForPlayer(players[1])');await flush();f.tick(700);await flush();
    assert.equal(f.track('草原').paused,true);assert.equal(f.track('冒険').attempts,0);
    assert.equal(f.track('ボス戦').paused,false);assert.equal(f.track('ボス戦').attempts,1);
});

test('stopping during the outgoing fade never starts its queued song', async () => {
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    f.run('transitionAreaBGM("adventure")');f.tick(250);f.run('stopAllBGM()');f.tick(4000);f.tap();await flush();
    assert.equal(f.track('冒険').attempts,0);assert.equal(f.track('草原').paused,true);
});

test('volume changes preserve fade progress and the incoming song honors mute', async () => {
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    f.run('transitionAreaBGM("adventure")');f.tick(250);f.run('setBGMVolume(.4)');
    assert.equal(f.track('草原').gain.value,.2);assert.equal(f.track('冒険').attempts,0);
    f.run('setBGMVolume(0)');f.tick(500);await flush();
    assert.equal(f.track('草原').paused,true);assert.equal(f.track('冒険').gain.value,0);
    f.run('setBGMVolume(.3)');assert.equal(f.track('冒険').gain.value,.3);assert.equal(f.track('冒険').attempts,1);
});

test('pausing an area fade resumes its queued destination from the head, not its old position', async () => {
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    f.track('冒険').currentTime=31;
    f.run('transitionAreaBGM("adventure")');f.tick(250);f.run('window.restoreArea = pauseAreaBGM()');
    f.tick(2000);assert.equal(f.track('冒険').attempts,0);
    f.run('restoreArea()');await flush();assert.equal(f.track('冒険').attempts,1);assert.equal(f.track('冒険').currentTime,0);
});

test('boss cues start immediately, other event music still fades for 500ms, and SE keeps playing', async () => {
    const f=runtime(),effect=new f.context.Audio('sounds/keep-playing.mp3');await effect.play();effect.currentTime=2;
    let clock=0,previous=null;
    for(const name of ['adventureBGM','townBGM','dividendBGM','grasslandBGM','desertBGM','volcanoBGM','forestBGM','snowBGM','ancientRuinsBGM','undergroundBGM','bossVictoryBGM','bossBattleBGM','maouFastBGM','maouFinalBGM','maouEndBGM']){
        f.run(`setupBGM(${name},null,()=>{})`);await flush();
        const target=f.run(name);
        if (previous) {
            if (/^(boss|maou)/.test(name)) assert.equal(target.attempts, 1);
            else {
                assert.equal(target.attempts, 0, 'event track started before the outgoing fade');
                f.tick(clock + 250);
                assert.ok(previous.gain.value > 0 && previous.gain.value < .1);
                f.tick(clock += 500);
                await flush();
            }
            assert.equal(previous.paused, true);
        }
        assert.equal(target.paused,false);assert.equal(target.gain.value,.1);previous=target;
        const states=f.run('Array.from(bgmStates,([audio,state])=>({audio,enabled:state.enabled}))');
        assert.equal(states.filter(s=>s.enabled&&!s.audio.paused).length,1);
        assert.equal(effect.paused,false);assert.equal(effect.attempts,1);assert.equal(effect.currentTime,2);
    }
});


test('grassland at ten seconds stops before any preparation of the capital song', async () => {
    const f=runtime();mapAudio(f,['grassland','capital']);
    f.run('MapAreaAudio.updateForPlayer(players[0],{immediate:true})');await flush();
    const old=f.track('草原'),next=f.track('冒険'),operations=[];old.currentTime=10;
    let position=24,preload=next.preload;
    const record=operation=>{operations.push(operation);assert.equal(old.paused,true,operation+' must follow outgoing pause')};
    Object.defineProperty(next,'preload',{get:()=>preload,set:value=>{record('preload');preload=value}});
    Object.defineProperty(next,'currentTime',{get:()=>position,set:value=>{record('seek');position=value}});
    next.load=()=>record('load');
    next.behavior=()=>{record('play');assert.equal(position,0);next.paused=false;return Promise.resolve()};
    f.run('MapAreaAudio.updateForPlayer(players[1])');f.tick(250);f.tick(499);
    assert.deepEqual(operations,[]);assert.equal(old.currentTime,10);assert.equal(old.paused,false);
    f.tick(500);await flush();assert.deepEqual(operations,['preload','load','seek','play']);
    assert.equal(next.currentTime,0);assert.equal(next.attempts,1);assert.equal(next.gain.value,.1);
});


for (const protocol of ['https:', 'file:']) test(`${protocol} incoming output stays silent from load through head seeking and play completion`, async () => {
    const f=runtime(protocol);f.run('transitionAreaBGM("grassland",0)');await flush();
    const old=f.track('草原'),next=f.track('冒険'),events=new EventTarget();let position=10,finish;
    next.addEventListener=events.addEventListener.bind(events);next.removeEventListener=events.removeEventListener.bind(events);
    next.readyState=4;
    const silent=()=>{assert.equal(next.gain?.value??next.volume,0);if(!next.gain)assert.equal(next.muted,true)};
    next.load=()=>{assert.equal(old.paused,true);assert.equal(next.muted,true);silent();next.readyState=0;position=10};
    Object.defineProperty(next,'currentTime',{get:()=>position,set:value=>{silent();next.seeking=true;position=value}});
    next.behavior=()=>{silent();assert.equal(position,0);next.paused=false;return new Promise(resolve=>finish=resolve)};
    f.run('transitionAreaBGM("adventure")');f.tick(500);silent();assert.equal(next.attempts,1);
    next.readyState=1;events.dispatchEvent(new Event('loadedmetadata'));assert.equal(position,0);assert.equal(next.attempts,1);silent();
    f.run('setBGMVolume(.3)');silent();next.readyState=4;events.dispatchEvent(new Event('canplay'));assert.equal(next.attempts,1);
    next.seeking=false;events.dispatchEvent(new Event('seeked'));assert.equal(next.attempts,1);silent();
    f.tap();assert.equal(next.attempts,1);silent();finish();await flush();
    assert.equal(next.muted,false);assert.equal(next.gain?.value??next.volume,.3);
});

test('a battle cancels silent loading and late metadata cannot revive the area song', async () => {
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    const next=f.track('冒険'),events=new EventTarget();next.readyState=0;next.load=()=>{};
    next.addEventListener=events.addEventListener.bind(events);next.removeEventListener=events.removeEventListener.bind(events);
    f.run('transitionAreaBGM("adventure")');f.tick(500);f.run('setupBossBattleBGM()');await flush();
    next.readyState=4;events.dispatchEvent(new Event('loadedmetadata'));events.dispatchEvent(new Event('canplay'));f.tap();await flush();
    assert.equal(next.attempts,1);assert.equal(next.paused,true);assert.equal(next.gain.value,0);
    assert.equal(f.track('ボス戦').paused,false);assert.equal(f.track('ボス戦').muted,false);
});

test('metadata-only preload can advance because play drives the remaining load', async () => {
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    const next=f.track('冒険');next.readyState=1;next.load=()=>{next.readyState=1};
    next.behavior=()=>{next.readyState=3;next.paused=false;return Promise.resolve()};
    f.run('transitionAreaBGM("adventure")');f.tick(500);await flush();
    assert.equal(next.attempts,1);assert.equal(next.paused,false);assert.equal(next.gain.value,.1);
});

test('a delayed play fulfillment does not require the advancing song to remain within 250ms of zero', async () => {
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    const next=f.track('冒険');let finish;next.readyState=4;
    next.behavior=()=>{next.paused=false;return new Promise(resolve=>finish=resolve)};
    f.run('transitionAreaBGM("adventure")');f.tick(500);next.currentTime=.8;finish();await flush();
    assert.equal(next.gain.value,.1);assert.equal(next.muted,false);
});

test('current media data can finish preparation without waiting for future-data readiness', async () => {
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    const next=f.track('冒険');next.readyState=2;
    next.behavior=()=>{next.paused=false;return Promise.resolve()};
    f.run('transitionAreaBGM("adventure")');f.tick(500);await flush();
    assert.equal(next.attempts,1);assert.equal(next.gain.value,.1);
});

test('Web Audio preparation does not unmute a running native media element', async () => {
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    const next=f.track('冒険');next.readyState=4;let muted=false,pausedByUnmute=false;
    Object.defineProperty(next,'muted',{get:()=>muted,set:value=>{
        if(muted&&!value&&!next.paused){pausedByUnmute=true;next.paused=true}muted=value;
    }});
    f.run('transitionAreaBGM("adventure")');f.tick(500);await flush();
    assert.equal(pausedByUnmute,false);assert.equal(next.paused,false);assert.equal(next.gain.value,.1);
});


test('a gesture retries rejected playback even when preload never provided metadata', async () => {
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    const next=f.track('冒険'),events=new EventTarget();next.readyState=0;next.load=()=>{};
    next.addEventListener=events.addEventListener.bind(events);next.removeEventListener=events.removeEventListener.bind(events);reject(next);
    f.run('transitionAreaBGM("adventure")');f.tick(500);await flush();assert.equal(next.attempts,1);assert.equal(next.gain.value,0);
    next.behavior=()=>{next.readyState=2;events.dispatchEvent(new Event('loadedmetadata'));next.paused=false;return Promise.resolve()};
    f.tap();await flush();assert.equal(next.attempts,2);assert.equal(next.gain.value,.1);assert.equal(next.paused,false);
});

test('seek completion delayed beyond 250ms releases the silent gate without rewinding again', async () => {
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    const next=f.track('冒険'),events=new EventTarget();let position=10,seeks=0;next.readyState=4;
    next.addEventListener=events.addEventListener.bind(events);next.removeEventListener=events.removeEventListener.bind(events);
    Object.defineProperty(next,'currentTime',{get:()=>position,set:value=>{seeks++;position=value;next.seeking=true}});
    f.run('transitionAreaBGM("adventure")');f.tick(500);await flush();assert.equal(next.gain.value,0);
    position=.8;next.seeking=false;events.dispatchEvent(new Event('seeked'));
    assert.equal(next.gain.value,.1);assert.equal(seeks,1);assert.equal(next.currentTime,.8);assert.equal(next.attempts,1);
});

test('a map refresh or gesture can recheck readiness if the media readiness event was missed', async () => {
    for(const recover of ['map','gesture']){
        const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
        const next=f.track('冒険');next.readyState=0;next.load=()=>{};
        f.run('transitionAreaBGM("adventure")');f.tick(500);await flush();assert.equal(next.gain.value,0);
        next.readyState=2;
        if(recover==='map')f.run('transitionAreaBGM("adventure")');else f.tap();
        assert.equal(next.gain.value,.1);assert.equal(next.attempts,1);
    }
});


test('an unexpected media pause resumes the current BGM at its existing position', async () => {
    const f=runtime();f.run('setupAdventureBGM()');await flush();const audio=f.track('冒険');audio.currentTime=10;audio.pause();await flush();
    assert.equal(audio.paused,false);assert.equal(audio.attempts,2);assert.equal(audio.currentTime,10);assert.equal(audio.gain.value,.1);
});

test('an interrupted running BGM context can recover without another tap or rewind', async () => {
    const f=runtime();f.run('setupAdventureBGM()');await flush();const audio=f.track('冒険');audio.currentTime=10;
    const context=f.contexts[0];context.state='interrupted';context.dispatchEvent(new Event('statechange'));await flush();
    assert.equal(context.state,'running');assert.equal(audio.currentTime,10);assert.equal(audio.attempts,1);
});


test('repeated immediate browser pauses are bounded until SE completion allows another recovery', async () => {
    const f=runtime();f.run('setupAdventureBGM()');await flush();const audio=f.track('冒険');audio.currentTime=10;
    audio.pause();await flush();assert.equal(audio.attempts,2);
    audio.pause();await flush();assert.equal(audio.attempts,2);assert.equal(audio.paused,true);
    f.run('requestBGMRecovery("se-ended")');await flush();assert.equal(audio.attempts,3);assert.equal(audio.paused,false);assert.equal(audio.currentTime,10);
});

test('SE completion cannot revive an intentional stop or a replaced track', async () => {
    const f=runtime();f.run('setupAdventureBGM()');await flush();const old=f.track('冒険');
    f.run('pauseAreaBGM();requestBGMRecovery("se-ended")');await flush();assert.equal(old.paused,true);assert.equal(old.attempts,1);
    f.run('pausedAreaBGM=null;setupAdventureBGM()');await flush();old.pause();f.run('setupBossBattleBGM();requestBGMRecovery("se-ended")');await flush();
    assert.equal(old.paused,true);assert.equal(old.attempts,2);assert.equal(f.track('ボス戦').attempts,1);
});

test('an inactive page waits for foreground recovery and preserves its music position', async () => {
    const f=runtime();f.run('setupAdventureBGM()');await flush();const audio=f.track('冒険');audio.currentTime=14;f.document.hidden=true;audio.pause();await flush();
    assert.equal(audio.attempts,1);f.document.hidden=false;f.tap('visibilitychange');await flush();assert.equal(audio.paused,false);assert.equal(audio.currentTime,14);
});


test('a stalled automatic context resume does not prevent a later real gesture retry', async () => {
    const f=runtime();f.run('setupAdventureBGM()');await flush();const audio=f.track('冒険'),context=f.contexts[0];audio.currentTime=12;
    context.resume=()=>{context.resumes++;if(context.resumes===1)return new Promise(()=>{});context.state='running';return Promise.resolve()};
    context.state='interrupted';context.dispatchEvent(new Event('statechange'));await flush();assert.equal(context.resumes,1);
    f.tap();await flush();assert.equal(context.resumes,2);assert.equal(context.state,'running');assert.equal(audio.currentTime,12);assert.equal(audio.attempts,1);
});

test('interruption recovery retains the BGM slider mute while SE finishes', async () => {
    const f=runtime();f.run('setupAdventureBGM();setBGMVolume(0)');await flush();const audio=f.track('冒険');audio.currentTime=12;audio.pause();f.run('requestBGMRecovery("se-ended")');await flush();
    assert.equal(audio.paused,false);assert.equal(audio.currentTime,12);assert.equal(audio.gain.value,0);f.run('setBGMVolume(.3)');assert.equal(audio.gain.value,.3);
});


test('the ending final fade can intentionally pause the shared dividend track without recovery', async () => {
    const f=runtime();f.run('startDividendBGM()');await flush();const audio=f.track('配当');audio.currentTime=25;
    f.run('setDividendBGMFade(0)');audio.pause();f.run('requestBGMRecovery("se-ended")');await flush();f.tap();await flush();
    assert.equal(audio.paused,true);assert.equal(audio.attempts,1);assert.equal(audio.currentTime,25);assert.equal(audio.gain.value,0);
});


for (const [symbol,name] of [['bossBattleBGM','ボス戦'],['dividendBGM','配当'],['bossVictoryBGM','凱旋'],['maouFastBGM','魔王-fast'],['maouFinalBGM','魔王-final'],['maouEndBGM','魔王-end']]) {
    for (const protocol of ['https:','file:']) test(`${name} ${protocol} event tracks keep the silent seek gate until playback and head are ready`, async () => {
        const f=runtime(protocol),audio=f.track(name);let position=10,finish;
        audio.readyState=4;
        Object.defineProperty(audio,'currentTime',{get:()=>position,set:value=>{position=value;audio.seeking=true}});
        audio.load=()=>{audio.readyState=0;position=10};
        audio.behavior=()=>{audio.paused=false;return new Promise(resolve=>finish=resolve)};
        f.run(`setupBGM(${symbol},null,()=>{})`);
        const silent=()=>assert.equal(audio.gain?.value??audio.volume,0,'incoming event track must stay silent before its seek completes');
        silent();f.run('setBGMVolume(.3)');silent();
        audio.readyState=1;audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(position,0);silent();
        audio.readyState=4;audio.dispatchEvent(new Event('canplay'));audio.dispatchEvent(new Event('playing'));silent();
        audio.seeking=false;audio.dispatchEvent(new Event('seeked'));finish();await flush();
        assert.equal(audio.muted,false);assert.equal(audio.gain?.value??audio.volume,.3);assert.equal(audio.attempts,1);
    });
}


test('repeated boss requests during loading do not restart or unmute the pending song', async()=>{
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    const boss=f.track('ボス戦');let finish;boss.readyState=1;boss.seeking=true;
    boss.behavior=()=>{boss.paused=false;return new Promise(resolve=>finish=resolve)};
    f.run('setupBossBattleBGM()');assert.equal(boss.attempts,1);
    f.run('setupBossBattleBGM();setBGMVolume(.3)');assert.equal(boss.attempts,1);assert.equal(boss.gain.value,0);
    boss.readyState=4;boss.seeking=false;boss.dispatchEvent(new Event('seeked'));finish();await flush();
    assert.equal(boss.gain.value,.3);boss.currentTime=12;f.run('setupBossBattleBGM()');assert.equal(boss.currentTime,12);assert.equal(boss.attempts,1);
});

test('a stopped event switch never starts later and does not block subsequent area music',async()=>{
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();
    const boss=f.track('ボス戦');let finish;
    boss.behavior=()=>new Promise(resolve=>{finish=()=>{boss.paused=false;resolve()}});
    f.run('setupBossBattleBGM()');f.run('stopAllBGM()');finish();await flush();
    assert.equal(boss.attempts,1);assert.equal(boss.paused,true);assert.equal(boss.gain.value,0);
    f.run('transitionAreaBGM("forest",0)');await flush();
    assert.equal(f.track('森').paused,false);assert.equal(f.track('森').gain.value,.1);
});

test('ending timeline alignment occurs only inside the silent preparation gate',async()=>{
    const f=runtime(),audio=f.track('配当');let position=18,finish;
    audio.duration=120;audio.readyState=4;
    Object.defineProperty(audio,'currentTime',{get:()=>position,set:value=>{assert.equal(audio.gain?.value??audio.volume,0);position=value;audio.seeking=true}});
    audio.load=()=>{audio.readyState=0;position=18};
    audio.behavior=()=>{audio.paused=false;return new Promise(resolve=>finish=resolve)};
    f.run('window.endingPosition=75;DividendBGMController.start({startAt:()=>window.endingPosition})');
    audio.readyState=1;audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(position,75);assert.equal(audio.gain.value,0);
    audio.readyState=4;audio.seeking=false;audio.dispatchEvent(new Event('seeked'));finish();await flush();
    assert.equal(audio.gain.value,.1);assert.equal(audio.attempts,1);
    audio.pause();f.run('stopDividendBGM()');await flush();assert.equal(audio.paused,true);assert.equal(audio.gain.value,0);
});

for(const online of [false,true])test(`${online?'online':'local'} ending entry keeps timeline alignment without a direct audio play or seek`,()=>{
    const source=read('ending-presentation.js');
    const start=source.indexOf('        function startBGM() {'),end=source.indexOf('        function fadeBGM(',start);
    let calls=0;
    const audio={duration:120,play(){assert.fail('ending must not bypass the shared preparation gate')}};
    const context={bgm:null,ending:{startedAt:1000},sync:online?{serverNow:()=>196000}:null,Date:{now:()=>196000},
        window:{DividendBGMController:{start(options){calls++;assert.equal(options.startAt(audio),75);return audio}}},console};
    vm.runInNewContext(source.slice(start,end)+';startBGM();startBGM();',context);
    assert.equal(calls,1);assert.equal(context.bgm,audio);assert.equal(audio.currentTime,undefined);
});


test('ending alignment waits silently for a seekable range instead of accepting a clamped zero seek',async()=>{
    const f=runtime(),audio=f.track('配当'),ranges=[];let position=10;
    audio.readyState=4;audio.duration=120;
    audio.seekable={get length(){return ranges.length},start:i=>ranges[i][0],end:i=>ranges[i][1]};
    Object.defineProperty(audio,'currentTime',{get:()=>position,set:value=>{position=value;audio.seeking=true}});
    audio.load=()=>{audio.readyState=0};
    f.run('DividendBGMController.start({startAt:()=>75})');
    audio.readyState=1;audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(position,0,'must not issue an unseekable timeline seek');
    audio.seeking=false;audio.readyState=4;audio.dispatchEvent(new Event('playing'));audio.dispatchEvent(new Event('seeked'));await flush();
    assert.equal(audio.gain.value,0,'clamped zero must never become audible');
    ranges.push([0,120]);audio.dispatchEvent(new Event('progress'));assert.equal(position,75);assert.equal(audio.gain.value,0);
    audio.seeking=false;audio.dispatchEvent(new Event('seeked'));await flush();assert.equal(audio.gain.value,.1);
});


test('dividend presentation does not replace a boss cue',async()=>{
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();f.run('setupBossBattleBGM()');
    const source=read('dividend-presentation.js'),start=source.indexOf(' function music(eventId) {'),end=source.indexOf(' window.DividendPresentation.show',start);
    f.run('let musicEvent=null,dividendMusicStarted=false;'+source.slice(start,end)+';music("during-boss-cue");');
    assert.equal(f.track('配当').attempts,0);assert.equal(f.run('requestedBGM===bossBattleBGM'),true);
    f.tick(500);await flush();assert.equal(f.track('ボス戦').paused,false);
});

test('underground map restoration cancels queued boss music before returning to its area track',async()=>{
    const f=runtime();f.run('transitionAreaBGM("grassland",0)');await flush();f.run('setupBossBattleBGM()');
    const source=read('underground-ui.js'),start=source.indexOf('    function undergroundMusic(active, stage) {'),end=source.indexOf('    function changeArea(',start);
    f.run('let lastMusic=null;const duelStages=[];const latest={undergroundFlow:{victory:false}};'+source.slice(start,end)+';undergroundMusic(true,"ready");');
    await flush();assert.equal(f.track('ボス戦').attempts,1);assert.equal(f.track('ボス戦').paused,true);assert.equal(f.track('地下').paused,false);
});

test('closing a boss destination notice cancels a queued victory track instead of letting it play later',async()=>{
    const f=runtime();mapAudio(f,['grassland']);f.run('transitionAreaBGM("grassland",0)');await flush();
    f.run('setupBGM(bossVictoryBGM,bossVictoryBGMGain,setBossVictoryBGMGain)');
    const normalized=game.replace(/\r/g,'');
    const start=normalized.indexOf('if (\n    !bossVictoryBGM.paused'),end=normalized.indexOf('// =========================\n// ボス撃破後など',start);
    assert.ok(start>=0&&end>start);f.run(normalized.slice(start,end));await flush();f.tick(1000);await flush();
    assert.equal(f.track('凱旋').attempts,1);assert.equal(f.track('凱旋').paused,true);assert.equal(f.track('草原').paused,false);
});

test('a boss cue pauses the old song before loading and does not seek a decoder already at zero', async () => {
    for (const protocol of ["https:", "file:"]) {
        const f = runtime(protocol);
        f.run('transitionAreaBGM("grassland",0)');
        await flush();
        const outgoing = f.track('草原'), incoming = f.track('ボス戦'), calls = [];
        outgoing.currentTime = 10;
        Object.defineProperty(incoming, "currentTime", { get: () => 0, set: () => calls.push("seek") });
        incoming.load = () => {
            assert.equal(outgoing.paused, true);
            assert.equal(incoming.muted, true);
            incoming.readyState = 0;
            calls.push("load");
        };
        let accept;
        incoming.behavior = () => {
            calls.push("play");
            incoming.paused = false;
            return new Promise(resolve => { accept = resolve; });
        };
        f.run('setupBossBattleBGM()');
        assert.deepEqual(calls, ["load", "play"]);
        incoming.readyState = 1;
        incoming.dispatchEvent(new Event("loadedmetadata"));
        assert.deepEqual(calls, ["load", "play"]);
        assert.equal(incoming.gain?.value ?? incoming.volume, 0);
        incoming.readyState = 4;
        accept(); await flush();
        assert.equal(incoming.gain?.value ?? incoming.volume, .1);
    }
});

test('the local boss defeat log cues victory before the reward advances and area refresh cannot interrupt', async () => {
    const f = runtime();
    const battle = read('battle-ui.js');
    const defeat = battle.slice(battle.indexOf('function finishBossBattle('), battle.indexOf('function getCurrentBossRewards('));
    const attack = battle.slice(battle.indexOf('function resolveOfflineMagicEffect('), battle.indexOf('function enemyCounterAttack('));
    f.context.console.log = () => {};
    f.run(`
        let activeBattle = {isBoss:true, monsterHP:100, monster:{}, player:{bossDamage:0}};
        let bossCounterEnabled = true, currentBossHP = 100, finishFlash;
        const MAGIC_CONTENTS = {}, calculateMagicDamage = () => 100, renderBattleMain = () => {};
        const flashMonsterOnDamage = done => { finishFlash = done; };
        const formatBattleNumber = String, disableBattleActions = () => {}, showBattleMessage = () => {};
        ${attack}
        ${defeat}
        setupBossBattleBGM();
        prepareBossVictoryBGM();
    `);
    await flush();
    assert.equal(f.track('ボス戦').paused, false);
    f.run('resolveOfflineMagicEffect(activeBattle.player, activeBattle.monster, {type:"attack"})');
    await flush();
    assert.equal(f.run('currentBossHP'), 0);
    assert.equal(f.track('ボス戦').paused, true);
    f.tap();
    await flush();
    assert.equal(f.track('ボス戦').attempts, 1);
    assert.equal(f.track('凱旋').attempts, 0, 'keep the defeat animation silent until the defeat log');
    f.run('finishFlash()');
    assert.equal(f.run('activeBattle.phase'),'waitBossReward');
    assert.equal(f.track('凱旋').attempts,1);
    assert.equal(f.track('ボス戦').paused,true);
    f.run('transitionAreaBGM("grassland",0);setupBGM(bossVictoryBGM,bossVictoryBGMGain,setBossVictoryBGMGain);');
    await flush();
    assert.equal(f.track('草原').attempts,0);
    assert.equal(f.track('凱旋').attempts,1);
});

const cueVictory = 'setupBGM(bossVictoryBGM, bossVictoryBGMGain, setBossVictoryBGMGain)';

test('the boss fight can warm victory once without interrupting combat or reloading at defeat', async () => {
    const f = runtime(), victory = f.track('凱旋');
    let loads = 0;
    victory.load = () => { loads++; victory.readyState = 4; };
    f.run('setupBossBattleBGM(); prepareBossVictoryBGM(); prepareBossVictoryBGM()');
    await flush();
    assert.equal(f.track('ボス戦').paused, false);
    assert.equal(victory.attempts, 0);
    assert.equal(victory.preload, 'auto');
    f.run(cueVictory);
    await flush();
    f.run(cueVictory);
    assert.equal(loads, 1);
    assert.equal(victory.attempts, 1);
    assert.equal(victory.paused, false);
    assert.equal(victory.muted, false);
    assert.equal(f.track('ボス戦').paused, true);
});

function victoryTimerFixture() {
    const f = runtime(), victory = f.track('凱旋'), timers = new Set();
    f.context.setTimeout = (callback, delay) => {
        const timer = { callback, delay };
        timers.add(timer);
        return timer;
    };
    f.context.clearTimeout = timer => timers.delete(timer);
    reject(victory);
    f.run(cueVictory);
    return { f, victory, timers };
}

test('CPU victory retries rejected playback without a tap or an SE ending', async () => {
    const { victory, timers } = victoryTimerFixture();
    await flush();
    for (const delay of [100, 200, 400]) {
        assert.equal(timers.size, 1);
        const [timer] = timers;
        assert.equal(timer.delay, delay);
        if (delay === 400) victory.behavior = null;
        timer.callback();
        await flush();
    }
    assert.equal(victory.attempts, 4);
    assert.equal(victory.paused, false);
    assert.equal(timers.size, 0);
});

test('leaving the reward scene cancels pending victory retries', async () => {
    const { f, victory, timers } = victoryTimerFixture();
    await flush();
    const [timer] = timers;
    f.run('stopAllBGM()');
    assert.equal(timers.size, 0);
    timer.callback();
    assert.equal(victory.attempts, 1);
});

test('persistent denials use one looping source, respecting volume and stopping on scene change', async () => {
    const { f, victory, timers } = victoryTimerFixture();
    const context = f.contexts[0];
    const buffer = {};
    let started = 0, stopped = 0;
    f.context.AbortController = AbortController;
    f.context.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
    context.decodeAudioData = async () => buffer;
    context.createBufferSource = () => ({
        connect(node) { assert.equal(node.gain, victory.gain); },
        start() { assert.equal(this.loop, true); assert.equal(this.buffer, buffer); started++; },
        stop() { stopped++; },
        disconnect() {}
    });
    await flush();
    for (let i = 0; i < 2; i++) {
        const [timer] = timers;
        timer.callback();
        await flush();
    }
    f.run(cueVictory + '; setBGMVolume(.32)');
    f.tap();
    assert.equal(victory.attempts, 3);
    assert.equal(timers.size, 0);
    assert.equal(started, 1);
    assert.equal(victory.gain.value, .32);
    f.run('setupBossBattleBGM()');
    assert.equal(stopped, 1);
});
