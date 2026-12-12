/* Optional missions. Player-owned records are saved with the existing match. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MissionRules = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
    'use strict';
    const completionIds = Object.freeze(['detail','job','item','asset','magic','power','monster','income','boss']);
    const definitions = Object.freeze([
        { id:'detail', title:'マス詳細画面を開く', objective:'マップ上のマスを長押しして、マス詳細画面を開く', event:'square-detail-opened', icon:'images/map/space-icons/optimized/start-70pct.webp', reward:10000, series:'map', level:1, nextId:null },
        { id:'job', title:'バイトをする', objective:'バイトマスに止まり、バイトを1回完了する', event:'job-completed', icon:'images/map/space-icons/optimized/job-70pct.webp', reward:10000, series:'jobs', level:1, nextId:null },
        { id:'item', title:'アイテムを購入する', objective:'アイテム店マスに止まり好きなアイテムを1つ購入する', event:'item-purchased', icon:'images/map/space-icons/optimized/shop-70pct.webp', reward:10000, series:'items', level:1, nextId:null },
        { id:'asset', title:'資産を購入する', objective:'資産店マスに止まり好きな資産を1つ購入する', event:'asset-purchased', icon:'images/map/space-icons/optimized/asset-70pct.webp', reward:10000, series:'assets', level:1, nextId:null },
        { id:'magic', title:'魔法を購入する', objective:'魔法店マスにとまり好きな魔法を1つ購入する', event:'magic-purchased', icon:'images/ui/icons/interface/magic.webp', reward:10000, series:'spells', level:1, nextId:null },
        { id:'power', title:'魔力を購入する', objective:'魔法店マスに止まり魔力+50を購入する', event:'power-purchased', icon:'images/ui/icons/interface/mana.webp', reward:10000, series:'magic', level:1, nextId:null },
        { id:'monster', title:'モンスターを1体討伐する', objective:'モンスターマスに止まり戦闘に勝利する', event:'monster-defeated', icon:'images/map/space-icons/optimized/monster-70pct.webp', reward:10000, series:'combat', level:1, nextId:null },
        { id:'income', title:'配当金を受け取る', objective:'6ターン毎に訪れる配当イベントにて資産から配当金を受け取る', event:'dividend-paid', icon:'images/map/space-icons/optimized/gold-70pct.webp', reward:10000, series:'income', level:1, nextId:null },
        { id:'boss', title:'ボスを1体討伐する', objective:'ボスマスに止まり、ボスとの戦闘に勝利する', event:'boss-defeated', icon:'images/map/space-icons/optimized/boss-70pct.webp', reward:50000, series:'boss', level:1, nextId:null },
        { id:'all', title:'ミッションをクリアする', objective:'9つのミッション全てをクリアする', requires:completionIds, icon:'images/ui/icons/interface/gold.webp', reward:100000, series:'completion', level:1, nextId:null }
    ].map(Object.freeze));
    const object = value => value && typeof value === 'object' && !Array.isArray(value);
    function state(player) {
        const value = player?.missions;
        if (!object(value) || value.version !== 1 || value.unlocked !== true || !object(value.progress) || !object(value.claimed)) return null;
        for (const mission of definitions) {
            const count = value.progress[mission.id], claimed = value.claimed[mission.id];
            if (count !== undefined && count !== 0 && count !== 1) return null;
            if (claimed !== undefined && typeof claimed !== 'boolean') return null;
            const complete = mission.requires ? mission.requires.every(id => value.progress[id] === 1) : count === 1;
            if ((claimed === true || mission.requires && count === 1) && !complete) return null;
        }
        return value;
    }
    function unlock(player) {
        if (!player || player.missions != null) return false;
        player.missions = { version:1, unlocked:true, progress:{}, claimed:{} };
        return true;
    }
    function record(player, event, data = {}) {
        const value = state(player);
        if (!value) return false;
        const mission = definitions.find(entry => entry.event === event);
        if (!mission || value.progress[mission.id] === 1) return false;
        const matches = event === 'asset-purchased' ? data.squareType === 'asset' && Number.isInteger(Number(data.assetId)) && Number(data.assetId) > 0
            : event === 'job-completed' ? data.completed === true
            : event === 'monster-defeated' ? data.squareType === 'monster' && data.boss === false && data.hp === 0
            : event === 'boss-defeated' ? data.boss === true && data.hp === 0
            : event === 'power-purchased' ? data.squareType === 'magic_shop' && data.amount === 50
            : event === 'dividend-paid' ? Number.isInteger(data.turn) && data.turn > 0 && data.turn % 6 === 0 && Number.isFinite(data.amount) && data.amount > 0
            : event === 'item-purchased' ? data.squareType === 'shop' && Number.isInteger(Number(data.itemId)) && Number(data.itemId) > 0
            : event === 'magic-purchased' ? data.squareType === 'magic_shop' && Number.isInteger(Number(data.magicId)) && Number(data.magicId) > 0
            : event === 'square-detail-opened' ? data.input === 'long-press' && data.opened === true && Number.isInteger(data.squareId) && data.squareId >= 0
            : false;
        if (!matches) return false;
        value.progress[mission.id] = 1;
        return true;
    }
    function progress(value, mission) {
        return mission.requires ? mission.requires.filter(id => value.progress[id] === 1).length : value.progress[mission.id] || 0;
    }
    const target = mission => mission.requires?.length || 1;
    function list(player) {
        const value = state(player);
        if (!value) return [];
        return definitions.filter(mission => value.claimed[mission.id] !== true).map(mission => ({ ...mission, progress:progress(value, mission), target:target(mission), ready:progress(value, mission) === target(mission) }));
    }
    function claim(player, missionId) {
        const value = state(player), mission = definitions.find(entry => entry.id === missionId);
        if (!value || !mission || progress(value, mission) !== target(mission) || value.claimed[missionId] === true) return null;
        const balance = Number(player.money), reward = mission.reward;
        if (!Number.isSafeInteger(balance) || !Number.isSafeInteger(reward) || reward <= 0 || !Number.isSafeInteger(balance + reward)) return null;
        // No await between the marker and balance change. Checkpoints copy both together.
        value.claimed[missionId] = true;
        player.money = balance + reward;
        return { id:mission.id, amount:reward };
    }
    return Object.freeze({ definitions, state, unlock, record, list, claim });
});
