const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const rules = require('../ponzi-rules');
const underground = require('../underground-rules');
const copy = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));

function state(phase = 'choices', count = 4) {
    return { currentTurn: 20, activePlayerIndex: 0, matchPhase: 'playing',
        players: Array.from({ length: count }, (_, i) => ({ name: 'P' + i, money: 100000, position: 139,
            assets: [], inventory: [], underground: i % 2 === 0 ? { penica: 10000, position: 0, turns: 0 } : null })),
        ponzi: { phase, round: 1, nextIndex: 0, investments: Array(count).fill(20000),
            declinedThisRound: Array(count).fill(false), nextPayoutTurn: 20,
            payout: phase === 'payout' ? { investments: Array(count).fill(20000), amounts: Array(count).fill(6000), failed: false, settled: false } : null } };
}
function skip(s) {
    let action, count = 0;
    while ((action = rules.undergroundAction(s))) {
        assert.ok(++count <= 3, 'skip must terminate');
        assert.equal(rules.act(s, action), null);
    }
    return count;
}

test('underground skips count as declining without cancelling, spending or changing principal', () => {
    const s = state(), balances = s.players.map(p => p.money), investments = s.ponzi.investments.slice();
    assert.match(rules.act(s, 'invest', 10000), /地下労働中/);
    assert.equal(skip(s), 1);
    assert.equal(s.ponzi.nextIndex, 1);
    assert.deepEqual(s.ponzi.declinedThisRound, [true, false, false, false]);
    assert.deepEqual(s.players.map(p => p.money), balances);
    assert.deepEqual(s.ponzi.investments, investments);
    s.activePlayerIndex = 1;
    assert.equal(rules.pending(s), true);
    assert.equal(rules.undergroundAction(s), null);
    assert.equal(rules.act(s, 'invest', 10000), null);
    assert.equal(s.players[1].money, 90000);
});

for (const phase of ['thanks', 'refunded']) test(`saved ${phase} notices skip without paying again`, () => {
    let s = state(phase); s.ponzi.refund = { amount: 20000 }; s.ponzi.investmentNotice = { amount: 10000 };
    s = copy(s); const balances = s.players.map(p => p.money);
    skip(s);
    assert.equal(s.ponzi.phase, 'choices'); assert.equal(s.ponzi.nextIndex, 1);
    assert.equal(s.ponzi.refund, undefined); assert.equal(s.ponzi.investmentNotice, undefined);
    assert.deepEqual(s.players.map(p => p.money), balances);
});

test('underground report owner silently pays surface players once and leaves their choices available', () => {
    const s = state('payout');
    assert.equal(skip(s), 2);
    assert.deepEqual(s.players.map(p => p.money), [100000, 106000, 100000, 106000]);
    assert.equal(s.ponzi.phase, 'choices'); assert.equal(s.ponzi.round, 2); assert.equal(s.ponzi.nextIndex, 1);
    assert.equal(skip(s), 0);
    s.activePlayerIndex = 1; assert.equal(rules.act(s, 'decline'), null);
    s.activePlayerIndex = 2; skip(s);
    assert.equal(s.ponzi.nextIndex, 3);
    s.activePlayerIndex = 3; assert.equal(rules.act(s, 'invest', 10000), null);
    assert.equal(rules.act(s, 'acknowledge'), null);
    assert.equal(s.ponzi.phase, 'waiting'); assert.equal(s.ponzi.nextPayoutTurn, 23);
    assert.deepEqual(s.ponzi.declinedThisRound, [true, true, true, false]);
});

for (const phase of ['payout', 'ending', 'departed']) test(`underground ${phase} termination completes without a scene or extra gold`, () => {
    const s = state(phase);
    if (phase === 'payout') { s.ponzi.payout.failed = true; s.ponzi.payout.settled = true; s.ponzi.payout.amounts.fill(0); }
    skip(s);
    assert.equal(s.ponzi.phase, 'finished'); assert.deepEqual(s.ponzi.investments, [0, 0, 0, 0]);
    assert.deepEqual(s.players.map(p => p.money), [100000, 100000, 100000, 100000]);
});

for (const count of [1, 4, 6]) test(`all ${count} underground skips count as declining and end the event on the next visit`, () => {
    let s = state('payout', count);
    s.players.forEach(p => { p.underground = { penica: 10000, position: 0, turns: 0 }; });
    s = copy(s);
    for (let i = 0; i < count; i++) { s.activePlayerIndex = i; skip(s); }
    assert.equal(s.ponzi.phase, 'waiting'); assert.equal(s.ponzi.nextPayoutTurn, 23);
    assert.ok(s.ponzi.declinedThisRound.every(value => value === true));
    assert.ok(s.players.every(p => p.money === 100000));
    s.currentTurn = 23; s.activePlayerIndex = 0; rules.prepare(s);
    assert.equal(s.ponzi.payout.failed, true); assert.ok(s.ponzi.payout.amounts.every(n => n === 0));
    skip(s); assert.equal(s.ponzi.phase, 'finished');
});

