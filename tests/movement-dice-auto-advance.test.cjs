const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../dice-game-ui.js'), 'utf8');
const underground = fs.readFileSync(require.resolve('../underground-ui.js'), 'utf8');
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

function clock() {
    let now = 0, sequence = 0;
    const timers = new Map(), frames = new Map();
    return {
        get now() { return now; }, timers,
        setTimeout(callback, delay) { const id = ++sequence; timers.set(id, { at: now + delay, callback }); return id; },
        clearTimeout: id => timers.delete(id),
        requestAnimationFrame(callback) { const id = ++sequence; frames.set(id, callback); return id; },
        cancelAnimationFrame: id => frames.delete(id),
        async tick(ms) { now += ms; for (const [id, task] of [...timers]) if (task.at <= now) { timers.delete(id); task.callback(); } await flush(); },
        async frame() { now += 40; const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(now)); await flush(); }
    };
}

function runtime(sync = null) {
    const time = clock(), nodes = new Map(), errors = [], requests = [], applied = [];
    let currentAction = true;
    class Element {
        constructor(id = '') { this.id = id; this.style = { display: 'none', setProperty() {}, removeProperty() {} }; this.classList = { add() {}, remove() {} }; this.isConnected = true; this.disabled = false; this.hidden = false; this.attributes = {}; }
        setAttribute(name, value) { this.attributes[name] = value; }
        addEventListener() {} removeEventListener() {} remove() {} getBoundingClientRect() { return { top: 0, bottom: 50, height: 50 }; }
        click() { if (!this.disabled && !this.hidden) this.onclick?.(); }
        set innerHTML(value) {
            this.markup = value;
            this.canvas = new Element(); this.button = new Element(); this.output = new Element(); this.output.value = new Element();
            const number = this.id === 'diceRoulette' ? 'diceRouletteNumber' : 'multiDiceNumbers';
            nodes.set(number, new Element(number)); if (this.id === 'multiDiceRoulette') nodes.set('multiDiceTotal', new Element('multiDiceTotal'));
        }
        querySelector(selector) { if (selector === 'canvas') return this.canvas; if (selector === 'button') return this.button; if (selector === '.dice-visual-result') return this.output; if (selector === '.dice-movement-counter-value') return this.value; return null; }
    }
    for (const id of ['diceRoulette', 'multiDiceRoulette', 'rouletteButton', 'inventoryButton', 'itemRouletteName']) nodes.set(id, new Element(id));
    nodes.get('itemRouletteName').parentElement = new Element();
    const audio = () => ({ currentTime: 0, pause() {}, play: () => Promise.resolve(), addEventListener() {}, removeEventListener() {} });
    const animation = { gameplayScale: .52, duration: count => 200 + (count - 1) * 60,
        createRenderer: () => ({ draw: (state, t) => state.phase === 'stopping' && t - state.stopped >= animation.duration(state.count) }) };
    const action = { isCurrent: () => currentAction, finish() {} };
    const context = {
        document: { getElementById: id => nodes.get(id), querySelector: () => null },
        performance: { now: () => time.now }, innerHeight: 393,
        setTimeout: time.setTimeout, clearTimeout: time.clearTimeout, requestAnimationFrame: time.requestAnimationFrame, cancelAnimationFrame: time.cancelAnimationFrame,
        DiceAnimation: animation, DiceStopMotion: { sample() {} }, diceSound: audio(), stopSound: audio(),
        GameActionInput: { get: () => action }, addEventListener() {}, removeEventListener() {},
        createOnlineSyncEventId: () => 'movement-test', applyOnlineCanonicalState: state => applied.push(state),
        showEventPopup: (...args) => errors.push(args),
        onlineGame: sync ? { isOnline: true, sync: { syncRoulette(request) { requests.push(request); return sync(request); } } } : null,
        Math: Object.assign(Object.create(Math), { random: () => 0 })
    };
    context.window = context;
    vm.runInNewContext(source, context);
    return { time, nodes, api: context.DiceGameUI, errors, requests, applied,
        stale() { currentAction = false; },
        async settle(id = 'diceRoulette') { for (let i = 0; i < 100; i++) { if (nodes.get(id).canvas.attributes['aria-label']?.startsWith('出目 ')) return; await time.frame(); } throw Error('Dice did not settle'); }
    };
}

