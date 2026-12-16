const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { controller, copy } = require('../local-match-save');
const economy = require('../economy');
const underground = require('../underground-rules');
const treasure = require('../treasure-rules');
const data = require('../data');

const { ASSET_CONTENTS: assets, ASSET_BOXES: branches, ITEM_CONTENTS: items,
    MAGIC_CONTENTS: magic, POWER_CONTENTS: power, SHOP_BOXES: shops, TREASURE_BOXES: chests } = data;
const source = name => fs.readFileSync(require.resolve('../' + name + '.js'), 'utf8');
const inflation = Math.log2(1.5);
const deflation = -1;
const normalize = value => JSON.parse(JSON.stringify(value));

// First asset ID from each original price tier, followed by the new terms.
const tiers = [
    [5000, 10000, 30, 3000], [7, 20000, 25, 5000], [6, 30000, 20, 6000],
    [12, 40000, 20, 8000], [5, 50000, 20, 10000], [4, 60000, 20, 12000],
    [10, 70000, 20, 14000], [52, 80000, 20, 16000], [3, 90000, 20, 18000],
    [1, 100000, 20, 20000], [2, 150000, 15, 22500], [16, 180000, 15, 27000],
    [148, 200000, 15, 30000], [8, 320000, 10, 32000], [99, 350000, 10, 35000],
    [178, 380000, 10, 38000], [50, 400000, 10, 40000], [15, 850000, 5, 42500],
    [57, 900000, 5, 45000], [36, 950000, 5, 47500], [29, 1000000, 5, 50000]
];
const itemPrices = {
    1:15000, 2:30000, 3:55000, 4:80000, 5:110000, 8:85000, 14:150000,
    17:120000, 18:130000, 19:400000, 20:12000, 21:200000, 22:300000, 23:75000,
    24:85000, 25:135000, 26:80000, 27:65000, 28:75000, 29:100000, 31:65000, 32:85000
};
const magicPrices = { 1:1000, 2:45000, 3:85000, 4:160000, 5:250000, 6:235000, 7:75000, 8:330000 };

function player(overrides = {}) {
    return { name: 'A', characterId: 1, magicPower: 1000, position: 139, money: 100000,
        assets: [], inventory: [], magic: [], ...overrides };
}

function match(actor, maxTurns = 30) {
    return { players: [actor], maxTurns, currentTurn: maxTurns - 2, currentPlayer: 0,
        remainingSteps: 0, boss: { id: 1, hp: 800, squareId: 139, defeatedCount: 0 },
        assetOwners: {}, dividends: {}, world: {}, flows: {} };
}

function localGame({ actor = player(), maxTurns = 30, exponent = 0, squareType = 'shop' } = {}) {
    const checkpoints = [], players = [actor];
    let panel;
    const context = vm.createContext({
        maxTurns, currentTurn: maxTurns - 2,
        mapData: [{ id: actor.position, type: squareType, typeId: 1 }],
        getInventoryItemId: entry => typeof entry === 'object' ? entry.id : entry,
        GamePanels: { show(config) { panel = config; }, get: () => null, snapshot: () => null, refresh() {} }
    });
    context.window = context;
    for (const file of ['data', 'economy', 'dividend-selection', 'dividend-history', 'dividend-offline', 'attack', 'commerce-panels']) {
        vm.runInContext(source(file), context, { filename: file + '.js' });
    }
    context.OfflineDividends.restore({ marketExponent: exponent }, players);
    context.ApprovedCommerce.configure({
        players: () => players, canAct: () => true, sync() {}, render() {}, update() {},
        event(title, message) { assert.fail(title + ': ' + message); },
        checkpoint(phase, details) { checkpoints.push({ phase, details, player: copy(actor) }); }
    });
    return { context, players, actor, checkpoints, panel: () => panel };
}

