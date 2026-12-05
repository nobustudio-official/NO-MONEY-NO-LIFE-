const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const rules = require('../boss-ceremony-rules');

test('the first Devil Lord reward adds Blizzard once without changing existing belongings', () => {
    const player = { magic: [1, 3], inventory: [30], money: 12345 };
    assert.equal(rules.canReceiveBlizzard(player, 1, 0), true);
    assert.equal(rules.claimBlizzard(player, 1, 0), true);
    assert.deepEqual(player, { magic: [1, 3, 2], inventory: [30], money: 12345 });
    assert.equal(rules.claimBlizzard(player, 1, 0), false);
    assert.deepEqual(player.magic, [1, 3, 2]);
});

test('already owned numeric and saved string Blizzard IDs are not awarded again', () => {
    for (const id of [2, '2']) {
        const player = { magic: [1, id] };
        assert.equal(rules.canReceiveBlizzard(player, 1, 0), false);
        assert.equal(rules.claimBlizzard(player, 1, 0), false);
        assert.deepEqual(player.magic, [1, id]);
    }
});

test('later bosses and a repeated Devil Lord never receive the first-boss magic', () => {
    for (const [bossId, defeated] of [[2, 1], [3, 2], [1, 1], [2, 0], [9999, 0]]) {
        const player = { magic: [1] };
        assert.equal(rules.claimBlizzard(player, bossId, defeated), false);
        assert.deepEqual(player.magic, [1]);
    }
    assert.equal(rules.canReceiveBlizzard(null, 1, 0), false);
});

const source = fs.readFileSync(require.resolve('../battle-ui.js'), 'utf8');
const flowSource = source.slice(source.indexOf('async function showOfflineBossAftermath('), source.indexOf('    function startSharedBattle('));

async function ceremony({ bossId = 1, defeated = 0, magic = [1], receive, missionsEnabled = true }) {
    const players = Array.from({ length: 4 }, (_, index) => ({ name: 'プレイヤー' + (index + 1), magic: index === 2 ? [...magic] : [1], inventory: [], money: 10000, position: 7 }));
    const claims = [], events = [];
    let options, opening;
    const context = {
        players, bossDefeatedCount: defeated, currentBossId: bossId, currentBossSquareId: 7,
        previousBossSquareId: null, bossFirstPlayer: players[0], bossRewardGiven: false, activeBattle: {},
        BOSS_CONTENTS: { 1: { hp: 3000 }, 2: { hp: 3500 }, 3: { hp: 5000 } },
        document: { querySelector: () => null }, console,
        BossCeremonyRules: { ...rules, farthestPlayer: () => null },
        getCurrentBossRewards: () => ({}), setupBGM() {}, bossVictoryBGM: {}, bossVictoryBGMGain: 1, setBossVictoryBGMGain() {},
        canReceiveGuidebook: () => context.bossDefeatedCount === 1,
        claimOfflineGuidebook: index => { claims.push(index); return true; },
        BossAftermath: { async show(value) { options = value; events.push('receipt'); await receive?.(value, players); events.push('receipt-complete'); } },
        BossOpening: { async show(value) { opening = value; events.push('next-boss'); } },
        selectBossSquare: async () => ({ id: 8 }), renderMap() {}, renderPlayers() {}, updatePlayerStatusUI() {}, hideLayer() {},
        resumeMapBGM() {}, finishTurn() { events.push('turn-finished'); },
        showEventPopup(title, message) { throw new Error(title + ': ' + message); }
    };
    context.window = context;
    context.MissionRules = require('../mission-rules');
    vm.createContext(context);
    if (missionsEnabled !== null) vm.runInContext(fs.readFileSync(require.resolve('../missions.js'), 'utf8').replace('const ENABLED = true;', `const ENABLED = ${missionsEnabled};`), context);
    vm.runInContext(flowSource, context);
    await vm.runInContext('showOfflineBossAftermath(players[2], BOSS_CONTENTS[currentBossId])', context);
    return { options, opening, players, claims, events };
}

test('the real boss flow grants only the killer when the reward is received', async () => {
    const result = await ceremony({ receive(options, players) {
        assert.deepEqual(players[2].magic, [1], 'magic must not be awarded on opening the ceremony');
        assert.equal(options.onGuidebookClaim, null, 'the guidebook must remain a later-boss reward');
        assert.equal(options.onBlizzardClaim(), true);
        assert.equal(options.onBlizzardClaim(), false, 'repeated claim must not duplicate the magic');
    } });
    assert.deepEqual(result.players.map(player => player.magic), [[1], [1], [1, 2], [1]]);
    assert.deepEqual(result.players.map(player => player.inventory), [[], [], [], []]);
    assert.deepEqual(result.events, ['receipt', 'receipt-complete', 'next-boss', 'turn-finished']);
});

test('the real boss flow skips the Blizzard receipt when the killer already owns it', async () => {
    const result = await ceremony({ magic: [1, '2'] });
    assert.equal(result.options.onBlizzardClaim, null);
    assert.deepEqual(result.players[2].magic, [1, '2']);
    assert.equal(result.events.at(-1), 'turn-finished');
});

test('the second-boss guidebook receipt stays on the original callback', async () => {
    const result = await ceremony({ bossId: 2, defeated: 1, receive(options) {
        assert.equal(options.onBlizzardClaim, null);
        assert.equal(options.onGuidebookClaim(), true);
    } });
    assert.deepEqual(result.claims, [2]);
    assert.deepEqual(result.players[2].magic, [1]);
    assert.equal(result.events.at(-1), 'turn-finished');
});

test('only the first-boss completion requests the mission notice before the closing line', async () => {
    const first = await ceremony({});
    assert.equal(first.opening.missionNotice, true);
    assert.equal(first.opening.nextBoss, true);
    const later = await ceremony({bossId:2,defeated:1});
    assert.equal(later.opening.missionNotice, false);
});

test('disabling or removing the independent mission feature keeps the original closing flow', async () => {
    for (const missionsEnabled of [false,null]) {
        const result = await ceremony({missionsEnabled});
        assert.equal(result.opening.missionNotice, false);
        assert.equal(result.events.at(-1), 'turn-finished');
    }
});
