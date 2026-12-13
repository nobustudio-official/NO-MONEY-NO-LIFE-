const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = name => fs.readFileSync(require.resolve('../' + name), 'utf8');
const ceremonyRules = require('../boss-ceremony-rules');
const battleRules = require('../boss-battle-rules');
const missionRules = require('../mission-rules');
const battleSource = read('battle-ui.js');
const flow = battleSource.slice(battleSource.indexOf('async function showOfflineBossAftermath('),
    battleSource.indexOf('    function startSharedBattle('));

// Minimal DOM and virtual clock: exercise production receipts and transition calls,
// without a browser, audio device, or any saved match.
class Element {
    constructor(tag) {
        this.tag = tag; this.children = []; this.parentNode = null; this.dataset = {};
        this.style = { setProperty() {} }; this.hidden = false; this.disabled = false;
        const classes = new Set();
        this.classList = { add: (...items) => items.forEach(item => classes.add(item)),
            remove: (...items) => items.forEach(item => classes.delete(item)), contains: item => classes.has(item) };
        Object.defineProperty(this, 'className', { set(value) { classes.clear(); value.split(/\s+/).filter(Boolean).forEach(item => classes.add(item)); } });
    }
    get parentElement() { return this.parentNode; }
    set innerHTML(html) {
        this.replaceChildren();
        const stack = [this];
        for (const match of html.matchAll(/<\/?([\w-]+)([^>]*)>/g)) {
            if (match[0].startsWith('</')) { stack.pop(); continue; }
            const child = new Element(match[1]);
            child.className = /class="([^"]*)"/.exec(match[2])?.[1] || '';
            child.hidden = /\bhidden\b/.test(match[2]);
            stack.at(-1).append(child);
            if (!['img', 'input', 'br', 'hr'].includes(child.tag)) stack.push(child);
        }
    }
    append(...children) { children.forEach(child => { child.parentNode = this; this.children.push(child); }); }
    replaceChildren() { this.children.forEach(child => { child.parentNode = null; }); this.children = []; }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this); this.parentNode = null; }
    matches(selector) { return selector.split(',').some(part => {
        const atom = part.trim();
        if (atom.startsWith('.')) return this.classList.contains(atom.slice(1));
        if (atom.startsWith('#')) return this.id === atom.slice(1);
        return this.tag === atom;
    }); }
    closest(selector) { return this.matches(selector) ? this : this.parentNode?.closest(selector) || null; }
    querySelectorAll(selector) { return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    addEventListener() {}
}

