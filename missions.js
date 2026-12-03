/* Optional local missions. Remove this file's index includes to disable the feature. */
(function () {
    'use strict';
    const ENABLED = true;
    const rules = window.MissionRules;
    let controller = null;
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const fmt = value => Number(value).toLocaleString('ja-JP');
    const offline = () => ENABLED && rules && !window.onlineGame?.isOnline;
    function record(player, event, data) {
        if (!offline()) return false;
        const changed = rules.record(player, event, data);
        if (changed) controller?.refresh();
        return changed;
    }
    function unlock(players) {
        if (!offline()) return;
        players.forEach(player => rules.unlock(player));
        controller?.refresh();
    }
    function attach(context) {
        controller?.dispose();
        controller = null;
        if (!offline()) return;
        const screen = document.querySelector('.game-screen');
        const hud = screen?.querySelector('.game-hud');
        const dice = document.getElementById('rouletteButton');
        if (!screen || !hud || !dice) return;
        if (context.bossCount() >= 1) unlock(context.players());
        const entry = document.createElement('button');
        entry.id = 'missionMapButton'; entry.type = 'button'; entry.textContent = 'ミッション'; entry.hidden = true;
        screen.append(entry);
        let root = null, action = null, owner = null, selected = null, busy = false, pendingGrant = null;
        let raf = 0, disposed = false, priorInert = false, priorFocus = null, fade = 0;
        const active = () => context.players()[context.activeIndex()];
        const visible = element => element && !element.hidden && getComputedStyle(element).display !== 'none' && element.getClientRects().length > 0;
        const popupIds = ['eventPopup','jobPopup','battlePopup','battleMainPopup','monsterChoicePopup','diceRoulette','goldRoulette','itemRoulette','multiDiceRoulette','shopPopup','magicShopPopup','powerShopPopup','assetPurchasePopup','salePopup','inventoryPopup','magicPopup','otherMenuPopup','soundSettingsPopup','assetPopup'];
        function ready() {
            return !disposed && offline() && screen.isConnected && visible(screen) && !screen.closest('[inert]') && !screen.inert
                && window.gameOpeningComplete !== false && !active()?.underground && rules.state(active()) && context.isReady()
                && !dice.disabled && dice.getAttribute('aria-disabled') !== 'true'
                && !popupIds.some(id => visible(document.getElementById(id)))
                && !document.querySelector('#boss-aftermath, .boss-opening, .guidebook-layer, .fukubukuro-layer, #dividendPresentationOverlay, #endingPresentationOverlay');
        }
        function refresh() {
            if (disposed || raf) return;
            raf = requestAnimationFrame(() => {
                raf = 0; entry.hidden = Boolean(root) || !ready();
                if (entry.hidden) return;
                const s = screen.getBoundingClientRect(), h = hud.getBoundingClientRect(), d = dice.getBoundingClientRect();
                const badge = hud.querySelector('.hud-market-badge'), b = visible(badge) ? badge.getBoundingClientRect() : null;
                Object.assign(entry.style, {left:(h.right-s.left-d.width-4)+'px', top:(Math.max(h.bottom+53,b ? b.bottom+12 : 0)-s.top)+'px', width:d.width+'px', height:d.height+'px'});
            });
        }
        function releaseFrame() { root?.querySelectorAll('.ms-panel,.ms-surface').forEach(el => window.Plane02Layout?.release(el)); }
        function close(force = false) {
            if (!root || busy && !force) return;
            clearTimeout(fade); releaseFrame(); root.remove(); root = null;
            screen.inert = priorInert; owner = null; busy = false; pendingGrant = null;
            action?.finish(); action = null; refresh();
            if (priorFocus?.isConnected) priorFocus.focus({preventScroll:true});
        }
        function paint(html) {
            releaseFrame(); root.innerHTML = html;
            const frame = root.querySelector('.ms-panel,.ms-surface');
            window.Plane02Layout?.apply(frame);
        }
        function detail(task) {
            if (!task) return '<section class="ms-detail ms-empty">すべての報酬を受け取りました。</section>';
            return `<section class="ms-detail"><h3>${esc(task.title)}</h3><p class="ms-objective">${esc(task.objective)}</p><div><div class="ms-progress-label"><span>進捗</span><strong>${task.progress} / 1</strong></div><div class="ms-track" role="progressbar" aria-label="進捗" aria-valuemin="0" aria-valuemax="1" aria-valuenow="${task.progress}"><i style="width:${task.progress*100}%"></i></div></div><div class="ms-reward"><span>達成報酬</span><strong><img src="images/map/space-icons/optimized/gold-70pct.webp" alt="">${fmt(task.reward)}G</strong></div><div class="ms-detail-footer"><button type="button" class="ms-button" ${task.ready?'data-receipt="'+esc(task.id)+'"':'data-close'}>${task.ready?'報酬を受け取る':'マップへ戻る'}</button></div></section>`;
        }
        function list(extra = null, scroll = 0) {
            const tasks = rules.list(owner);
            if (extra) tasks.push(extra);
            tasks.sort((a,b) => rules.definitions.findIndex(t => t.id === a.id)-rules.definitions.findIndex(t => t.id === b.id));
            if (!tasks.some(task => task.id === selected)) selected = tasks[0]?.id;
            paint(`<section class="ms-panel" aria-label="ミッション"><header class="ms-heading"><h2>ミッション</h2><button type="button" class="ms-button ms-close" data-close>閉じる</button></header><div class="ms-content"><ol class="ms-list" aria-label="ミッション一覧">${tasks.map(task => `<li><button type="button" class="ms-row" data-task="${esc(task.id)}" aria-current="${task.id === selected}"><img class="ms-icon" src="${esc(task.icon)}" alt=""><strong class="ms-row-title">${esc(task.title)}</strong><span class="ms-count">${task.progress} / 1<small><i style="width:${task.progress*100}%"></i></small></span><span class="ms-state ${task.ready?'ready':''}">${task.ready?'受取可能':'未達成'}</span></button></li>`).join('')}</ol>${detail(tasks.find(task => task.id === selected))}</div></section>`);
            root.querySelector('.ms-list').scrollTop = scroll;
        }
        function receipt(id) {
            const task = rules.list(owner).find(task => task.id === id && task.ready);
            if (!task) return;
            selected = id;
            const icon = window.PLAYER_CONTENTS?.[Number(owner.characterId)]?.icon || (typeof PLAYER_CONTENTS !== 'undefined' ? PLAYER_CONTENTS[Number(owner.characterId)]?.icon : '');
            paint(`<section class="ms-surface" aria-label="ミッション報酬受取"><section class="ms-receipt-main"><h2>ミッション報酬受取</h2><div class="ms-card-space"><article class="ms-card"><img src="${esc(icon)}" alt=""><strong class="ms-card-name">${esc(owner.name)}</strong><strong class="ms-card-value">＋${fmt(task.reward)}G</strong><button type="button" class="ms-button" data-claim="${esc(id)}">受け取る</button></article></div></section><img class="ms-staff" src="images/characters/npc/jobs/ギルド-店員.webp" alt="ギルドのお姉さん"><div class="ms-caption"><span class="ms-speaker">ギルドのお姉さん</span><p role="status">ミッション達成、おめでとうございます！報酬をお受け取りください。</p></div></section>`);
        }
        async function claim(id, button) {
            if (busy || owner !== active() || !action?.isCurrent() || !offline()) return;
            busy = true; button.disabled = true;
            if (!pendingGrant) {
                const task = rules.list(owner).find(task => task.id === id);
                const grant = rules.claim(owner, id);
                if (!grant) { busy = false; list(); return; }
                pendingGrant = { ...grant, task };
                context.update(owner);
                window.GameSE?.play?.('moneyDisplay', {shared:false})?.catch(() => {});
            }
            let saved = false;
            try { saved = await context.save() === true; } catch (error) { console.warn('[missions] 保存を再試行できます:', error); }
            if (disposed || !root) return;
            if (!saved) {
                busy = false; button.disabled = false; button.textContent = '保存を再試行';
                const line = root.querySelector('[role=status]'); line.classList.add('ms-save-error');
                line.textContent = '報酬は反映済みです。保存を再試行してください。';
                const back = document.createElement('button'); back.type = 'button'; back.className = 'ms-button'; back.dataset.close = ''; back.textContent = 'マップへ戻る';
                if (!root.querySelector('.ms-caption>[data-close]')) root.querySelector('.ms-caption').append(back);
                return;
            }
            const granted = pendingGrant; pendingGrant = null;
            list(granted.task);
            const row = root.querySelector(`[data-task="${granted.id}"]`);
            row.disabled = true;
            row.animate?.([{opacity:1},{opacity:0}], {duration:500,easing:'ease-out',fill:'forwards'});
            fade = setTimeout(() => { if (!root || disposed) return; busy = false; list(); },500);
        }
        function open() {
            if (!ready()) return;
            action = window.GameActionInput?.beginMenuAction('missions', `${context.turn()}:${context.activeIndex()}`);
            if (!action) return;
            owner = active(); priorInert = screen.inert; priorFocus = document.activeElement; screen.inert = true;
            root = document.createElement('div'); root.id = 'missionsOverlay'; root.setAttribute('role','dialog'); root.setAttribute('aria-modal','true'); root.setAttribute('aria-label','ミッション');
            document.body.append(root); entry.hidden = true; selected = null; list();
            root.addEventListener('click', event => {
                const button = event.target.closest('button'); if (!button || button.disabled) return;
                if (button.hasAttribute('data-close')) { close(); return; }
                if (button.hasAttribute('data-claim')) { claim(button.dataset.claim,button); return; }
                if (busy || pendingGrant) return;
                if (button.dataset.task) { const scroll=root.querySelector('.ms-list').scrollTop; selected=button.dataset.task; list(null,scroll); }
                else if (button.dataset.receipt) receipt(button.dataset.receipt);
            });
            root.addEventListener('keydown', event => {
                if (event.key === 'Escape') { event.preventDefault(); close(); }
                if (event.key !== 'Tab') return;
                const buttons=[...root.querySelectorAll('button:not(:disabled)')];
                const first=buttons[0], last=buttons.at(-1);
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            });
            root.querySelector('button')?.focus({preventScroll:true});
        }
        entry.addEventListener('click',open);
        const observer = new MutationObserver(refresh);
        [screen,screen.parentElement,dice,document.getElementById('inventoryButton'),...popupIds.map(id => document.getElementById(id))].filter(Boolean).forEach(el => observer.observe(el,{attributes:true,attributeFilter:['style','hidden','inert','disabled','aria-disabled','class']}));
        observer.observe(hud,{childList:true,subtree:true,characterData:true});
        observer.observe(document.body,{childList:true});
        const resize=new ResizeObserver(refresh); resize.observe(screen); resize.observe(hud);
        window.addEventListener('resize',refresh); window.addEventListener('local-action-finished',refresh);
        controller = {refresh, dispose() { disposed=true; observer.disconnect(); resize.disconnect(); if(raf)cancelAnimationFrame(raf); clearTimeout(fade); close(true); entry.remove(); window.removeEventListener('resize',refresh); window.removeEventListener('local-action-finished',refresh); }};
        refresh();
    }
    window.Missions = Object.freeze({attach,record,unlock});
})();