test('surface turns and underground turns without a pending event are unchanged', () => {
    for (const phase of ['choices', 'payout', 'ending', 'departed', 'waiting', 'finished']) {
        const s = state(phase); s.players[0].underground = null; const before = JSON.stringify(s);
        assert.equal(rules.undergroundAction(s), null); assert.equal(JSON.stringify(s), before);
    }
    const s = state(); s.ponzi.nextIndex = 1;
    assert.equal(rules.undergroundAction(s), null);
    s.ponzi = null; assert.equal(rules.undergroundAction(s), null);
});

const game = fs.readFileSync(require.resolve('../game.js'), 'utf8');
const adapterSource = game.slice(game.indexOf('let offlinePonzi ='), game.indexOf('function beginPlayerTurn('));
function runtime(initial, online = false, failOnce = false) {
    const s = copy(initial), opens = [], cameras = [], saves = [], calls = [], errors = [];
    const c = { console, players: s.players, currentPlayer: s.activePlayerIndex, currentTurn: s.currentTurn,
        gameOpeningComplete: true, PonziRules: rules, calculateTotalAssetValue: p => p.money,
        PonziPresentation: { isOpen: () => false, open(...args) { opens.push(args); } },
        localSave: { checkpoint(phase) { saves.push(phase); } },
        updateNextPlayerView(callback) { cameras.push(true); callback(); },
        renderTurn() {}, renderPlayers() {}, renderOnlineUnderground() {}, isLocalOnlineTurn: () => true,
        createOnlineSyncEventId: (() => { let id = 0; return () => 'skip-' + ++id; })(),
        showEventPopup(...args) { errors.push(args); } };
    if (online) {
        const sync = { state: copy(s), async actPonzi(action) {
            calls.push(action); if (failOnce) { failOnce = false; return { ok: false, error: 'temporary' }; }
            const next = copy(sync.state); const error = rules.act(next, action);
            if (error) return { ok: false, error };
            sync.state = next; return { ok: true, state: next };
        } };
        c.onlineGame = { isOnline: true, sync };
        c.applyOnlineCanonicalState = next => { next.players.forEach((p, i) => Object.assign(c.players[i], p)); sync.state = next; };
    }
    c.window = c; vm.createContext(c); vm.runInContext(adapterSource, c);
    c.savedPonzi = s.ponzi; vm.runInContext('offlinePonzi = savedPonzi;', c);
    return { c, opens, cameras, saves, calls, errors,
        get state() { return online ? c.onlineGame.sync.state : { ...s, players: c.players, ponzi: vm.runInContext('offlinePonzi', c) }; } };
}

test('real offline turn entry skips Ponzi and continues into the normal underground roll', () => {
    const f = runtime(state('payout'));
    assert.equal(f.c.startPonziTurn(f.c.players[0]), false);
    assert.equal(f.opens.length, 0); assert.equal(f.cameras.length, 0); assert.deepEqual(f.saves, ['turn-start']);
    const after = f.state; underground.startTurn(after);
    assert.equal(after.undergroundFlow.stage, 'roll'); assert.equal(after.players[0].underground.turns, 1);
    assert.deepEqual(after.players.map(p => p.money), [100000, 106000, 100000, 106000]);
    f.c.currentPlayer = 1;
    assert.equal(f.c.startPonziTurn(f.c.players[1]), true);
    assert.equal(f.opens.length, 1); assert.equal(f.cameras.length, 1);
    assert.equal(f.opens[0][0].ponzi.nextIndex, 1);
});

test('real online branch waits for authoritative skip actions once, then resumes underground', async () => {
    const f = runtime(state('payout'), true); let resumed = 0;
    const done = () => { resumed++; underground.startTurn(f.state); };
    assert.equal(f.c.startPonziTurn(f.c.players[0], done), true);
    assert.equal(f.c.startPonziTurn(f.c.players[0], done), true);
    await flush();
    assert.deepEqual(f.calls, ['continue', 'decline']); assert.equal(resumed, 1);
    assert.equal(f.opens.length, 0); assert.equal(f.cameras.length, 0);
    assert.equal(f.state.undergroundFlow.stage, 'roll');
    assert.deepEqual(f.state.players.map(p => p.money), [100000, 106000, 100000, 106000]);
    assert.equal(f.state.ponzi.nextIndex, 1);
});

