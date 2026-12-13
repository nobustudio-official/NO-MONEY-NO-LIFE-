/* Block native browser magnification outside the map while keeping normal
 * one-finger scrolling available. The map's custom touch zoom stays intact.
 */
(() => {
    'use strict';

    const MAP_SELECTOR = '.game-screen .map-area';
    const DETAIL_SELECTOR = '#inventoryPopup, #shopPopup, #squareDetailPanel, #missionsOverlay';
    const MISSION_SELECTOR = '#missionsOverlay';
    const MISSION_LIST_SELECTOR = '#missionsOverlay .ms-list';
    const root = document.documentElement;

    function syncGameZoomLock() {
        const gameIsActive = Boolean(document.querySelector(
            '.game-loading-screen, .game-screen'
        ));
        root.toggleAttribute('data-game-zoom-lock', gameIsActive);
    }

    const screenObserver = new MutationObserver(syncGameZoomLock);
    screenObserver.observe(root, { childList: true, subtree: true });
    syncGameZoomLock();

    function isMapGestureTarget(target) {
        const element = target instanceof Element ? target : target?.parentElement;
        return Boolean(element?.closest(MAP_SELECTOR)) && !element.closest(DETAIL_SELECTOR);
    }

    function preventOutsideMapGesture(event) {
        if (!root.hasAttribute('data-game-zoom-lock')) return;
        if (isMapGestureTarget(event.target)) return;
        if (event.cancelable) event.preventDefault();
    }

    // Safari exposes native pinch gestures through these events.
    document.addEventListener('gesturestart', preventOutsideMapGesture, {
        capture: true,
        passive: false
    });
    document.addEventListener('gesturechange', preventOutsideMapGesture, {
        capture: true,
        passive: false
    });

    function canScrollMissionList(list, delta) {
        if (!list || list.scrollHeight <= list.clientHeight + 1) return false;
        if (delta > 0) return list.scrollTop + list.clientHeight < list.scrollHeight - 1;
        if (delta < 0) return list.scrollTop > 0;
        return false;
    }

    let missionTouch = null;
    // Keep mission scrolling inside its list, including Safari's edge gestures.
    // Other screens retain their existing single-finger behavior.
    function preventOutsideMapMultiTouch(event) {
        if (!root.hasAttribute('data-game-zoom-lock')) { missionTouch = null; return; }
        const element = event.target instanceof Element ? event.target : event.target?.parentElement;
        if (event.touches.length === 1 && element?.closest(MISSION_SELECTOR)) {
            const touch = event.touches[0], previous = missionTouch;
            const start = previous?.id === touch.identifier ? previous : { startX: touch.clientX, startY: touch.clientY };
            missionTouch = { id: touch.identifier, x: touch.clientX, y: touch.clientY, startX: start.startX, startY: start.startY };
            if (event.type === 'touchmove') {
                // Preserve a close-button tap with slight finger movement. Larger drags remain blocked.
                if (element.closest('#missionsOverlay [data-close]')
                    && Math.hypot(touch.clientX-start.startX, touch.clientY-start.startY) <= 8) return;
                const deltaX = previous?.id === touch.identifier ? previous.x - touch.clientX : 0;
                const deltaY = previous?.id === touch.identifier ? previous.y - touch.clientY : 0;
                const list = element.closest(MISSION_LIST_SELECTOR);
                if ((Math.abs(deltaX) > Math.abs(deltaY) || !canScrollMissionList(list, deltaY)) && event.cancelable) event.preventDefault();
            }
            return;
        }
        missionTouch = null;
        if (event.touches.length < 2 || isMapGestureTarget(event.target)) return;
        if (event.cancelable) event.preventDefault();
    }
    for (const type of ['touchstart', 'touchmove']) {
        document.addEventListener(type, preventOutsideMapMultiTouch, {
            capture: true,
            passive: false
        });
    }
    for (const type of ['touchend', 'touchcancel']) {
        document.addEventListener(type, () => { missionTouch = null; }, { capture: true, passive: true });
    }

    // Trackpad pinches are reported as Ctrl+wheel in Chromium browsers.
    document.addEventListener('wheel', event => {
        if (!root.hasAttribute('data-game-zoom-lock')) return;
        const element = event.target instanceof Element ? event.target : event.target?.parentElement;
        if (element?.closest(MISSION_SELECTOR) && !event.ctrlKey) {
            const list = element.closest(MISSION_LIST_SELECTOR);
            if ((Math.abs(event.deltaX) > Math.abs(event.deltaY) || !canScrollMissionList(list, event.deltaY)) && event.cancelable) event.preventDefault();
            return;
        }
        if (event.ctrlKey && element?.closest(DETAIL_SELECTOR) && event.cancelable) event.preventDefault();
    }, { capture: true, passive: false });
})();