test('normal movement waits for a stop, then advances exactly once after a full result second', async () => {
    const f = runtime(), moved = [];
    f.api.single(4, value => moved.push(value));
    await f.time.tick(5000); assert.deepEqual(moved, []);
    f.nodes.get('diceRoulette').button.click(); await f.settle();
    assert.equal(f.nodes.get('diceRoulette').button.hidden, true);
    assert.equal(f.nodes.get('diceRoulette').onclick, null);
    await f.time.tick(999); assert.deepEqual(moved, []);
    await f.time.tick(1); assert.deepEqual(moved, [4]);
    assert.equal(f.nodes.get('diceRoulette').style.display, 'none');
    await f.time.tick(5000); assert.deepEqual(moved, [4]);
});

test('the result second starts after the stopping animation, and result clicks cannot shorten it', async () => {
    const f = runtime(), moved = [];
    f.api.single(6, value => moved.push(value)); f.nodes.get('diceRoulette').button.click();
    await f.time.tick(2000); assert.deepEqual(moved, []);
    await f.settle(); f.nodes.get('diceRoulette').button.click(); f.nodes.get('diceRoulette').click();
    await f.time.tick(999); assert.deepEqual(moved, []);
    await f.time.tick(1); assert.deepEqual(moved, [6]);
});

for (const count of [1, 2, 3, 4, 5, 6, 8, 10]) test(`${count}-dice movement items use their confirmed sum and wait after the last die settles`, async () => {
    const f = runtime(), moved = [];
    f.api.multiple(count, sum => moved.push(sum), 1, true);
    f.nodes.get('multiDiceRoulette').button.click(); await flush(); await f.settle('multiDiceRoulette');
    assert.match(f.nodes.get('multiDiceRoulette').canvas.attributes['aria-label'], new RegExp('合計' + count * 6 + 'マス'));
    await f.time.tick(999); assert.deepEqual(moved, []);
    await f.time.tick(1); assert.deepEqual(moved, [count * 6]);
});

test('cancelling a pending result or replacing its view never starts an old movement', async () => {
    const f = runtime(), moved = [];
    f.api.single(4, value => moved.push(value)); f.nodes.get('diceRoulette').button.click(); await f.settle();
    f.api.cancelAll(); await f.time.tick(1000); assert.deepEqual(moved, []); assert.equal(f.time.timers.size, 0);
    f.api.single(2, value => moved.push(value)); f.nodes.get('diceRoulette').button.click(); await f.settle();
    f.api.single(5, value => moved.push(value)); f.nodes.get('diceRoulette').button.click(); await f.settle();
    await f.time.tick(1000); assert.deepEqual(moved, [5]);
});

test('hidden views and stale item actions do not run a delayed movement', async () => {
    const f = runtime(), moved = [];
    f.api.single(3, value => moved.push(value)); f.nodes.get('diceRoulette').button.click(); await f.settle();
    f.nodes.get('diceRoulette').style.display = 'none'; await f.time.tick(1000); assert.deepEqual(moved, []);
    f.api.multiple(2, value => moved.push(value), 1); f.nodes.get('multiDiceRoulette').button.click(); await flush(); await f.settle('multiDiceRoulette');
    f.stale(); await f.time.tick(1000); assert.deepEqual(moved, []);
});

test('online movement items wait for the server value, then auto advance without another request', async () => {
    let reply;
    const f = runtime(request => request.action === 'start' ? Promise.resolve({ ok: true }) : new Promise(resolve => reply = resolve)), moved = [];
    f.api.multiple(2, value => moved.push(value), 1); await flush(); f.nodes.get('multiDiceRoulette').button.click();
    await f.time.tick(3000); assert.deepEqual(moved, []);
    reply({ ok: true, value: [2, 5], state: { confirmed: true } }); await flush(); await f.settle('multiDiceRoulette');
    await f.time.tick(999); assert.deepEqual(moved, []);
    await f.time.tick(1); assert.deepEqual(moved, [7]);
    assert.deepEqual(f.requests.map(request => request.action), ['start', 'stop']); assert.equal(f.applied.length, 1);
});