test('all placed and unplaced assets follow the table, with strictly increasing single dividends', () => {
    const placed = new Set(Object.values(branches).flatMap(branch => branch.contents));
    assert.equal(Object.keys(branches).length, 77);
    assert.ok(Object.values(branches).every(branch => branch.contents.length === 10));
    assert.equal(placed.size, 770);
    assert.equal(Object.keys(assets).length, 1539);
    assert.deepEqual([...new Set(Object.values(assets).map(asset => asset.yield))].sort((a,b) => a-b), [5, 10, 15, 20, 25, 30]);

    const expected = new Map(tiers.map(([, price, rate, dividend]) => [price, { rate, dividend }]));
    let previousDividend = 0;
    for (const [id, price, rate, dividend] of tiers) {
        assert.equal(assets[id].price, price);
        assert.equal(assets[id].yield, rate);
        assert.ok(dividend > previousDividend);
        previousDividend = dividend;
    }
    for (const [id, asset] of Object.entries(assets)) {
        assert.ok(asset.price <= 1000000 && asset.price % 10000 === 0, id);
        assert.equal(asset.yield, expected.get(asset.price).rate, id);
        assert.equal(economy.calculateAssetDividend({ assets: [Number(id)] }, assets, branches, 0), expected.get(asset.price).dividend, id);
    }
    assert.equal(placed.has(5000), false);
    assert.equal(assets[5000].yield, 30);
});

test('30- and 60-turn local and CPU games use the same price, buyback and yield tables', () => {
    function values(maxTurns, controlType) {
        const { context } = localGame({ actor: player({ controlType }), maxTurns, exponent: inflation });
        return normalize(vm.runInContext(
            '({ assets: Object.values(ASSET_CONTENTS).map(a => [a.price, a.yield, marketPrice(a.price)]),' +
            ' items: Object.values(ITEM_CONTENTS).map(i => [i.price, marketPrice(i.price), shopBuybackPrice(i.price)]),' +
            ' magic: Object.values(MAGIC_CONTENTS).map(m => [m.price, marketPrice(m.price), shopBuybackPrice(m.price)]) })', context));
    }
    const normal = values(30, 'human');
    for (const [length, control] of [[60, 'human'], [30, 'cpu'], [60, 'cpu']]) {
        assert.deepEqual(values(length, control), normal);
    }
});

test('only the specified catalog entries have the specified new purchase prices', () => {
    for (const [id, price] of Object.entries(itemPrices)) assert.equal(items[id].price, price, id);
    for (const [id, price] of Object.entries(magicPrices)) assert.equal(magic[id].price, price, id);
    assert.deepEqual([magic[9].price, magic[10].price], [0, 0]);
    assert.deepEqual(Object.values(power).map(p => p.price), [20000, 200000, 2000000]);
    assert.ok(Object.values(shops).every(s => !s.itemContents.includes(21) && !s.magicContents.includes(9) && !s.magicContents.includes(10)));
});

test('buyback uses the rounded current price, at normal, inflated and deflated prices', () => {
    for (const [entry, exponent, salePrice, buyback] of [
        [magic[3], 0, 85000, 42500],
        [items[29], 0, 100000, 50000],
        [items[19], 0, 400000, 200000],
        [items[21], 0, 200000, 100000],
        [items[22], 0, 300000, 150000],
        [magic[3], inflation, 127500, 63750],
        [magic[3], deflation, 42500, 21250],
        [items[1], inflation * 2, 33750, 16875],
        [101, inflation, 150, 75]
    ]) {
        const base = typeof entry === 'number' ? entry : entry.price;
        assert.equal(economy.marketPrice(base, exponent), salePrice);
        assert.equal(economy.shopBuybackPrice(base, exponent), buyback);
    }
    assert.equal(economy.shopBuybackPrice(101, 0), 50);
});

