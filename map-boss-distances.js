/* Read-only full-map distances. Removing the index includes disables this HUD. */
(function () {
    'use strict';
    let current = null;
    const blockers = ['[id$="Popup"]', '[id$="Overlay"]', '[role="dialog"]',
        '#goldRoulette', '#itemRoulette', '#diceRoulette', '#multiDiceRoulette',
        '#moneyTransferScreen', '#boss-aftermath', '#undergroundPresentation', '#ponzi-preview',
        '#squareDetailPanel', '.boss-opening', '.item-action-popup', '.hatataki-overlay',
        '.lost-magic-overlay', '.fukubukuro-layer', '.guidebook-layer', '.duplicate-item-overlay',
        '.special-item-popup', '.bridge-mugging'].join(',');
    const visible = el => el?.isConnected && !el.hidden && el.getClientRects().length > 0
        && getComputedStyle(el).visibility !== 'hidden';
    function attach(context) {
        current?.dispose();
        const screen = document.querySelector('.game-screen'), board = document.getElementById('mapBoard');
        if (!screen || !board) return;
        const root = document.createElement('div');root.id = 'mapBossDistances';root.hidden = true;
        root.setAttribute('aria-label', 'ボスマスまでの距離');
        screen.append(root);
        const panels = new Set(), containers = new Set([document.body, screen, screen.parentElement].filter(Boolean));
        let frame = 0, disposed = false, signature = '';
        const observer = new MutationObserver(records => {
            for (const record of records) if (record.type === 'childList') for (const node of record.addedNodes) collect(node);
            refresh();
        });
        function collect(node) {
            if (node.nodeType !== 1 || node === board || board.contains(node) || root.contains(node)) return;
            const found = [...node.querySelectorAll(blockers)];
            if (node.matches(blockers)) found.push(node);
            for (const panel of found) if (!panels.has(panel)) {
                panels.add(panel);
                observer.observe(panel, {attributes:true,attributeFilter:['style','class','hidden','inert']});
            }
        }
        function refresh() {
            if (disposed || frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                if (!screen.isConnected || !board.isConnected) { dispose(); return; }
                for (const panel of panels) if (!panel.isConnected) panels.delete(panel);
                const players = context.players(), active = players[context.activeIndex()];
                // The full-map framing is the minimum zoom, not the renderer's
                // broader low-detail range. Never show behind an event or dialog.
                const fullMap = Number.isFinite(window.getMapZoomUI?.()) && window.MapScene
                    && window.getMapZoomUI() <= window.MapScene.getMinZoom() + .00001;
                const show = fullMap && visible(screen) && window.gameOpeningComplete === true
                    && active && !active.underground && context.isNormalMap()
                    && !document.hidden && !screen.closest('[inert]') && !document.body.inert
                    && !board.classList.contains('map-ambient-paused')
                    && ![...panels].some(visible);
                root.hidden = !show;
                if (!show) return;
                const next = JSON.stringify([context.bossId(),window.bridgeCollapseState,players.slice(0,6).map(p => [p.position,p.characterId,Boolean(p.underground),p.name])]);
                if (next === signature) return;
                signature = next;
                root.replaceChildren(...players.slice(0,6).map((player,index) => {
                    const row = document.createElement('div');row.className = 'mbd-row';
                    const icon = document.createElement('img');icon.className = 'mbd-icon';icon.src = context.icon(index);icon.alt = player.name;icon.draggable = false;
                    row.append(icon);
                    const label = document.createElement('span');
                    if (player.underground) label.textContent = '地下';
                    else {
                        label.className = 'mbd-label';
                        const before = document.createElement('span');before.textContent = 'あと';
                        const number = document.createElement('strong');number.className = 'mbd-number';
                        const distance = context.distance(player.position);number.textContent = Number.isFinite(distance) ? distance : '—';
                        const unit = document.createElement('span');unit.textContent = 'マス';
                        label.append(before,number,unit);
                    }
                    row.append(label);return row;
                }));
            });
        }
        function dispose() {
            if (disposed) return;
            disposed = true;observer.disconnect();resize.disconnect();if(frame)cancelAnimationFrame(frame);
            window.removeEventListener('local-action-finished',refresh);window.removeEventListener('resize',refresh);
            document.removeEventListener('visibilitychange',refresh);root.remove();
            if (current?.root === root) current = null;
        }
        for (const container of containers) observer.observe(container,{childList:true,attributes:true,attributeFilter:['style','class','hidden','inert']});
        observer.observe(board,{attributes:true,attributeFilter:['style','class']});
        const hud = screen.querySelector('.game-hud');if(hud)observer.observe(hud,{childList:true,subtree:true,characterData:true});
        collect(document.body);
        const resize = new ResizeObserver(refresh);resize.observe(screen);
        window.addEventListener('local-action-finished',refresh);window.addEventListener('resize',refresh);
        document.addEventListener('visibilitychange',refresh);
        current = {root,refresh,dispose};refresh();
    }
    window.MapBossDistances = Object.freeze({attach,refresh:()=>current?.refresh()});
})();
