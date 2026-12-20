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
    const casinoSquare = map.find(node => node.id === 405);
    assert.equal(casinoSquare.type, 'casino');
    assert.deepEqual(casinoSquare.next, [401, 406]);
    const sandbox = { window: {} };
    vm.runInNewContext(readFileSync(path.join(__dirname, '../map-workshop-data.js'), 'utf8'), sandbox);
    assert.equal(sandbox.window.MapWorkshopData.draft.nodes.find(node => node.id === 405).type, 'casino');
    assert.equal(sandbox.window.MapWorkshopData.draft.nodes.find(node => node.id === square.id).type, 'money');
});

for (const pick of ['半', '丁']) {
    test(pick + ' pays double for exactly 18 of 36 outcomes, once per saved round', () => {
        let wins = 0;
        for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
            const values = [a, b];
            const deal = casino.deal(casino.prepare(100000), 100000, 30000, pick, () => (values.shift() - .5) / 6);
            assert.equal(deal.balance, 70000);
            const saved = JSON.parse(JSON.stringify(deal.round));
            assert.deepEqual(saved, { stage: 'rolling', stake: 30000, pick, dice: [a,b] });
            assert(casino.isValid(saved));
            assert.equal(casino.deal(saved, deal.balance, 30000, pick), null);
            const result = casino.settle(saved, deal.balance);
            const parity = (a + b) % 2 ? '半' : '丁';
            assert.equal(casino.outcome(saved).parity, parity);
            assert.equal(result.balance, parity === pick ? 130000 : 70000);
            assert.equal(result.round.stage, 'result');
            assert.equal(casino.settle(result.round, result.balance), null);
            if (result.balance > deal.balance) wins++;
        }
        assert.equal(wins, 18);
    });
}

test('an old casino save keeps its original result and a bad choice cannot spend money', () => {
    const legacy = { stage: 'rolling', stake: 10000, playerDice: [1,4,6], dealerDice: [2,4,5] };
    assert.equal(casino.settle(legacy, 90000).balance, 100000);
    assert.equal(casino.deal(casino.prepare(50000), 50000, 10000, '???'), null);
    assert.equal(casino.isValid({ stage: 'rolling', stake: 10000, pick: '半', dice: [1,7] }), false);
    assert.equal(casino.isValid({ stage: 'rolling', stake: 10000, pick: '半', dice: [1] }), false);
});

test('a player with the exact stake can play and a player short of the stake keeps their gold', () => {
    assert.equal(casino.prepare(9999).stage, 'short');
    assert.equal(casino.deal(casino.prepare(9999), 9999, 10000, '丁', () => assert.fail('no dice when short')), null);
    assert.equal(casino.deal(casino.prepare(10000), 10000, 10000, '半', () => .5).balance, 0);
    assert.equal(casino.maxStake(25760), 20000);
    for (const stake of [0, 9999, 15000, 30000, Infinity]) {
        assert.equal(casino.deal(casino.prepare(25760), 25760, stake, '丁', () => assert.fail('invalid stake')), null);
    }
    assert.equal(casino.isValid({ stage: 'rolling', stake: 10000, playerDice: [0, 1, 2], dealerDice: [3, 4, 5] }), false);
    assert.equal(casino.isValid({ stage: 'rolling', stake: 15000, playerDice: [1, 2, 3], dealerDice: [3, 4, 5] }), false);
});