test('shop entrance still sells thunder and the lucky bag at the market prices', () => {
    for (const [kind, squareType, key, amount] of [
        ['magic', 'magic_shop', 'magic:3', '127,500G'], ['item', 'shop', 'item:29', '150,000G']
    ]) {
        const { context, actor, panel } = localGame({ squareType, exponent: inflation });
        context.ApprovedCommerce.showStore(actor, kind);
        assert.equal(panel().rows().find(row => row.key === key).values[0], amount);
    }
});

test('store rows, result amount, balance and one-item removal agree, including after save reload', async () => {
    for (const [category, squareType, id, exponent, displayed, amount] of [
        ['magic', 'magic_shop', 3, inflation, '63,750G', 63750],
        ['magic', 'magic_shop', 3, deflation, '21,250G', 21250],
        ['item', 'shop', 1, inflation * 2, '16,875G', 16875],
        ['item', 'shop', 29, 0, '50,000G', 50000],
        ['item', 'shop', 21, 0, '100,000G', 100000]
    ]) {
        const original = player({ magic: [3, 1], inventory: [{ id, acquiredTurn: 2 }, id, 15] });
        const length = category === 'magic' ? 30 : 60;
        const { context, panel, checkpoints } = localGame({ actor: original, maxTurns: length, squareType, exponent });
        const key = category === 'magic' ? 'magic:3' : 'inventory:0';
        const before = match(copy(original), length);
        context.ApprovedCommerce.showSales(original, category);
        const row = panel().rows().find(r => r.key === key);
        assert.equal(row.values[0], displayed);
        assert.deepEqual(await Promise.all([row.action(), row.action()]), [true, false]);
        assert.equal(original.money, 100000 + amount);
        assert.equal(panel().rows().find(r => r.key === key).values[0], displayed);
        if (category === 'magic') assert.deepEqual(original.magic, [1]);
        else {
            assert.deepEqual(original.inventory, [id, 15]);
            assert.equal(panel().rows().find(r => r.name === items[15].name).disabled, true);
        }
        const settled = checkpoints[0];
        assert.equal(checkpoints.length, 1);
        let record;
        const save = controller({ store: { read: async () => copy(record), write: async next => { record = copy(next); return true; } } });
        await save.start(before);
        await save.checkpoint({ ...before, players: [settled.player] }, { phase: settled.phase, details: settled.details });
        const restored = (await save.read()).state.players[0];
        assert.deepEqual(restored, original);
        const savedShop = localGame({ actor: restored, maxTurns: length, squareType, exponent });
        savedShop.context.ApprovedCommerce.showSales(restored, category);
        if (category === 'item') assert.equal(savedShop.panel().rows()[0].values[0], displayed);
        else assert.ok(!savedShop.panel().rows().some(r => r.key === key));
    }
});

test('an online sale keeps the authoritative amount and state without a second client credit', async () => {
    const actor = player({ inventory: [29, 1] });
    const { context, panel } = localGame({ actor });
    let requests = 0;
    context.onlineGame = { isOnline: true, sync: { async requestSale(category, id, index) {
        requests++;
        assert.deepEqual([category, id, index], ['item', 29, 0]);
        return { ok: true, price: 54000, state: { money: 154000, inventory: [1] } };
    } } };
    context.ApprovedCommerce.configure({
        players: () => [actor], canAct: () => true, sync() {}, saleId: () => 'sale-test',
        apply: state => Object.assign(actor, state), render() {}, update() {},
        event(title, message) { assert.fail(title + ': ' + message); }
    });
    context.ApprovedCommerce.showSales(actor, 'item');
    assert.equal(await panel().rows()[0].action(), true);
    assert.equal(requests, 1);
    assert.equal(actor.money, 154000);
    assert.deepEqual(actor.inventory, [1]);
    assert.equal(panel().rows()[0].values[0], '54,000G');
});

