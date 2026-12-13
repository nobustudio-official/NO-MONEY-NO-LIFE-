/* Optional camera-only controls; removing these index includes restores the old map UI. */
(function () {
    'use strict';
    let current = null;
    const blockers = '[id$="Popup"],[id$="Overlay"],[role="dialog"],#goldRoulette,#itemRoulette,#diceRoulette,#multiDiceRoulette,#moneyTransferScreen,#boss-aftermath,#undergroundPresentation,#ponzi-preview,#squareDetailPanel,.boss-opening,.item-action-popup,.hatataki-overlay,.lost-magic-overlay,.fukubukuro-layer,.guidebook-layer,.duplicate-item-overlay,.special-item-popup,.bridge-mugging';
    const visible = el => el?.isConnected && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const ns = 'http://www.w3.org/2000/svg';
    function attach(context) {
        current?.dispose();
        const screen = document.querySelector('.game-screen'), board = document.getElementById('mapBoard');
        const dice = document.getElementById('rouletteButton'), area = board?.closest('.map-area');
        if (!screen || !board || !dice || !area) return;
        let disposed = false, frame = 0, guideSignature = '', dismissed = context.guidanceDismissed === true;
        const button = document.createElement('button'); button.id = 'overviewMapButton'; button.type = 'button';
        button.textContent = '全体マップ'; button.hidden = true; button.setAttribute('data-map-camera', '');
        const guide = document.createElement('div'); guide.id = 'detailMapGuidance'; guide.hidden = true; guide.setAttribute('aria-hidden', 'true');
        // Measure the mission label even before missions unlock or after all rewards are claimed.
        const probe = document.createElement('span'); probe.className = 'overview-map-size-probe'; probe.textContent = 'ミッション';
        screen.append(button, guide, probe);
        const panels = new Set();
        const observer = new MutationObserver(records => {
            for (const record of records) if (record.type === 'childList') for (const node of record.addedNodes) collect(node);
            refresh();
        });
        function collect(node) {
            if (node.nodeType !== 1 || node === board || board.contains(node) || guide.contains(node)) return;
            const found = [...node.querySelectorAll(blockers)]; if (node.matches(blockers)) found.push(node);
            for (const panel of found) if (!panels.has(panel)) {
                panels.add(panel); observer.observe(panel, {attributes:true,attributeFilter:['style','class','hidden','inert']});
            }
        }
        function allowed() {
            const player = context.players()[context.activeIndex()];
            return visible(screen) && window.gameOpeningComplete === true && player && !player.underground
                && context.isNormalMap() && !document.hidden && !screen.closest('[inert]') && !document.body.inert
                && !board.classList.contains('map-ambient-paused') && ![...panels].some(visible);
        }
        function fullMap() { return Number.isFinite(window.getMapZoomUI?.()) && window.getMapZoomUI() <= window.MapScene.getMinZoom() + .00001; }
        function setStyle(el, name, value) { if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value); }
        function layout() {
            const style = getComputedStyle(dice);
            const hudBounds = screen.querySelector('.game-hud')?.getBoundingClientRect();
            if (hudBounds?.width) setStyle(button, 'right', Math.max(0,screen.getBoundingClientRect().right-hudBounds.right)+'px');
            setStyle(probe, 'font-size', style.fontSize);
            const size = probe.getBoundingClientRect();
            setStyle(button, 'width', size.width + 'px'); setStyle(button, 'height', size.height + 'px');
            setStyle(button, 'font-size', style.fontSize);
            for (const name of ['border-width','border-style','border-color','border-radius','background','color','font-family','font-weight','line-height','padding','box-shadow']) setStyle(button,name,style.getPropertyValue(name));
            // Preserve the approved six-row distance HUD, above the lower-right control.
            setStyle(screen, '--overview-distances-bottom', (16 + dice.getBoundingClientRect().height) + 'px');
        }
        function drawGuide() {
            const scene = screen.getBoundingClientRect(), hud = screen.querySelector('.game-hud')?.getBoundingClientRect();
            const targets = [screen.querySelector('#hudPlayerAvatar'),screen.querySelector('.hud-destination-icon')];
            if (!hud || targets.some(el => !visible(el))) { guide.hidden = true; return; }
            const lineY = hud.bottom - scene.top + 14, boxes = targets.map(el => el.getBoundingClientRect());
            const signature = JSON.stringify([scene.width,scene.height,lineY,...boxes.map(b=>[b.right-scene.left,b.bottom-scene.top])]);
            if (signature === guideSignature) return; guideSignature = signature;
            const svg = document.createElementNS(ns,'svg'); svg.setAttribute('viewBox',`0 0 ${scene.width} ${scene.height}`);
            guide.replaceChildren(svg);
            for (const box of boxes) {
                const x = box.right-scene.left+2, y = box.bottom-scene.top-4;
                const elbowX = x+lineY-y, endX = elbowX+42;
                const line = document.createElementNS(ns,'polyline'); line.setAttribute('points',`${x},${y} ${elbowX},${lineY} ${endX},${lineY}`);
                const dot = document.createElementNS(ns,'circle'); dot.setAttribute('cx',x); dot.setAttribute('cy',y); dot.setAttribute('r','2');
                svg.append(line,dot);
                const label = document.createElement('span'); label.textContent = '詳細マップ';
                label.style.left = (endX+7)+'px'; label.style.top = (lineY-10)+'px'; guide.append(label);
            }
        }
        function refresh() {
            if (disposed || frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                if (!screen.isConnected || !board.isConnected) { dispose(); return; }
                for (const panel of panels) if (!panel.isConnected) panels.delete(panel);
                const show = allowed(); button.hidden = !show;
                if (screen.classList.contains('has-overview-map-control') !== Boolean(show)) screen.classList.toggle('has-overview-map-control',Boolean(show));
                guide.hidden = !show || dismissed || !fullMap();
                if (!show) return;
                layout(); if (!guide.hidden) drawGuide();
            });
        }
        function overview() {
            // Recheck synchronously: a dialog may have opened since the last render frame.
            if (disposed || !allowed()) return;
            window.GameSE?.play?.('confirm',{shared:false})?.catch(() => {});
            window.cancelMapCameraScroll?.(); window.setMapZoomUI(window.MapScene.getMinZoom());
            const viewport = window.MapScene.getViewport(board), bounds = window.MapScene.cameraFrame;
            area.scrollBy({left:(bounds.left+bounds.width/2-(viewport.left+viewport.right)/2)*viewport.zoom,
                top:(bounds.top+bounds.height/2-(viewport.top+viewport.bottom)/2)*viewport.zoom,behavior:'instant'});
            window.MapScene.clampScroll(); refresh();
        }
        function iconClick(event) {
            if (dismissed || !event.target.closest?.('#hudPlayerAvatar,.hud-destination-icon')) return;
            dismissed = true; guide.hidden = true;
            // Camera metadata updates the last safe checkpoint, never a half-completed game action.
            window.localMatchSession?.cameraChanged(); refresh();
        }
        function dispose() {
            if (disposed) return; disposed = true;
            observer.disconnect(); resize.disconnect(); if (frame) cancelAnimationFrame(frame);
            button.removeEventListener('click',overview); screen.removeEventListener('click',iconClick,true);
            window.removeEventListener('resize',refresh); window.removeEventListener('local-action-finished',refresh);
            document.removeEventListener('visibilitychange',refresh);
            screen.classList.remove('has-overview-map-control'); screen.style.removeProperty('--overview-distances-bottom');
            button.remove(); guide.remove(); probe.remove(); if (current?.button === button) current = null;
        }
        for (const container of [document.body,screen,screen.parentElement].filter(Boolean)) observer.observe(container,{childList:true,attributes:true,attributeFilter:['style','class','hidden','inert']});
        observer.observe(board,{attributes:true,attributeFilter:['style','class']});
        const hud = screen.querySelector('.game-hud'); if (hud) observer.observe(hud,{childList:true,subtree:true,characterData:true});
        collect(document.body);
        const resize = new ResizeObserver(refresh); resize.observe(screen); resize.observe(dice); if (hud) resize.observe(hud);
        button.addEventListener('click',overview); screen.addEventListener('click',iconClick,true);
        window.addEventListener('resize',refresh); window.addEventListener('local-action-finished',refresh);
        document.addEventListener('visibilitychange',refresh);
        current = {button,refresh,dispose,isGuidanceDismissed:()=>dismissed,isOverviewActive:()=>!disposed && allowed() && fullMap()}; refresh();
    }
    window.MapOverviewControls = Object.freeze({attach,refresh:()=>current?.refresh(),isOverviewActive:()=>current?.button.isConnected && current.isOverviewActive(),isGuidanceDismissed:()=>current?.button.isConnected && current.isGuidanceDismissed() === true});
})();
