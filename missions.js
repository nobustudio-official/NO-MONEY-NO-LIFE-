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
        entry.id = 'missionMapButton'; entry.type = 'button'; entry.hidden = true;
        const label = document.createElement('span'); label.className = 'mission-map-label'; label.textContent = 'ミッション';
        const countBadge = document.createElement('span'); countBadge.className = 'mission-map-count'; countBadge.hidden = true; countBadge.setAttribute('aria-hidden','true');
        entry.append(label, countBadge);
        screen.append(entry);
        let root = null, action = null, owner = null, selected = null, busy = false, pendingGrant = null, saving = false, closeRequested = false;
        let ownsAction = false;
        const movementWaiters = [];
        let raf = 0, disposed = false, priorInert = false, priorFocus = null, fade = 0;
        const active = () => context.players()[context.activeIndex()];
        const visible = element => element && !element.hidden && getComputedStyle(element).display !== 'none' && element.getClientRects().length > 0;
        const popupIds = ['eventPopup','jobPopup','battlePopup','battleMainPopup','monsterChoicePopup','diceRoulette','goldRoulette','itemRoulette','multiDiceRoulette','shopPopup','magicShopPopup','powerShopPopup','assetPurchasePopup','salePopup','inventoryPopup','magicPopup','otherMenuPopup','soundSettingsPopup','assetPopup'];
        function ready() {
            const movement = context.movement?.();
            return !disposed && offline() && screen.isConnected && visible(screen) && !screen.closest('[inert]') && !screen.inert
                && window.gameOpeningComplete !== false && !active()?.underground && rules.state(active()) && rules.list(active()).length > 0
                && (movement?.isCurrent() || context.isReady() && !dice.disabled && dice.getAttribute('aria-disabled') !== 'true')
                && !popupIds.some(id => visible(document.getElementById(id)))
                && !document.querySelector('#boss-aftermath, .boss-opening, .guidebook-layer, .fukubukuro-layer, #dividendPresentationOverlay, #endingPresentationOverlay');
        }
        function mapControlsLayout() {
            if (disposed || !offline() || !screen.isConnected || !rules.state(active()) || active()?.underground) return null;
            const h = hud.getBoundingClientRect(), d = dice.getBoundingClientRect();
            if (!h.width || !d.width || !d.height) return null;
            const menu = dice.closest('.action-menu'), menuGap = menu ? parseFloat(getComputedStyle(menu).rowGap) : NaN;
            const gap = Number.isFinite(menuGap) ? menuGap : 8;
            const fontSize = getComputedStyle(dice).fontSize;
            entry.style.fontSize = fontSize;
            // Measure the compact button even while the mission overlay hides it.
            const wasHidden = entry.hidden; entry.hidden = false;
            const size = entry.getBoundingClientRect(); entry.hidden = wasHidden;
            hud.dataset.missionControls = 'true';
            hud.style.setProperty('--mission-control-width',size.width+'px');
            hud.style.setProperty('--mission-control-font-size',fontSize);
            const badge = hud.querySelector('.hud-market-badge'), b = visible(badge) ? badge.getBoundingClientRect() : null;
            // Reserve the existing single-line market-banner row when inactive.
            const marketBottom = b ? b.bottom : h.bottom + parseFloat(fontSize)*1.1 + 14;
            const top = marketBottom + gap;
            const left = (b ? b.right : h.right-2)-size.width;
            return {left,top,width:size.width,height:size.height,
                counter:{left:left-size.width-gap,top,width:size.width,height:size.height,fontSize}};
        }
        function refresh() {
            if (disposed || raf) return;
            raf = requestAnimationFrame(() => {
                const count = rules.list(active()).filter(task => task.ready).length;
                countBadge.textContent = count ? String(count) : ''; countBadge.hidden = count === 0;
                entry.setAttribute('aria-label', count ? `ミッション、受取可能な報酬${count}件` : 'ミッション');
                raf = 0; entry.hidden = Boolean(root) || !ready();
                const layout = mapControlsLayout();
                if (!entry.hidden && layout) {
                    const s = screen.getBoundingClientRect();
                    Object.assign(entry.style, {left:(layout.left-s.left)+'px',top:(layout.top-s.top)+'px'});
                }
                window.DiceMovementCounter?.relayout?.();
            });
        }
        function releaseFrame() { root?.querySelectorAll('.ms-panel').forEach(el => window.Plane02Layout?.release(el)); }
        function close(force = false) {
            if (!root) return;
            if (!force && !closeRequested) window.GameSE?.play?.('confirm', {shared:false})?.catch(() => {});
            // A tap during an atomic reward save is acknowledged and completed as soon as it succeeds.
            // A purely visual fade never prevents closing.
            if (!force && saving) {
                closeRequested = true;
                const button = root.querySelector('[data-close]');
                button.textContent = '保存中…'; button.setAttribute('aria-busy', 'true');
                return;
            }
            clearTimeout(fade); releaseFrame(); root.remove(); root = null;
            screen.inert = priorInert; owner = null; busy = false; pendingGrant = null;
            saving = false; closeRequested = false;
            if (ownsAction) action?.finish();
            action = null; ownsAction = false;
            movementWaiters.splice(0).forEach(resolve => resolve());
            refresh();
            if (priorFocus?.isConnected) priorFocus.focus({preventScroll:true});
        }
        function paint(html) {
            releaseFrame(); root.innerHTML = html;
            const frame = root.querySelector('.ms-panel');
            window.Plane02Layout?.apply(frame);
        }
        function detail(task) {
            if (!task) return '<section class="ms-detail"><p class="ms-empty">すべての報酬を受け取りました。</p><div class="ms-detail-footer"><button type="button" class="ms-button" disabled>報酬を受け取る</button></div></section>';
            return `<section class="ms-detail"><h3>${esc(task.title)}</h3><p class="ms-objective">${esc(task.objective)}</p><div><div class="ms-progress-label"><span>進捗</span><strong>${task.progress} / ${task.target}</strong></div><div class="ms-track" role="progressbar" aria-label="進捗" aria-valuemin="0" aria-valuemax="${task.target}" aria-valuenow="${task.progress}"><i style="width:${task.progress/task.target*100}%"></i></div></div><div class="ms-reward"><span>達成報酬</span><strong><img src="images/map/space-icons/optimized/gold-70pct.webp" alt="">${fmt(task.reward)}G</strong></div><div class="ms-detail-footer"><button type="button" class="ms-button" data-claim="${esc(task.id)}" ${task.ready?'':'disabled'}>報酬を受け取る</button></div></section>`;
        }
        function list(scroll = 0) {
            const tasks = rules.list(owner);
            tasks.sort((a,b) => rules.definitions.findIndex(t => t.id === a.id)-rules.definitions.findIndex(t => t.id === b.id));
            if (!tasks.some(task => task.id === selected)) selected = tasks[0]?.id;
            paint(`<section class="ms-panel" aria-label="ミッション"><header class="ms-heading"><h2>ミッション</h2><button type="button" class="ms-button ms-close" data-close>閉じる</button></header><div class="ms-content"><ol class="ms-list" aria-label="ミッション一覧">${tasks.map(task => `<li><button type="button" class="ms-row" data-task="${esc(task.id)}" aria-current="${task.id === selected}"><img class="ms-icon" src="${esc(task.icon)}" alt=""><strong class="ms-row-title">${esc(task.title)}</strong><span class="ms-count">${task.progress} / ${task.target}<small><i style="width:${task.progress/task.target*100}%"></i></small></span><span class="ms-state ${task.ready?'ready':''}">${task.ready?'受取可能':'未達成'}</span></button></li>`).join('')}</ol>${detail(tasks.find(task => task.id === selected))}</div></section>`);
            root.querySelector('.ms-list').scrollTop = scroll;
        }
        async function claim(id, button) {
            if (busy || owner !== active() || !action?.isCurrent() || !offline()) return;
            busy = true; button.disabled = true;
            if (!pendingGrant) {
                const grant = rules.claim(owner, id);
                if (!grant) { busy = false; list(); return; }
                pendingGrant = grant;
                context.update(owner);
                refresh();
                window.GameSE?.play?.('moneyDisplay', {shared:false})?.catch(() => {});
            }
            const claimRoot = root;
            let saved = false; saving = true;
            try { saved = await context.save() === true; } catch (error) { console.warn('[missions] 保存を再試行できます:', error); }
            if (disposed || root !== claimRoot) return;
            saving = false;
            if (!saved) {
                // Keep the existing retry visible instead of hiding an unconfirmed save.
                closeRequested = false;
                const closeButton = root.querySelector('[data-close]');
                closeButton.textContent = '閉じる'; closeButton.removeAttribute('aria-busy');
                busy = false; button.disabled = false; button.textContent = '保存を再試行';
                let line = root.querySelector('.ms-save-error');
                if (!line) {
                    line = document.createElement('p'); line.className = 'ms-save-error'; line.setAttribute('role','status');
                    root.querySelector('.ms-detail-footer').before(line);
                }
                line.textContent = '報酬は反映済みです。保存を再試行してください。';
                return;
            }
            const granted = pendingGrant; pendingGrant = null;
            if (closeRequested) { close(); return; }
            const scroll = root.querySelector('.ms-list').scrollTop;
            root.querySelector('.ms-save-error')?.remove();
            button.textContent = '受取済み';
            const row = root.querySelector(`[data-task="${granted.id}"]`);
            row.disabled = true;
            row.animate?.([{opacity:1},{opacity:0}], {duration:500,easing:'ease-out',fill:'forwards'});
            fade = setTimeout(() => { if (!root || disposed) return; busy = false; list(scroll); },500);
        }
        function open() {
            if (!ready()) return;
            const movement = context.movement?.();
            action = movement || window.GameActionInput?.beginMenuAction('missions', `${context.turn()}:${context.activeIndex()}`);
            if (!action) return;
            window.GameSE?.play?.('confirm', {shared:false})?.catch(() => {});
            ownsAction = !movement;
            owner = active(); priorInert = screen.inert; priorFocus = document.activeElement; screen.inert = true;
            root = document.createElement('div'); root.id = 'missionsOverlay'; root.setAttribute('role','dialog'); root.setAttribute('aria-modal','true'); root.setAttribute('aria-label','ミッション');
            document.body.append(root); entry.hidden = true; selected = null; list();
            root.addEventListener('click', event => {
                const button = event.target.closest('button'); if (!button || button.disabled) return;
                if (button.hasAttribute('data-close')) { close(); return; }
                if (button.hasAttribute('data-claim')) { claim(button.dataset.claim,button); return; }
                if (busy || pendingGrant) return;
                if (button.dataset.task) { const scroll=root.querySelector('.ms-list').scrollTop; selected=button.dataset.task; list(scroll); }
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

        window.CpuController?.provider('missions',()=>{
            if(disposed)return null;
            if(root&&window.CpuController.visible(root)){
                const tasks=rules.list(owner),task=tasks.find(t=>t.ready);
                if(busy||saving)return {owner,key:'saving',choices:[]};
                if(pendingGrant)return {owner,manual:true,key:'save-retry',choices:[]};
                if(!task)return {owner,kind:'missions',key:'close',choices:[{id:'close',run:()=>close()}]};
                return {owner,kind:'missions',key:task.id+':'+selected,choices:[{id:'claim:'+task.id,run:()=>{
                    if(selected!==task.id){selected=task.id;list();return;}
                    return claim(task.id,root.querySelector('[data-claim]'));
                }}]};
            }
            return ready()&&rules.list(active()).some(t=>t.ready)?{owner:active(),kind:'missions',key:'open',choices:[{id:'open',run:open}]}:null;
        },100);
        entry.addEventListener('click',open);
        const observer = new MutationObserver(refresh);
        [screen,screen.parentElement,dice,document.getElementById('inventoryButton'),...popupIds.map(id => document.getElementById(id))].filter(Boolean).forEach(el => observer.observe(el,{attributes:true,attributeFilter:['style','hidden','inert','disabled','aria-disabled','class']}));
        observer.observe(hud,{childList:true,subtree:true,characterData:true});
        observer.observe(document.body,{childList:true});
        const resize=new ResizeObserver(refresh); resize.observe(screen); resize.observe(hud);
        window.addEventListener('resize',refresh); window.addEventListener('local-action-finished',refresh);
        controller = {
            refresh,
            movementCounterLayout() {
                const layout = mapControlsLayout();
                return layout?.counter || null;
            },
            allowsInput: target => Boolean(!disposed && offline() && (root?.contains(target) && owner === active() && action?.isCurrent() || entry.contains(target) && ready())),
            waitForMovement: player => root && owner === player && !ownsAction && action?.isCurrent()
                ? new Promise(resolve => movementWaiters.push(resolve)) : undefined,
            dispose() { disposed=true; observer.disconnect(); resize.disconnect(); if(raf)cancelAnimationFrame(raf); clearTimeout(fade); close(true); entry.remove(); delete hud.dataset.missionControls; hud.style.removeProperty('--mission-control-width'); hud.style.removeProperty('--mission-control-font-size'); window.removeEventListener('resize',refresh); window.removeEventListener('local-action-finished',refresh); }
        };
        refresh();
    }
    window.Missions = Object.freeze({attach,record,unlock,
        isUnlocked: player => Boolean(offline() && rules.state(player)),
        allowsInput: target => controller?.allowsInput(target) || false,
        waitForMovement: player => controller?.waitForMovement(player),
        movementCounterLayout: () => controller?.movementCounterLayout()
    });
})();