test('the former 200,000G asset keeps the existing dividend, valuation, and two sale paths', async () => {
    const id = 16, actor = player({ assets: [id] });
    assert.equal(economy.calculateAssetHoldings(actor, assets, branches, 0).value, 180000);
    assert.equal(economy.calculateAssetDividend(actor, assets, branches, 0), 27000);
    assert.equal(economy.calculateAssetDividend(actor, assets, { one: { contents: [id] } }, 0), 54000);
    assert.equal(economy.marketPrice(assets[29].price, inflation), 1500000);
    const regular = localGame({ actor, squareType: 'asset', exponent: inflation });
    vm.runInContext('ASSET_CONTENTS[16].owner = 0', regular.context);
    regular.context.ApprovedCommerce.showSales(actor, 'asset');
    const row = regular.panel().rows()[0];
    assert.equal(row.values[0], '270,000G');
    assert.equal(await row.action(), true);
    assert.equal(actor.money, 370000);
    assert.deepEqual(actor.assets, []);

    const debtor = player({ assets: [id], money: -1000 });
    const state = { players: [debtor], activePlayerIndex: 0, currentTurn: 8,
        marketExponent: inflation, assetOwners: { [id]: 0 } };
    assert.equal(underground.endTurn(state), false);
    const { turnKey, step, stage } = state.undergroundFlow;
    assert.equal(underground.act(state, { turnKey, step, stage, action: 'next' },
        { assets, shops: branches, marketPrice: economy.marketPrice }, () => 0), true);
    assert.equal(state.undergroundFlow.sales[0].payout, 135000);
    assert.equal(debtor.money, 134000);
    assert.deepEqual(debtor.assets, []);
});

test('restoring an old match twice keeps catalog prices and historical purchase amounts separate', () => {
    const actor = player({ assets: [16, 148], assetAcquisitionPrices: { 16: 200000, 148: 250000 } });
    const { context, players } = localGame({ actor, exponent: inflation });
    context.players = players;
    context.diceMovementState = {};
    context.savedMatch = { state: { ...match(actor), assetOwners: { 16: 0, 148: 0 },
        dividends: { marketExponent: inflation }, movement: { active: false, history: [] } } };
    const gameSource = source('game');
    vm.runInContext(gameSource.slice(gameSource.indexOf('    function restoreFukubukuroEvent('),
        gameSource.indexOf('    function grantFukubukuroItems(')) +
        gameSource.slice(gameSource.indexOf('function restoreLocalMatch('),
            gameSource.indexOf('function localReady(')), context);
    for (let i = 0; i < 2; i++) {
        context.restoreLocalMatch(context.savedMatch);
        const prices = vm.runInContext('[ASSET_CONTENTS[16].price, ASSET_CONTENTS[148].price, ' +
            'ASSET_CONTENTS[16].owner, ASSET_CONTENTS[148].owner, marketPrice(ASSET_CONTENTS[16].price)]', context);
        assert.deepEqual(normalize(prices), [180000, 200000, 0, 0, 270000]);
        assert.deepEqual(actor.assetAcquisitionPrices, { 16: 200000, 148: 250000 });
    }
});

test('final dividends use the current market once and final holdings use normal valuation', () => {
    for (const length of [30, 60, 31]) {
        const actor = player({ assets: [16], money: 1000 });
        const { context, players } = localGame({ actor, maxTurns: length, exponent: inflation });
        const first = context.OfflineDividends.settleFinal(players, length);
        assert.equal(actor.money, length % 6 === 0 ? 41500 : 1000);
        assert.equal(first.totals[0], actor.money + 180000);
        assert.equal(context.OfflineDividends.marketExponent(), 0);
        assert.equal(context.OfflineDividends.settleFinal(players, length).totals[0], first.totals[0]);
    }
});

