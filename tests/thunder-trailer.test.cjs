const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function runtime(search = '') {
    const window = { location: { search }, document: {} };
    const clock = { now: () => 1000 };
    const context = vm.createContext({ window, URLSearchParams, Date: clock, console });
    for (const name of ['battle-effects', 'battle-effects/common', 'battle-effects/casting-circle',
        'battle-effects/thunder-css', 'battle-effects/thunder-trailer', 'battle-motion']) {
        const filename = require.resolve('../' + name + '.js');
        vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename });
    }
    return { window, clock, effects: window.BattleEffects, motion: window.BattleMotion };
}

test('the specified thunder is the default and keeps the shared clock and other spells', () => {
    const standard = runtime('').effects;
    const { effects, motion } = runtime('?room=1&thunder=trailer');
    const server = require('../battle-effects.js');
    assert.equal(standard.getSpell(3).effect, 'thunder-trailer');
    assert.equal(server.getSpell(3).effect, 'thunder-trailer');
    assert.equal(typeof standard.effects['thunder-trailer'], 'function');
    assert.equal(effects.getSpell(3).effect, 'thunder-trailer');
    assert.equal(standard.getSpell(3).castingColor, '#756cff');
    assert.equal(standard.getSpell(3).castingInk, '#d4f5ff');
    assert.equal(standard.getSpell(3).hitMotion, 'shock-down');
    assert.deepEqual({ ...motion.timingFor(3) }, { release: 460, impact: 600, duration: 1530 });
    assert.deepEqual({ ...motion.timingFor(3) }, server.getTiming(3));
    for (const spell of Object.values(server.spells)) {
        if (spell.magicId !== 3) assert.deepEqual({ ...effects.getSpell(spell.magicId) }, { ...spell });
    }
});

function recordingContext() {
    const stack = [];
    return {
        globalAlpha: 1, globalCompositeOperation: 'source-over', lines: [], origins: [], strokes: [], scales: [], gradients: [], alphas: [],
        save() { stack.push([this.globalAlpha, this.globalCompositeOperation]); },
        restore() { [this.globalAlpha, this.globalCompositeOperation] = stack.pop(); },
        translate(...xy) { this.origins.push(xy); },
        moveTo(x, y) { this.start = [x, y]; },
        lineTo(x, y) { this.lines.push([...this.start, x, y]); },
        createRadialGradient(...args) { this.gradients.push(args); return { addColorStop() {} }; },
        clearRect() { this.lines.length = this.origins.length = this.strokes.length = 0; },
        beginPath() {}, stroke() { this.strokes.push([this.strokeStyle, this.lineWidth]); this.alphas.push(this.globalAlpha); }, scale(...xy) { this.scales.push(xy); }, setTransform() {}, fillRect() {},
        rotate() {}, arc() {}, fill() {}, closePath() {},
        get depth() { return stack.length; }
    };
}

test('all six bolts converge at the restored low foot height and never travel from the caster', () => {
    const { effects } = runtime();
    const spell = effects.getSpell(3), timing = effects.getTiming(3);
    const ctx = recordingContext();
    // No caster position is needed, even when the target changes sides.
    for (const x of [300, 80]) {
        const scene = { to: { x, y: 130 }, targetGround: { x, y: 185 }, unit: 10 };
        const paint = t => effects.effects[spell.effect](ctx, scene, t, spell, timing);
        for (const t of [0, timing.release, timing.impact - 1, timing.duration]) paint(t);
        assert.equal(ctx.origins.length, 0);
        paint(timing.impact);
        assert.deepEqual(ctx.origins, [[x, 177.5]]);
        for (let i = 0; i < 6; i++) {
            const bolt = ctx.lines.slice(18 * i, 18 * (i + 1));
            assert.ok(bolt[0][1] <= -177.5);
            assert.ok(bolt.every(([, y1, , y2]) => y1 < y2));
            assert.ok(Math.abs(bolt.at(-1)[2]) < 16);
            assert.equal(bolt.at(-1)[3], 0);
        }
        assert.equal(ctx.lines.length, 6 * 18 + 51, 'six segmented bolts and 51 sparks');
        assert.equal(ctx.strokes.length, 6 * 18 * 3 + 51);
        assert.deepEqual(ctx.strokes.slice(0, 3).map(([color]) => color), ['#5866ff64', '#87bfff9e', '#fffdfb']);
        assert.equal(ctx.strokes[2 * 18 * 3 + 2][1], 7, 'one bolt has a thicker white core');
        assert.equal(ctx.strokes[2][1], 7 * .46);
        assert.equal(ctx.strokes.at(-1)[0], '#bfeaff');
        assert.equal(ctx.depth, 0);
        assert.equal(ctx.globalCompositeOperation, 'source-over');
        assert.equal(ctx.globalAlpha, 1);
        ctx.clearRect();
    }
});

