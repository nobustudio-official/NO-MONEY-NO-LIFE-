const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { MONSTER_CONTENTS, BOSS_CONTENTS, MAGIC_CONTENTS } = require('../data');
const read = file => fs.readFileSync(require.resolve('../' + file), 'utf8');

// Run the real spell, log and tap handlers with only presentation and turn exits stubbed.
function fixture() {
    const element = () => ({
        style:{}, classList:{ toggle() {} }, children:[],
        replaceChildren(...nodes) { this.children = nodes; },
        append(...nodes) { this.children.push(...nodes); },
        get textContent() { return this.children.map(n => n.textContent).join(''); },
        set textContent(text) { this.children = [{textContent:text}]; }
    });
    const log = element(), events = [];
    const context = {
        document:{ readyState:'loading', addEventListener(){}, createElement:element, querySelector:()=>null,
            getElementById:id=>id === 'battleNewMessage' ? log : null },
        console:{ log(){} }, MAGIC_CONTENTS, events, getItemEffect:()=>0,
        currentBossHP:0, bossCounterEnabled:true, bossBattleBGM:{}, bossVictoryBGM:{},
        pauseBGM:()=>events.push('stop'), setupBGM:()=>events.push('victory'),
        bossVictoryBGMGain:null, setBossVictoryBGMGain(){},
        CpuController:{ visible:()=>true, provider(name, fn) { if (name === 'battle') context.decision=fn; } }
    };
    context.window = context;
    vm.createContext(context);
    vm.runInContext(read('attack.js'), context);
    const src = read('battle-ui.js');
    vm.runInContext(src.slice(0,src.lastIndexOf('})();')) + `
        renderBattleMain = disableBattleActions = playBattleMagicSound = () => {};
        flashMonsterOnDamage = done => { if (done) window.finishFlash = done; };
        enemyCounterAttack = () => events.push('counter');
        finishBattleNow = () => events.push('reward');
        showBossRewardPopup = () => events.push('bossReward');
        window.cast = battle => { activeBattle = battle; performSelectedMagic(); };
        window.tap = handleBattleScreenTap;
    })();`,context);
    function hit(monster, isBoss, id=1, hp=50000, rate=1) {
        const player = {money:100000,magicPower:1000,bossDamage:0,magic:[id]};
        const battle = {player, monster:{...monster}, monsterHP:hp, isBoss, phase:'playerAction',
            round:1, selectedMagic:MAGIC_CONTENTS[id], battleState:{magicPowerRate:rate}};
        context.players = [player];
        context.cast(battle);
        return battle;
    }
    return {c:context, hit, events, text:()=>log.children[0].textContent, log};
}

test('Fire doubles damage for exactly six targets. Costs, forecasts and other attacks stay unchanged', () => {
    const {c,hit} = fixture();
    for (const [boss, catalog, targets] of [[false,MONSTER_CONTENTS,[4,6,9]], [true,BOSS_CONTENTS,[3,7,13]]]) {
        for (const [key, monster] of Object.entries(catalog)) {
            for (const [id, magic] of Object.entries(MAGIC_CONTENTS)) {
                if (magic.type !== 'attack') continue;
                const b = hit(monster,boss,Number(id));
                const forecast = c.calculateMagicDamage(b.player,magic,b.battleState);
                const weak = id === '1' && targets.includes(Number(key));
                const expected = forecast * (weak ? 2 : 1);
                assert.equal(forecast,1000 * magic.powerRate);
                assert.equal(100000-b.player.money,Math.floor(1000 * magic.costRate));
                assert.equal(b.lastDamage,expected,monster.name + ' / ' + magic.name);
                assert.equal(b.monsterHP,50000-expected);
                assert.equal(Boolean(b.pendingFireResult),weak);
            }
        }
    }
});

test('a nonlethal hit advances through gold text, damage, then one counter', () => {
    const {c,hit,events,text,log} = fixture();
    const b = hit(BOSS_CONTENTS[3],true,1,5000);
    assert.equal(text(),'ファイア！効果はバツグンだ！');
    const spans = log.children[0].children;
    assert.equal(spans[0].style.color,undefined);
    assert.equal(spans[1].style.color,'#ffda70');
    const first = c.decision();
    first.choices[0].run();
    assert.equal(text(),'2,000ダメージ！');
    assert.deepEqual(events,[]);
    const second = c.decision();
    assert.notEqual(first.key,second.key);
    second.choices[0].run();
    assert.deepEqual(events,['counter']);
    assert.equal(b.player.money,99000);
    assert.equal(b.player.bossDamage,2000);
});

for (const boss of [false,true]) {
    test((boss ? 'boss' : 'normal') + ' defeat retains the flash, music and reward order', () => {
        const {c,hit,events,text} = fixture();
        const b = hit(boss ? BOSS_CONTENTS[3] : MONSTER_CONTENTS[6],boss,1,1500);
        assert.equal(b.monsterHP,0);
        if (boss) assert.equal(b.player.bossDamage,1500);
        assert.deepEqual(events,boss ? ['stop'] : []);
        c.finishFlash();
        assert.equal(text(),'ファイア！効果はバツグンだ！');
        c.tap();
        assert.equal(text(),'2,000ダメージ！ ' + (boss ? 'ボス' : 'ウッディオ') + 'を倒した！');
        assert.deepEqual(events,boss ? ['stop','victory'] : []);
        c.tap();
        assert.deepEqual(events,boss ? ['stop','victory','bossReward'] : ['reward']);
    });
}

test('existing buffs and equipment apply before doubling, with no second charge', () => {
    const {c,hit} = fixture();
    c.getItemEffect = () => 100;
    const b = hit(MONSTER_CONTENTS[4],false,1,6000,2);
    assert.equal(b.lastDamage,4200);
    assert.equal(b.player.money,99000);
});