test('a failed online skip retries on acknowledgement without paying twice or resuming early', async () => {
    const f = runtime(state('payout'), true, true); let resumed = 0;
    f.c.startPonziTurn(f.c.players[0], () => { resumed++; }); await flush();
    assert.equal(resumed, 0); assert.equal(f.errors.length, 1); assert.equal(f.opens.length, 0);
    f.errors[0][2](); await flush();
    assert.equal(resumed, 1); assert.deepEqual(f.calls, ['continue', 'continue', 'decline']);
    assert.deepEqual(f.state.players.map(p => p.money), [100000, 106000, 100000, 106000]);
});

test('local and observer presentation entry points never mount a Ponzi screen for an underground turn', () => {
    let mounts = 0; const c = { document: { createElement() { mounts++; throw new Error('unexpected scene'); } } };
    c.window = c; vm.runInNewContext(fs.readFileSync(require.resolve('../ponzi-presentation.js'), 'utf8'), c);
    for (const phase of ['choices', 'payout', 'ending', 'departed', 'thanks', 'refunded']) {
        const s = state(phase);
        c.PonziPresentation.open(s, {}); c.PonziPresentation.observe(s, {});
        assert.equal(c.PonziPresentation.isOpen(), false);
    }
    assert.equal(mounts, 0);
});

test('temporary loss of turn authority releases the skip lock and recovery can finish the same turn', async () => {
    const f = runtime(state('payout'), true); let resumed = 0, reply;
    const sync = f.c.onlineGame.sync, act = sync.actPonzi.bind(sync);
    sync.actPonzi = (...args) => new Promise(resolve => { reply = async () => resolve(await act(...args)); });
    f.c.startPonziTurn(f.c.players[0], () => { resumed++; });
    f.c.isLocalOnlineTurn = () => false;
    await reply(); await flush();
    assert.equal(resumed, 0); assert.equal(f.opens.length, 0);
    f.c.isLocalOnlineTurn = () => true; sync.actPonzi = act;
    f.c.startPonziTurn(f.c.players[0], () => { resumed++; }); await flush();
    assert.equal(resumed, 1); assert.deepEqual(f.calls, ['continue', 'decline']);
    assert.deepEqual(f.state.players.map(p => p.money), [100000, 106000, 100000, 106000]);
});

test('a lost reply after authoritative payout retries from the settled state without a second payment', async () => {
    const f = runtime(state('payout'), true); let resumed = 0, loseReply = true;
    const sync = f.c.onlineGame.sync, act = sync.actPonzi.bind(sync);
    sync.actPonzi = async (...args) => {
        const result = await act(...args);
        if (loseReply) { loseReply = false; throw new Error('reply lost'); }
        return result;
    };
    f.c.startPonziTurn(f.c.players[0], () => { resumed++; }); await flush();
    assert.equal(f.errors.length, 1); assert.equal(resumed, 0);
    f.errors[0][2](); await flush();
    assert.equal(resumed, 1); assert.deepEqual(f.calls, ['continue', 'decline']);
    assert.deepEqual(f.state.players.map(p => p.money), [100000, 106000, 100000, 106000]);
});

test('underground skips with no invested principal lead to natural departure on the next scheduled visit', () => {
    const s = state('choices');
    s.ponzi.investments.fill(0);
    for (let i = 0; i < s.players.length; i++) {
        s.activePlayerIndex = i;
        if (s.players[i].underground) skip(s);
        else assert.equal(rules.act(s, 'decline'), null);
    }
    assert.equal(s.ponzi.phase, 'waiting');
    assert.ok(s.ponzi.declinedThisRound.every(Boolean));
    s.currentTurn = s.ponzi.nextPayoutTurn; s.activePlayerIndex = 0;
    rules.prepare(s); assert.equal(s.ponzi.phase, 'departed');
    skip(s); assert.equal(s.ponzi.phase, 'finished');
    assert.ok(s.players.every(p => p.money === 100000));
});


function cancelledState(phase='choices') {
    const s=state(phase);s.players.forEach(p=>{p.underground=null});
    s.ponzi.cancelled=[true,false,false,false];s.ponzi.investments=[0,20000,0,30000];
    if(phase==='payout')s.ponzi.payout={investments:s.ponzi.investments.slice(),amounts:[0,6000,0,9000],failed:false,settled:false};
    return s;
}