test('battle clock triggers one impact, cleans up and honours reduced motion', async () => {
    const { window, clock, motion } = runtime();
    const ctx = recordingContext(), canvas = { getContext: () => ctx };
    const box = (left, width) => ({ getBoundingClientRect: () => ({ left, top: 0, bottom: 200, width, height: 200 }) });
    const nodes = { '.battle-field': box(0, 400), '.battle-effects-layer': canvas,
        '[data-battle-actor="player"] img': box(10, 100), '[data-battle-actor="enemy"] img': box(250, 100) };
    const popup = { querySelector: s => nodes[s], isConnected: true, classList: { add() {}, remove() {} } };
    const timers = new Map();
    let frame, now = 1000, hits = 0;
    clock.now = () => now;
    window.requestAnimationFrame = fn => { frame = fn; return 1; };
    window.cancelAnimationFrame = () => { frame = null; };
    window.setTimeout = (fn, delay) => { timers.set(fn, now + delay); return fn; };
    window.clearTimeout = fn => timers.delete(fn);
    function advance(t) {
        now = t;
        for (const [fn, due] of timers) if (due <= t) { timers.delete(fn); fn(); }
        frame?.();
    }
    const player = motion.create(popup);
    const cast = () => player.play({ magicId: 3, onImpact: () => hits++ });
    const first = cast();
    advance(1599);
    assert.equal(hits, 0);
    assert.equal(ctx.origins.length, 1); // casting circle only
    advance(1600);
    assert.equal(hits, 1);
    assert.deepEqual(ctx.origins.at(-1), [300, 184.5]);
    nodes['.battle-field'].getBoundingClientRect = box(0, 600).getBoundingClientRect;
    nodes['[data-battle-actor="enemy"] img'] = box(430, 100);
    advance(1700);
    assert.deepEqual(ctx.origins.at(-1), [480, 180.75]);
    advance(2530);
    assert.equal((await first).cancelled, false);
    assert.equal(frame, null);
    assert.equal(ctx.lines.length, 0);
    assert.equal(ctx.depth, 0);
    const interrupted = cast();
    advance(2640);
    player.cancel();
    assert.equal((await interrupted).cancelled, true);
    assert.equal(timers.size, 0);
    window.matchMedia = () => ({ matches: true });
    const reduced = cast();
    advance(3240);
    assert.equal(hits, 2);
    assert.equal(frame, null);
    advance(4170);
    assert.equal((await reduced).cancelled, false);
    player.destroy();
});

test('legacy scenes without a ground anchor retain a usable impact point', () => {
    const { effects } = runtime();
    const spell = effects.getSpell(3), timing = effects.getTiming(3), ctx = recordingContext();
    effects.effects[spell.effect](ctx, { to: { x: 300, y: 130 }, unit: 10 }, timing.impact, spell, timing);
    assert.deepEqual(ctx.origins, [[300, 130]]);
    assert.equal(ctx.lines.length, 6 * 18 + 51);
    assert.equal(ctx.depth, 0);
});


test('thunder landing stays above the lower HUD and field clipping for either target', () => {
    const { effects } = runtime(), spell = effects.getSpell(3), timing = effects.getTiming(3);
    for (const x of [80, 300]) {
        for (const scene of [
            { height: 243, thunderImpactBottom: 200, targetGround: { x, y: 245 }, unit: 20 },
            { height: 200, targetGround: { x, y: 245 }, unit: 10 },
            { height: 180, thunderImpactBottom: 140, targetGround: { x, y: 175 }, unit: 14 }
        ]) {
            const ctx = recordingContext();
            effects.effects[spell.effect](ctx, scene, timing.impact, spell, timing);
            const [actualX, y] = ctx.origins[0];
            assert.equal(actualX, x);
            const bottom = scene.thunderImpactBottom ?? scene.height;
            assert.ok(y <= bottom - scene.unit);
            const scale = scene.unit / 48, room = (bottom - y) / scale * .75;
            for (const [,y1,,y2] of ctx.lines.slice(6 * 18)) {
                assert.ok(y1 <= room && y2 <= room, 'forward sparks stay clear of the HUD');
            }
            assert.ok(y < scene.targetGround.y);
            for (let i = 0; i < 6; i++) assert.equal(ctx.lines[18 * i + 17][3], 0);
        }
    }
});


test('the low strike keeps a round core and softly projects forward sparks clear of the HUD', () => {
    const { effects } = runtime(), spell = effects.getSpell(3), timing = effects.getTiming(3);
    for (const elapsed of [0, 80, 250, 600]) {
        const ctx = recordingContext();
        const scene = { unit: 10, height: 200, thunderImpactBottom: 160,
            targetGround: { x: 300, y: 190 }, to: { x: 300, y: 104 } };
        effects.effects[spell.effect](ctx, scene, timing.impact + elapsed, spell, timing);
        assert.deepEqual(ctx.origins, [[300, 150]], 'landing stays at the restored low height');
        assert.equal(ctx.gradients[0][5], 430, 'original horizontal glow size');
        assert.ok(ctx.scales[1][0] === 1 && ctx.scales[1][1] > 0 && ctx.scales[1][1] < 1);
        assert.ok(ctx.gradients[1][5] > 0 && ctx.gradients[1][5] < 42, 'small round landing core');
        const sparks = ctx.lines.slice(6 * 18), alphas = ctx.alphas.slice(6 * 18 * 3);
        assert.ok(sparks.every(([,y1,,y2]) => y1 <= 36 && y2 <= 36));
        assert.ok(alphas.some(alpha => alpha < Math.max(...alphas)), 'forward particles fade gradually');
        assert.equal(ctx.depth, 0);
    }
});
