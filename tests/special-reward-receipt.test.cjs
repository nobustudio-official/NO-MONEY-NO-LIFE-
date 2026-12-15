const { test } = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../special-reward-rules');
function receipt() {
    return { players: [0, 1].map((id) => ({ name: 'P' + id, money: 100000 + 100000 * id, inventory: [] })),
        currentTurn: 25, activePlayerIndex: 0, guidebookHistory: [false, false],
        specialReward: { evaluated: true, recipientIndex: 0, status: 'receiving', page: 2, claiming: null, claimed: [] } };
}
for (const order of [[33, 3], [3, 33]]) test('book 2 and green car are received once in order ' + order, () => {
    const state = receipt();
    for (const itemId of order) {
        assert.equal(rules.act(state, 'claim', { itemId }), true);
        assert.equal(rules.act(state, 'claim', { itemId }), false);
        assert.equal(rules.completeClaim(state), true);
        assert.equal(rules.completeClaim(state), false);
        assert.equal(rules.act(state, 'claim', { itemId }), false);
    }
    assert.equal(state.specialReward.status, 'complete');
    assert.deepEqual(state.players[0].inventory, order);
    assert.deepEqual(state.players[1].inventory, []);
    assert.deepEqual(state.players.map(p => p.money), [100000, 200000]);
});
test('taxi tickets and other items cannot be requested as new rewards', () => {
    const state = receipt();
    for (const itemId of [2, 4, 30, 99]) assert.equal(rules.act(state, 'claim', { itemId }), false);
    state.activePlayerIndex = 1;
    for (const itemId of [33, 3]) assert.equal(rules.act(state, 'claim', { itemId }), false);
    assert.deepEqual(state.players.map(p => p.inventory), [[], []]);
});
test('a saved green-car animation completes once after restart', () => {
    let state = receipt(); rules.act(state, 'claim', { itemId: 3 });
    state = JSON.parse(JSON.stringify(state));
    assert.equal(rules.completeClaim(state), true);
    assert.equal(rules.completeClaim(state), false);
    assert.deepEqual(state.players[0].inventory, [3]);
});
test('an old pending taxi animation grants a green car when resumed', () => {
    const state = receipt(); state.specialReward.claiming = 2;
    assert.equal(rules.completeClaim(state), true);
    assert.deepEqual(state.players[0].inventory, [3]);
    assert.deepEqual(state.specialReward.claimed, [3]);
    assert.equal(rules.act(state, 'claim', { itemId: 3 }), false);
    assert.equal(rules.act(state, 'claim', { itemId: 33 }), true);
    rules.completeClaim(state); assert.equal(state.specialReward.status, 'complete');
});
test('a previously paid taxi remains owned and cannot produce another transport reward', () => {
    const state = receipt(); state.players[0].inventory = [2]; state.specialReward.claimed = [2];
    assert.equal(rules.act(state, 'claim', { itemId: 3 }), false);
    assert.equal(rules.act(state, 'claim', { itemId: 33 }), true);
    rules.completeClaim(state);
    assert.equal(state.specialReward.status, 'complete');
    assert.deepEqual(state.players[0].inventory, [2, 33]);
});
test('old completed rewards and the original turn-25 eligibility are preserved', () => {
    const completed = receipt(); completed.specialReward.status = 'complete'; completed.specialReward.claimed = [33, 2];
    completed.players[0].inventory = [33, 2]; const before = JSON.stringify(completed);
    rules.beginTurn(completed, p => p.money); assert.equal(JSON.stringify(completed), before);
    const state = receipt(); state.specialReward = null;
    state.currentTurn = 24; rules.beginTurn(state, p => p.money); assert.equal(state.specialReward.status, 'pending');
    state.currentTurn = 25; rules.beginTurn(state, p => p.money); assert.equal(state.specialReward.status, 'announcing');
    assert.equal(state.specialReward.recipientIndex, 0);
    const receivedOriginal = receipt(); receivedOriginal.specialReward = null; receivedOriginal.guidebookHistory[0] = true;
    rules.beginTurn(receivedOriginal, p => p.money); assert.equal(receivedOriginal.specialReward.status, 'skipped');
});