test('a cancellation receipt is retained, but later choices silently decline without a second refund',()=>{
    const s=cancelledState();s.ponzi.cancelled[0]=false;s.ponzi.investments[0]=40000;
    assert.equal(rules.act(s,'cancel'),null);assert.equal(s.players[0].money,140000);
    assert.equal(s.ponzi.phase,'refunded');assert.equal(rules.skipAction(s),null);
    assert.equal(rules.act(s,'acknowledge'),null);s.ponzi.phase='choices';s.ponzi.nextIndex=0;
    const restored=copy(s);assert.equal(rules.skipAction(restored),'decline');assert.equal(rules.act(restored,'decline'),null);
    assert.equal(restored.ponzi.nextIndex,1);assert.equal(restored.players[0].money,140000);
    assert.equal(rules.skipAction(restored),null);assert.equal(rules.act(restored,'invest',10000),'イベント操作の順番が違います。');
});

test('cancelled offline turn entry has no scene or camera, while other players still see Ponzi',()=>{
    const f=runtime(cancelledState());
    assert.equal(f.c.startPonziTurn(f.c.players[0]),false);assert.equal(f.opens.length,0);assert.equal(f.cameras.length,0);
    assert.equal(f.state.ponzi.nextIndex,1);assert.deepEqual(f.state.ponzi.investments,[0,20000,0,30000]);
    f.c.currentPlayer=1;assert.equal(f.c.startPonziTurn(f.c.players[1]),true);assert.equal(f.opens.length,1);assert.equal(f.cameras.length,1);
    assert.ok(f.c.players.every(p=>p.money===100000));
});

for(const online of [false,true])test(`cancelled payout owner silently pays other players once (${online?'online':'offline'})`,async()=>{
    const f=runtime(cancelledState('payout'),online);let resumed=0;
    assert.equal(f.c.startPonziTurn(f.c.players[0],()=>resumed++),online);
    if(online){assert.equal(f.c.startPonziTurn(f.c.players[0],()=>resumed++),true);await flush();assert.deepEqual(f.calls,['continue','decline']);assert.equal(resumed,1)}
    assert.equal(f.opens.length,0);assert.equal(f.cameras.length,0);assert.equal(f.state.ponzi.nextIndex,1);
    assert.deepEqual(f.state.players.map(p=>p.money),[100000,106000,100000,109000]);
    assert.equal(f.c.startPonziTurn(f.c.players[0]),false);await flush();
    assert.deepEqual(f.state.players.map(p=>p.money),[100000,106000,100000,109000]);
});

test('cancelled online skip retries a lost payout reply without duplicate payment',async()=>{
    const f=runtime(cancelledState('payout'),true),sync=f.c.onlineGame.sync,act=sync.actPonzi.bind(sync);let resumed=0,lose=true;
    sync.actPonzi=async(...args)=>{const response=await act(...args);if(lose){lose=false;throw Error('reply lost')}return response};
    f.c.startPonziTurn(f.c.players[0],()=>resumed++);await flush();assert.equal(f.errors.length,1);assert.equal(resumed,0);
    f.errors[0][2]();await flush();assert.equal(resumed,1);assert.equal(f.opens.length,0);assert.equal(f.cameras.length,0);
    assert.deepEqual(f.state.players.map(p=>p.money),[100000,106000,100000,109000]);
});

for(const phase of ['choices','payout','ending','departed'])test(`cancelled ${phase} never mounts a local or observer scene`,()=>{
    let mounts=0;const c={PonziRules:rules,document:{createElement(){mounts++;throw Error('unexpected scene')}}};c.window=c;
    vm.runInNewContext(fs.readFileSync(require.resolve('../ponzi-presentation.js'),'utf8'),c);
    const s=cancelledState(phase);c.PonziPresentation.open(s,{});c.PonziPresentation.observe(s,{stage:phase});
    assert.equal(c.PonziPresentation.isOpen(),false);assert.equal(mounts,0);
});

test('all cancelled players reach natural departure without scenes or changing gold',()=>{
    const s=cancelledState('waiting');s.ponzi.cancelled.fill(true);s.ponzi.investments.fill(0);
    const f=runtime(s);assert.equal(f.c.startPonziTurn(f.c.players[0]),false);assert.equal(f.state.ponzi.phase,'finished');
    for(let i=0;i<f.c.players.length;i++){f.c.currentPlayer=i;assert.equal(f.c.startPonziTurn(f.c.players[i]),false)}
    assert.equal(f.opens.length,0);assert.equal(f.cameras.length,0);assert.ok(f.c.players.every(p=>p.money===100000));
});