test('remote movement confirmation still preserves the full result second', async () => {
    const f = runtime(), shown = [];
    const stop = f.api.single(null, value => shown.push(value), { remote: true });
    f.api.confirmRemote(); stop(3); await f.settle(); f.api.confirmRemote();
    await f.time.tick(999); assert.deepEqual(shown, []);
    await f.time.tick(1); assert.deepEqual(shown, [3]);
    f.api.remoteMulti({ action: 'stop', eventId: 'remote-item', value: [2, 4] }); await f.settle('multiDiceRoulette');
    await f.time.tick(999); assert.equal(f.nodes.get('multiDiceRoulette').style.display, 'block');
    await f.time.tick(1); assert.equal(f.nodes.get('multiDiceRoulette').style.display, 'none');
});

test('treasure bonus dice keep their existing explicit result confirmation', async () => {
    const f = runtime(), results = [];
    const view = f.api.treasureBonus('treasure', value => results.push(value)); await view.ready; await view.stop(); await f.settle();
    assert.deepEqual(results, [1]); await f.time.tick(5000); assert.equal(view.closed, false); assert.equal(f.time.timers.size, 0);
    view.confirm(); assert.equal(view.closed, true);
    f.api.remoteTreasureBonus({ action: 'stop', eventId: 'remote-treasure', value: [4] }); await f.settle();
    await f.time.tick(5000); assert.equal(f.nodes.get('diceRoulette').style.display, 'block');
    f.api.confirmRemote(); assert.equal(f.nodes.get('diceRoulette').style.display, 'none');
});

function undergroundResult(owner = true) {
    const time = clock(), dispatched = [];
    const start = underground.indexOf("        if (['rolling','diceResult'].includes(stage)) {");
    const end = underground.indexOf("        if (stage === 'foremanRolling'", start);
    assert.ok(start >= 0 && end > start);
    const context = { stage: 'diceResult', owner, generation: 1, busy: false, frame: 0, timer: 0,
        root: { hidden: false, querySelector: () => ({}) }, flow: { move: 4 }, latest: { undergroundFlow: { stage: 'diceResult' } },
        performance: { now: () => time.now }, cue() {},
        DiceAnimation: { gameplayScale: .52, createRenderer: () => ({ draw: (state, t) => t - state.stopped >= 200 }) }, DiceStopMotion: { sample() {} },
        setTimeout: time.setTimeout, clearTimeout: time.clearTimeout, requestAnimationFrame: time.requestAnimationFrame,
        click() { if (!context.busy && context.owner) dispatched.push('next'); }
    };
    context.window = context;
    vm.runInNewContext(underground.slice(start, end), context);
    return { time, context, dispatched, async settle() { for (let i = 0; i < 5; i++) await time.frame(); } };
}

test('underground movement automatically reveals direction choices after the result second', async () => {
    const f = undergroundResult(); await f.settle(); assert.equal(f.context.busy, true);
    f.context.click(); assert.deepEqual(f.dispatched, []);
    await f.time.tick(999); assert.deepEqual(f.dispatched, []);
    await f.time.tick(1); assert.deepEqual(f.dispatched, ['next']);
});

test('underground observers and replaced movement views cannot dispatch a delayed action', async () => {
    const observer = undergroundResult(false); await observer.settle(); await observer.time.tick(1000); assert.deepEqual(observer.dispatched, []);
    for (const change of [f => f.context.generation++, f => f.context.root.hidden = true, f => f.context.latest.undergroundFlow.stage = 'choose']) {
        const f = undergroundResult(); await f.settle(); change(f); await f.time.tick(1000); assert.deepEqual(f.dispatched, []);
    }
});