function luckyBag(maxTurns) {
    const actor = player({ inventory: [29] }), math = Object.create(Math);
    math.random = () => .999;
    let shown, callbacks, finished = 0;
    const context = vm.createContext({
        ITEM_CONTENTS: items, maxTurns, currentTurn: maxTurns - 3, players: [actor], Math: math, localSave: null,
        getInventoryItemId: value => value, updatePlayerStatusUI() {}, renderPlayers() {},
        createOnlineSyncEventId: () => 'bag-test', getPlayerCharacterIcon: () => '',
        finishTurn: () => finished++, FukubukuroUI: {
            show(event, player, options) { shown = event; callbacks = options; }, close() {}
        }
    });
    context.window = context;
    const gameSource = source('game');
    vm.runInContext(gameSource.slice(gameSource.indexOf('    let offlineFukubukuroEvent ='),
        gameSource.indexOf('    ApprovedCommerce.configure(')), context);
    return { actor, context, math, shown: () => shown, callbacks: () => callbacks, finished: () => finished };
}

test('lucky bags have the specified candidates and three independent dice with duplicate rewards', async () => {
    for (const length of [30, 60]) {
        const bag = luckyBag(length);
        assert.deepEqual(normalize(bag.context.fukubukuroCandidates(1)).map(c => c.id), [1, 2, 8, 11, 20]);
        assert.deepEqual(normalize(bag.context.fukubukuroCandidates(2)).map(c => c.id), [3, 14, 16, 23, 24, 25, 28, 31, 32]);
        await bag.context.useFukubukuroItem(bag.actor, 0);
        assert.equal(bag.shown().cards.length, 6);
        assert.deepEqual(normalize(bag.shown().cards).map(c => c.rank), [1, 1, 1, 1, 1, 2]);
        assert.ok(bag.shown().cards.every(c => c.id !== 15 && c.id !== 29));
        assert.deepEqual(bag.actor.inventory, []);
        await bag.callbacks().onStart();
        let rolls = 0;
        bag.math.random = () => { rolls++; return 0; };
        const result = await bag.callbacks().onStop();
        assert.equal(rolls, 3);
        assert.deepEqual(normalize(result.rolls), [1, 1, 1]);
        assert.deepEqual(bag.actor.inventory, Array(3).fill(bag.shown().cards[0].id));
        assert.equal(result.status, 'result');
        await bag.callbacks().onFinish();
        assert.equal(bag.finished(), 1);
    }
});

test('resume replaces only an unrolled retired card and preserves confirmed rewards', () => {
    const { context } = luckyBag(30);
    const cards = [1, 2, 8, 11, 29, 32].map(id => ({ id, name: items[id].name, rank: items[id].rank }));
    for (const status of ['ready', 'rolling']) {
        const event = { status, cards };
        assert.deepEqual(normalize(context.restoreFukubukuroEvent(event).cards).map(card => card.id), [1, 2, 8, 11, 20, 32]);
        assert.equal(cards[4].id, 29);
    }
    const result = { status: 'result', cards, rolls: [5, 5, 5], receivedItemIds: [29, 29, 29] };
    assert.equal(context.restoreFukubukuroEvent(result), result);
});

test('the ordinary wooden chest still drops the bag and retains its rank thresholds', () => {
    const config = { boxId: 1, box: chests[1], items, powers: power, magic, bossDefeatedCount: 0 };
    const rankOne = Object.keys(items).map(Number).filter(id => items[id].rank === 1);
    const reward = treasure.drawReward(config, () => (rankOne.indexOf(29) + .5) /
        (rankOne.length + Object.values(power).filter(p => p.rank === 1).length + Object.values(magic).filter(m => m.rank === 1).length));
    assert.equal(reward.id, 29);
    assert.equal(reward.category, 'item');
    for (const [bossDefeatedCount, roll, rank] of [[2, .59, 1], [2, .6, 2], [5, .39, 1], [5, .4, 2], [5, .8, 3]]) {
        const random = [roll, 0];
        assert.equal(treasure.drawReward({ ...config, bossDefeatedCount }, () => random.shift()).content.rank, rank);
    }
});
