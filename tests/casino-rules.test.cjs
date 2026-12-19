const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const casino = require('../casino-rules');
const map = require('../map');

test('the royal capital start connects to the restored money square', () => {
    const start = map.find(square => square.id === 139);
    const square = map.find(square => square.id === 385);
    assert.deepEqual(start.next, [385]);
    assert.deepEqual(square.next, [139, 435, 386, 387]);
    assert.equal(square.type, 'money');
    assert.equal(map.some(node => node.type === 'casino'), false);
    const sandbox = { window: {} };
    vm.runInNewContext(readFileSync(path.join(__dirname, '../map-workshop-data.js'), 'utf8'), sandbox);
    assert.equal(sandbox.window.MapWorkshopData.draft.nodes.find(node => node.id === square.id).type, 'money');
});

for (const { name, stake, faces, expected, payout } of [
    { name: 'win', stake: 30000, faces: [6, 4, 5, 2, 3, 4], expected: 130000, payout: 60000 },
    { name: 'loss', stake: 40000, faces: [1, 1, 1, 6, 6, 6], expected: 60000, payout: 0 },
    { name: 'draw', stake: 100000, faces: [1, 4, 6, 2, 4, 5], expected: 100000, payout: 100000 }
]) {
    test(name + ' settlement uses the same saved dice and applies the payout only once', () => {
        const values = faces.slice();
        const deal = casino.deal(casino.prepare(100000), 100000, stake, () => (values.shift() - .5) / 6);
        assert.equal(deal.round.stake, stake);
        assert.equal(deal.balance, 100000 - stake);
        assert.deepEqual(deal.round.playerDice, faces.slice(0, 3));
        assert.deepEqual(deal.round.dealerDice, faces.slice(3));
        const recovered = JSON.parse(JSON.stringify(deal));
        assert(casino.isValid(recovered.round));
        assert.equal(casino.deal(recovered.round, recovered.balance, stake), null);
        assert.equal(casino.outcome(recovered.round).payout, payout);
        const settled = casino.settle(recovered.round, recovered.balance);
        assert.equal(settled.round.stage, 'result');
        assert.equal(settled.balance, expected);
        assert.equal(casino.settle(settled.round, settled.balance), null);
    });
}

test('a player with the exact stake can play and a player short of the stake keeps their gold', () => {
    assert.equal(casino.prepare(9999).stage, 'short');
    assert.equal(casino.deal(casino.prepare(9999), 9999, 10000, () => assert.fail('no dice when short')), null);
    assert.equal(casino.deal(casino.prepare(10000), 10000, 10000, () => .5).balance, 0);
    assert.equal(casino.maxStake(25760), 20000);
    for (const stake of [0, 9999, 15000, 30000, Infinity]) {
        assert.equal(casino.deal(casino.prepare(25760), 25760, stake, () => assert.fail('invalid stake')), null);
    }
    assert.equal(casino.isValid({ stage: 'rolling', stake: 10000, playerDice: [0, 1, 2], dealerDice: [3, 4, 5] }), false);
    assert.equal(casino.isValid({ stage: 'rolling', stake: 15000, playerDice: [1, 2, 3], dealerDice: [3, 4, 5] }), false);
});
