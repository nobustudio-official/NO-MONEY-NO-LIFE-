const { test } = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../underground-rules');
const boss = require('../boss-ceremony-rules');

function claimFirstArrivalReward(balance) {
    const state = {
        currentTurn: 7, activePlayerIndex: 1,
        players: [{ money: balance, debtTurns: 1 }, { money: 100000 }]
    };
    const claims = boss.aggregateRewards({
        first: { playerIndex: 0, value: 50000 },
        damageAwards: [],
        defeat: { playerIndex: 1, value: 50000 }
    }, state.players.length);
    assert.equal(boss.claimReward(state.players, claims, 0), true);
    assert.equal(rules.endTurn(state), true);
    state.currentTurn++;
    state.activePlayerIndex = 0;
    rules.startTurn(state);
    return state;
}

for (const balance of [-40000, -50000]) {
    test('another player defeats the boss and first-arrival gold repays the debt from ' + balance + 'G', () => {
        const state = claimFirstArrivalReward(balance);
        assert.equal(state.players[0].money, balance + 50000);
        assert.equal(state.players[0].debtTurns, 0);
        assert.equal(state.undergroundFlow, null);
        assert.equal(rules.endTurn(state), true);
    });
}

test('a partial first-arrival payment still shows the countdown and can default', () => {
    const state = claimFirstArrivalReward(-60000);
    assert.equal(state.players[0].money, -10000);
    assert.equal(state.players[0].debtTurns, 1);
    const { turnKey, step, stage } = state.undergroundFlow;
    assert.equal(stage, 'reminder');
    assert.equal(rules.act(state, { turnKey, step, stage, action: 'next' }, {}), true);
    assert.equal(rules.endTurn(state), false);
    assert.equal(state.undergroundFlow.stage, 'default');
});

test('repaying during the current turn still triggers the existing end-of-turn repayment notice', () => {
    const player = { money: 0, debtTurns: 1 };
    const state = { currentTurn: 8, activePlayerIndex: 0, players: [player] };
    assert.equal(rules.endTurn(state), false);
    assert.equal(state.undergroundFlow.stage, 'repaid');
    assert.equal(player.debtTurns, 0);
});

test('an old completed balance clears its saved deadline without changing gold', () => {
    const player = JSON.parse('{"money":0,"debtTurns":2}');
    assert.equal(rules.clearRepaidDebt(player), true);
    assert.deepEqual(player, { money: 0, debtTurns: 0 });
    assert.equal(rules.clearRepaidDebt(player), false);
});
