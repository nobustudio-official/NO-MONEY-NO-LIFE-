const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const rules = require('../guidebook-rules');
const gifts = require('../special-reward-rules');
const read = name => fs.readFileSync(require.resolve('../' + name), 'utf8');

function fixture(itemId) {
    const state = { players: [0, 1, 2].map(i => ({ name: 'P' + i, money: 100000, inventory: [], magic: [], assets: [] })),
        currentTurn: 25, activePlayerIndex: 0, bossDefeatedCount: 1, guidebook: null, guidebookHistory: [false, false, false] };
    if (itemId === 30) assert.equal(rules.claim(state, 0), true);
    else { state.players[0].inventory.push(33); assert.equal(rules.registerSecondBook(state, 0), true); }
    return state;
}
function advance(state) {
    const view = state.guidebook.view;
    assert.equal(rules.act(state, 'next', { view: view.kind, page: view.page }), true);
}
function openTrade(state) {
    assert.equal(rules.act(state, 'read'), true);
    advance(state);
    assert.equal(state.guidebook.view.kind, 'intro');
    assert.deepEqual(state.guidebook.remaining, [3, 3, 3]);
    assert.deepEqual(state.guidebook.requestRemaining, [2, 2, 2]);
    advance(state);
}
function apply(state, buyer, amount) {
    state.activePlayerIndex = buyer;
    assert.equal(rules.canApply(state), true);
    assert.equal(rules.act(state, 'offer'), true);
    assert.equal(rules.act(state, 'apply', { amount }), true);
    advance(state);
}
for (const itemId of [30, 33]) {
    test(`book ${itemId}: reading starts trade, pays seller once and refunds other buyers`, () => {
        const state = fixture(itemId);
        openTrade(state);
        apply(state, 1, 30000); apply(state, 2, 40000);
        state.activePlayerIndex = 0; rules.beginTurn(state);
        assert.equal(state.guidebook.view.kind, 'offers');
        assert.equal(rules.act(state, 'sell', { buyer: 1 }), true);
        assert.equal(rules.act(state, 'sell', { buyer: 1 }), false);
        assert.deepEqual(state.players.map(p => p.money), [130000, 70000, 100000]);
        assert.deepEqual(state.players.map(p => p.inventory), [[], [itemId], []]);
        assert.equal(state.guidebook.ownerIndex, 1);
        assert.equal(state.guidebook.view.refundedCount, 1);
        while (state.guidebook.view) advance(state);
        assert.equal(state.players[1].inventory.includes(itemId === 30 ? 33 : 30), false);
    });
    test(`book ${itemId}: rejection returns all escrow and keeps the owner's book`, () => {
        const state = fixture(itemId); openTrade(state); apply(state, 1, 35000);
        state.activePlayerIndex = 0; rules.beginTurn(state);
        assert.equal(rules.act(state, 'reject'), true);
        assert.deepEqual(state.players.map(p => p.money), [100000, 100000, 100000]);
        assert.deepEqual(state.players[0].inventory, [itemId]);
    });
    test(`book ${itemId}: expiry counts once per player turn, removes the right item and refunds`, () => {
        const state = fixture(itemId); state.players[0].inventory.push(itemId === 30 ? 33 : 30);
        openTrade(state); apply(state, 1, 30000);
        for (let turn = 25; turn < 28; turn++) for (let player = 0; player < 3; player++) {
            state.currentTurn = turn; state.activePlayerIndex = player;
            const expired = rules.endTurn(state);
            const after = JSON.stringify(state);
            assert.equal(rules.endTurn(state), false);
            assert.equal(JSON.stringify(state), after);
            assert.equal(expired, turn === 27 && player === 2);
        }
        assert.equal(state.guidebook.view.kind, 'expired');
        assert.deepEqual(state.players[0].inventory, [itemId === 30 ? 33 : 30]);
        assert.deepEqual(state.players.map(p => p.money), [100000, 100000, 100000]);
    });
    test(`book ${itemId}: confiscation is checked against the right item`, () => {
        const state = fixture(itemId); openTrade(state); apply(state, 1, 30000);
        state.players[0].inventory = [itemId === 30 ? 33 : 30];
        assert.equal(rules.clearIfConfiscated(state).refunds.length, 1);
        assert.equal(state.players[1].money, 100000);
        assert.equal(state.guidebook.ownerIndex, null);
        assert.deepEqual(state.players[0].inventory, [itemId === 30 ? 33 : 30]);
    });
}
test('book 2 respects seals, underground status, applicant eligibility and price steps', () => {
    const state = fixture(33);
    for (const flag of ['itemSealedThisTurn', 'underground']) {
        state.players[0][flag] = true;
        assert.equal(rules.act(state, 'read'), false);
        delete state.players[0][flag];
    }
    openTrade(state); state.activePlayerIndex = 1;
    for (const flag of ['underground', 'skipTurn', 'jobTurnsRemaining']) {
        state.players[1][flag] = true; assert.equal(rules.canApply(state), false); delete state.players[1][flag];
    }
    assert.equal(rules.act(state, 'offer'), true);
    for (const amount of [0, 29999, 31000, 105000]) assert.equal(rules.act(state, 'apply', { amount }), false);
    assert.equal(state.players[1].money, 100000);
});
test('book 2 can be read again by a buyer without resetting expiry or request counts', () => {
    const state = fixture(33); openTrade(state); apply(state, 1, 30000);
    state.activePlayerIndex = 0; rules.beginTurn(state); rules.act(state, 'sell', { buyer: 1 });
    while (state.guidebook.view) advance(state);
    const remaining = state.guidebook.remaining.slice();
    state.activePlayerIndex = 1; assert.equal(rules.act(state, 'read'), true); advance(state);
    assert.equal(state.guidebook.view, null); assert.deepEqual(state.guidebook.remaining, remaining);
    assert.deepEqual(state.guidebookHistory, [false, false, false]);
});
test('the real turn-25 gift delivers book 2 that can enter its trade flow', () => {
    const state = fixture(33); state.players[0].inventory = []; state.guidebook = null;
    state.players[1].money = state.players[2].money = 200000;
    gifts.beginTurn(state, p => p.money);
    for (let page = 0; page < 3; page++) assert.equal(gifts.act(state, 'next', { page }), true);
    for (const itemId of [33, 3]) { assert.equal(gifts.act(state, 'claim', { itemId }), true); assert.equal(gifts.completeClaim(state), true); }
    assert.equal(rules.registerSecondBook(state, 0), true); openTrade(state);
    assert.deepEqual(state.players[0].inventory, [33, 3]);
});