async function run({ fault = '', ownsBlizzard = false, fallbackPauseFails = false } = {}) {
    let now = 0, sequence = 0, openingCalls = 0, settled = false, fallbackPauses = 0;
    const tasks = new Map(), warnings = [], uncaught = [];
    const player = { name: 'ソロ', characterId: 1, money: 300000, magic: ownsBlizzard ? [1, 2] : [1], inventory: [], bossDamage: 3000, position: 7 };
    const players = [player], body = new Element('body');
    const schedule = (callback, delay = 0) => { const id = ++sequence; tasks.set(id, { at: now + delay, callback }); return id; };
    const context = {
        document: { body, createElement: tag => new Element(tag), querySelector: selector => body.querySelector(selector), getElementById: () => null },
        console: { warn: (...args) => warnings.push(args.map(String).join(' ')), error: (...args) => uncaught.push(args.map(String).join(' ')) },
        setTimeout: schedule, clearTimeout: id => tasks.delete(id),
        requestAnimationFrame: callback => schedule(callback, 16), cancelAnimationFrame: id => tasks.delete(id),
        Audio: class { play() { return Promise.resolve(); } pause() {
            if (player.money > 300000) { fallbackPauses++; if (fallbackPauseFails) throw Error('pause failure'); }
        } },
        PLAYER_CONTENTS: { 1: { icon: 'player.webp' } },
        BossCeremonyRules: ceremonyRules, players, bossDefeatedCount: 0, currentBossId: 1,
        currentBossSquareId: 7, previousBossSquareId: null, bossFirstPlayer: player, bossRewardGiven: false, activeBattle: {},
        mapData: [{ id: 7, next: [8] }, { id: 8, next: [7] }],
        BOSS_CONTENTS: { 1: { hp: 3000, reward: 50000 }, 2: { hp: 3500 } },
        getCurrentBossRewards: () => battleRules.rewards({ players, bossFirstPlayerIndex: 0 }, { reward: 50000 }, 0),
        GameSE: { play: () => Promise.resolve(), playLocal: audio => audio.play(), stop(audio) {
            if (fault === 'audio-stop' && player.money > 300000) throw Error('audio stop failure');
            audio.pause();
        } },
        updatePlayerStatusUI() { if (fault === 'hud') throw Error('HUD update failure'); },
        renderPlayers() { if (fault === 'players') throw Error('player rendering failure'); },
        Missions: { unlock: all => all.forEach(missionRules.unlock), isUnlocked: p => Boolean(p.missions) },
        setupBGM() {}, bossVictoryBGM: {}, bossVictoryBGMGain: null, setBossVictoryBGMGain() {},
        hideLayer() {}, renderMap() {}, selectBossSquare: async () => ({ id: 8 }),
        BossOpening: { show(options) { openingCalls++; assert.equal(options.nextBoss, true); assert.equal(options.square.id, 8); return Promise.resolve(); } },
        resumeMapBGM() {}, finishTurn() {},
        showEventPopup(title, message) { uncaught.push(title + ': ' + message); },
        getComputedStyle: () => ({ fontSize: '14px' })
    };
    context.window = context;
    vm.createContext(context);
    vm.runInContext(read('boss-aftermath.js'), context);
    vm.runInContext(flow, context);
    context.showOfflineBossAftermath(player, context.BOSS_CONTENTS[1]).then(() => { settled = true; }, error => uncaught.push(String(error)));
    body.querySelector('.bf-next').onclick();
    const goldButton = body.querySelector('.bf-receive');
    try { goldButton.onclick(); goldButton.onclick(); } catch (error) { uncaught.push(String(error)); }
    let giftButton;
    for (let step = 0; step < 70; step++) {
        if (ownsBlizzard === false && body.querySelector('.bf-main')?.querySelector('h1')?.textContent === 'ドロップ魔法受取') {
            const button = body.querySelector('.bf-receive');
            if (button && button !== giftButton) { giftButton = button; button.onclick(); button.onclick(); }
        }
        now += 50;
        for (const [id, task] of [...tasks]) if (task.at <= now) {
            tasks.delete(id);
            try { task.callback(now); } catch (error) { uncaught.push(String(error)); }
        }
        await new Promise(resolve => setImmediate(resolve));
    }
    return { player, openingCalls, settled, warnings, uncaught, fallbackPauses, body };
}

for (const ownsBlizzard of [false, true]) {
    for (const fault of ['', 'hud', 'players', 'audio-stop']) {
        test(`solo first-boss receipt reaches the next lottery once: ${fault || 'normal'}, Blizzard owned=${ownsBlizzard}`, async () => {
            const result = await run({ fault, ownsBlizzard });
            assert.deepEqual(result.uncaught, []);
            assert.equal(result.openingCalls, 1);
            assert.equal(result.settled, true);
            assert.equal(result.player.money, 430000, 'double taps must not pay twice');
            assert.deepEqual(result.player.magic, [1, 2], 'Blizzard must be granted at most once');
            assert.deepEqual(result.player.inventory, []);
            assert.equal(result.body.querySelector('#boss-aftermath'), null);
            if (fault === 'hud' || fault === 'players' || fault === 'audio-stop' && !ownsBlizzard) assert.ok(result.warnings.length);
        });
    }
}
test('even a failed native-audio fallback cannot retain the claimed Blizzard screen', async () => {
    const result = await run({ fault: 'audio-stop', fallbackPauseFails: true });
    assert.deepEqual(result.uncaught, []);
    assert.equal(result.openingCalls, 1);
    assert.equal(result.settled, true);
    assert.equal(result.player.money, 430000);
    assert.deepEqual(result.player.magic, [1, 2]);
    assert.ok(result.fallbackPauses > 0);
});