function gameRuntime() {
    const source = read('game.js');
    const context = { players: fixture(33).players, currentTurn: 25, currentPlayer: 0, bossDefeatedCount: 1, console,
        GuidebookRules: rules, SpecialRewardRules: gifts, localSave: null, diceMovementState: { active: false },
        document: { getElementById: () => ({}) },
        OfflineDividends: {}, getPlayerCharacterIcon: () => 'icon', renderPlayers() {},
        syncOnlineScreenView() {}, refreshShortestPathToBoss() {}, showInventoryPopup() {},
        centerPlayerOnMap(index, mode, done) { done?.(); },
        beginPlayerTurn() {}, finishTurn() {},
        GuidebookUI: { reset() {}, renderSpecialReward() {}, render(view, options) { context.view = view; context.ui = options; }, announceWithdrawals() {} } };
    context.players[0].inventory = [33]; context.window = context;
    vm.createContext(context);
    vm.runInContext(source.slice(source.indexOf('    let offlineGuidebook = null;'), source.indexOf('    let activeHatatakiFlow = null;')), context);
    vm.runInContext(source.slice(source.indexOf('    const guidebookState = () =>'), source.indexOf('    window.offlineBridgeMuggingPending = null;')), context);
    context.renderTurn = () => vm.runInContext('renderGuidebook(offlineGuidebookState())', context);
    return { context, eval: code => vm.runInContext(code, context) };
}
test('the real inventory route and close-reading action display book 2 trade introduction', async () => {
    const game = gameRuntime(), c = game.context;
    c.player = c.players[0]; c.itemId = 33; c.closeInventoryForAction = () => {};
    const source = read('game.js'), start = source.indexOf('                if (Number(itemId) === 33) {', source.indexOf('function showInventoryPopup'));
    game.eval('(function(){' + source.slice(start, source.indexOf('                if (Number(itemId) === 29)', start)) + '})()');
    assert.equal(c.view.kind, 'choice'); assert.equal(c.ui.book.itemId, 33);
    await c.ui.dispatch('read', {}); assert.equal(c.view.kind, 'reading');
    await c.ui.dispatch('next', { view: 'reading' }); assert.equal(c.view.kind, 'intro');
    assert.equal(c.ui.book.itemId, 33); assert.equal(game.eval('offlineGuidebook'), null);
});
test('book 2 and the original book retain independent states and pending views take priority', async () => {
    const game = gameRuntime(), c = game.context;
    assert.equal(c.claimOfflineGuidebook(0), true);
    const original = JSON.stringify(game.eval('offlineGuidebook'));
    c.chooseGuidebook(c.players[0], 33); await c.ui.dispatch('read', {}); await c.ui.dispatch('next', { view: 'reading' });
    assert.equal(JSON.stringify(game.eval('offlineGuidebook')), original);
    assert.equal(game.eval('offlineGuidebookState().guidebook.itemId'), 33);
    await c.ui.dispatch('next', { view: 'intro' });
    c.chooseGuidebook(c.players[0]); assert.equal(c.view.kind, 'choice');
    assert.equal(rules.itemIdFor(c.ui.book), 30);
});
test('the saved second-book state survives restoration, with old saves defaulting to empty', () => {
    const game = gameRuntime(), c = game.context;
    c.chooseGuidebook(c.players[0], 33);
    const source = read('game.js');
    const begin = source.indexOf('        flows: { guidebook: offlineGuidebook, secondGuidebook:');
    const end = source.indexOf('            guidebookWithdrawalsSeen,', begin);
    const fields = source.slice(begin + '        flows: { '.length, end);
    const saved = JSON.parse(JSON.stringify(game.eval('({' + fields + '})')));
    const restoreStart = source.indexOf('    offlineGuidebook = flow.guidebook;');
    const restoreEnd = source.indexOf('    offlineSpecialReward = flow.specialReward;', restoreStart);
    c.flow = saved; game.eval(source.slice(restoreStart, restoreEnd));
    assert.equal(game.eval('offlineSecondGuidebook.itemId'), 33);
    c.flow = { guidebook: null }; game.eval(source.slice(restoreStart, restoreEnd));
    assert.equal(game.eval('offlineSecondGuidebook'), null);
});
// Layout is intentionally absent: this checks the real UI's actions and text,
// while the unchanged CSS remains responsible for its rendered geometry.
class UiElement {
    constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.style = { setProperty() {} }; this.classes = new Set();
        this.classList = { add: (...s) => s.forEach(x => this.classes.add(x)), remove: (...s) => s.forEach(x => this.classes.delete(x)), contains: x => this.classes.has(x) }; }
    set className(value) { this.classes = new Set(value.split(/\s+/).filter(Boolean)); }
    get className() { return [...this.classes].join(' '); }
    set textContent(value) { this.replaceChildren(); this.text = String(value); }
    get textContent() { return (this.text || '') + this.children.map(c => c.textContent).join(''); }
    get childNodes() { return this.children; }
    get isConnected() { return this.tag === 'body' || Boolean(this.parentNode?.isConnected); }
    append(...nodes) { nodes.forEach(node => { node.parentNode = this; this.children.push(node); }); }
    replaceChildren() { this.children = []; this.text = ''; }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(node => node !== this); this.parentNode = null; }
    setAttribute(key, value) { this[key] = value; }
    matches(selector) { return selector.split(',').some(x => { x = x.trim(); return x.startsWith('.') ? this.classes.has(x.slice(1)) : x.startsWith('#') ? this.id === x.slice(1) : this.tag === x; }); }
    querySelectorAll(selector) { return this.children.flatMap(c => [...(c.matches(selector) ? [c] : []), ...c.querySelectorAll(selector)]); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    closest(selector) { return this.matches(selector) ? this : this.parentNode?.closest(selector) || null; }
    getBoundingClientRect() { return { x: 0, y: 0, left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }; }
}
function uiRuntime() {
    const body = new UiElement('body'), events = [];
    const context = { document: { body, createElement: tag => new UiElement(tag), querySelector: s => body.querySelector(s) },
        ResizeObserver: class { observe() {} disconnect() {} }, requestAnimationFrame: () => 1, cancelAnimationFrame() {},
        addEventListener() {}, removeEventListener() {}, clearTimeout() {}, console, GuidebookRules: rules,
        ITEM_CONTENTS: require('../data.js').ITEM_CONTENTS, GameSE: { play: name => { events.push(name); return Promise.resolve(); } } };
    context.window = context; vm.createContext(context); vm.runInContext(read('guidebook-ui.js'), context);
    return { api: context.GuidebookUI, body, events };
}
for (const itemId of [30, 33]) test(`the real book ${itemId} reading close button displays the trade intro`, async () => {
    const state = fixture(itemId), ui = uiRuntime();
    assert.equal(rules.act(state, 'read'), true);
    const options = { players: state.players, active: 0, book: state.guidebook, icon: () => 'icon', control: true, online: false, turnKey: '25:0',
        marketOutcomeAt18: 'crash', marketEventTurn: 18, back() {}, async dispatch(action, fields) {
            assert.equal(rules.act(state, action, fields), true);
            ui.api.render(state.guidebook.view, options);
        } };
    ui.api.render(state.guidebook.view, options);
    const text = ui.body.textContent;
    assert.equal(text.includes('この攻略本は詐欺アイテムです。'), itemId === 33);
    assert.equal(text.includes('デフレ'), itemId === 30);
    const close = ui.body.querySelectorAll('button').find(button => button.textContent === '閉じる');
    await close.onclick();
    assert.equal(state.guidebook.view.kind, 'intro');
    assert.ok(ui.body.textContent.includes((itemId === 33 ? '攻略本2' : '攻略本') + 'の売買イベント発生'));
    assert.ok(ui.body.textContent.includes('最低価格：30,000G'));
    assert.ok(ui.events.includes('guidebookAnnouncement'));
    ui.api.reset();
});
test('real turn-end handling expires both books in sequence without double-counting or losing refunds', async () => {
    const game = gameRuntime(), c = game.context;
    c.claimOfflineGuidebook(0);
    c.chooseGuidebook(c.players[0], 33); await c.ui.dispatch('read', {}); await c.ui.dispatch('next', { view: 'reading' }); await c.ui.dispatch('next', { view: 'intro' });
    const first = game.eval('offlineGuidebook'), second = game.eval('offlineSecondGuidebook');
    for (const [book, amount] of [[first, 30000], [second, 40000]]) {
        book.remaining = [0, 0, 1]; book.requestRemaining = [0, 0, 0];
        book.offers = [{ buyer: 1, amount, prepaid: true }]; c.players[1].money -= amount;
    }
    c.currentPlayer = 2; c.currentTurn = 27;
    const source = read('game.js'), start = source.indexOf('    const guidebook = offlineGuidebookState();', source.indexOf('function finishTurn('));
    const end = source.indexOf('    const collapse = window.bridgeCollapseState;', start);
    const endBooks = () => game.eval('(function(){const handoffReady = true;' + source.slice(start, end) + 'return false;})()');
    assert.equal(endBooks(), undefined); assert.equal(c.view.kind, 'expired'); assert.equal(first.ownerIndex, null);
    await c.ui.dispatch('next', { view: 'expired' });
    assert.equal(endBooks(), undefined); assert.equal(second.ownerIndex, null);
    await c.ui.dispatch('next', { view: 'expired' });
    assert.equal(endBooks(), false);
    assert.deepEqual(c.players.map(p => p.money), [100000, 100000, 100000]);
    assert.deepEqual(c.players[0].inventory, []);
});
test('the real special receipt displays and dispatches the green car, then closes after both rewards', async () => {
    const ui = uiRuntime(), state = fixture(33);
    state.players[0].inventory = [];
    state.specialReward = { status: 'receiving', recipientIndex: 0, page: 2, claimed: [], claiming: null };
    const context = { players: state.players, active: 0, icon: () => 'icon', control: true, turnKey: '25:0',
        async dispatchGift(action, fields) { assert.equal(gifts.act(state, action, fields), true); } };
    ui.api.renderSpecialReward(state.specialReward, context);
    assert.deepEqual(ui.body.querySelectorAll('.bf-total').map(e => e.textContent), ['攻略本2', 'グリーン車']);
    let buttons = ui.body.querySelectorAll('button');
    await buttons[1].onclick(); await buttons[1].onclick();
    assert.equal(state.specialReward.claiming, 3);
    gifts.completeClaim(state); ui.api.renderSpecialReward(state.specialReward, context);
    assert.equal(ui.body.querySelectorAll('button')[1].disabled, true);
    await ui.body.querySelectorAll('button')[0].onclick(); gifts.completeClaim(state);
    ui.api.renderSpecialReward(state.specialReward, context);
    assert.deepEqual(state.players[0].inventory, [3, 33]);
    assert.equal(ui.body.querySelector('.special-reward-layer'), null);
});
test('the receipt keeps a legacy paid transport card disabled', () => {
    const ui = uiRuntime();
    ui.api.renderSpecialReward({ status: 'receiving', claimed: [2], claiming: null },
        { players: fixture(33).players, active: 0, icon: () => 'icon', control: true, turnKey: 'legacy', dispatchGift: async () => {} });
    assert.equal(ui.body.querySelectorAll('button')[1].disabled, true);
    assert.equal(ui.body.querySelectorAll('.special-reward-card')[1].classList.contains('is-claimed'), true);
    ui.api.reset();
});
