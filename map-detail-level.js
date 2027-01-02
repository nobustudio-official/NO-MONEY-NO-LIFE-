/* Rendering detail is local to this screen; square data and hit targets stay intact. */
(function () {
    'use strict';
    const states = new WeakMap();
    // Late image/camera callbacks must not recreate a retired map's state.
    const disposedBoards = new WeakSet();
    const disposedImages = new WeakSet();
    const touchDevice = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    const overscan = touchDevice ? 96 : 220;
    const pendingImages = new Map();
    const imageCache = new Map();
    const activeLoads = new Set();
    const activeRequests = new Map();
    const maxConcurrentImageLoads = touchDevice ? 1 : 2;
    let pumpScheduled = false;
    let pumpTimer = 0, pageSuspended = false;
    // Each map releases only its own pause, including during screen replacement.
    const scrollPauses = new Set();
    const cameraJumps = new Set();
    const presentationJobs = new Map();
    const presentationWaiters = new Map();
    let presentationFrame = 0;

    function imageWorkPaused() {
        return document.hidden || pageSuspended;
    }

    function syncImageWork() {
        if (imageWorkPaused()) {
            clearTimeout(pumpTimer);
            pumpTimer = 0; pumpScheduled = false;
            if (presentationFrame) cancelAnimationFrame(presentationFrame);
            presentationFrame = 0;
        } else {
            scheduleImagePump();
            schedulePresentation();
        }
    }
    document.addEventListener?.('visibilitychange', syncImageWork);
    window.addEventListener?.('pagehide', () => { pageSuspended = true; syncImageWork(); });
    window.addEventListener?.('pageshow', () => { pageSuspended = false; syncImageWork(); });

    function imageGroup(element) {
        if (element.classList.contains('map-space-icon') || element.classList.contains('map-bridge-image')) return 1;
        return element.closest?.('.map-workshop-objects') ? 2 : 0;
    }

    function isLowDetail(board) {
        const state = states.get(board);
        if (!touchDevice) return false;
        const zoom = state?.zoom ?? (typeof getMapZoomUI === 'function' ? getMapZoomUI() : 1);
        return state?.lowDetail ?? zoom < .5;
    }

    function presentationPaused(board) {
        const state = states.get(board);
        return imageWorkPaused() || state?.detailPending || isLowDetail(board) || state?.cameraJumps.size ||
            window.MapScene?.isViewportResizing?.() || board.classList.contains('map-zoom-interacting');
    }

    function updateCameraActivity(board, state) {
        if (!touchDevice || state.disposed) return;
        const moving = state.scrolling || state.cameraMotions.size > 0;
        const busy = moving || state.cameraJumps.size > 0 || window.TurnHandoff?.isActive?.() === true;
        if (board.classList.contains('map-camera-busy') !== busy) {
            board.classList.toggle('map-camera-busy', busy);
            if (busy) window.MapWorkshopScene?.pauseDetail?.(board);
        }
        if (moving) scrollPauses.add(state); else scrollPauses.delete(state);
    }

    function beginCameraMotion(board) {
        const state = stateFor(board);
        if (!touchDevice || !state) return () => {};
        const token = {};
        state.cameraMotions.add(token);
        updateCameraActivity(board, state);
        return () => {
            if (!state.cameraMotions.delete(token) || state.disposed) return;
            updateCameraActivity(board, state);
            if (state.detailPending && !state.cameraMotions.size && !state.scrolling) setZoom(board, state.zoom);
            scheduleImagePump();
            schedulePresentation();
            state.schedule();
        };
    }

    function notifyPresentationWaiters() {
        for (const [board, finish] of presentationWaiters) {
            if (![...presentationJobs.values()].some(job => job.board === board)) finish();
        }
    }

    function waitForPresentation(board, timeout) {
        if (![...presentationJobs.values()].some(job => job.board === board)) return Promise.resolve();
        const state = states.get(board);
        if (!state || state.disposed) return Promise.resolve();
        return new Promise(resolve => {
            const finish = () => {
                clearTimeout(timer);
                state.waits.delete(finish);
                if (presentationWaiters.get(board) === finish) presentationWaiters.delete(board);
                resolve();
            };
            presentationWaiters.get(board)?.();
            presentationWaiters.set(board, finish);
            state.waits.add(finish);
            const timer = setTimeout(finish, timeout);
            schedulePresentation();
        });
    }

    function schedulePresentation() {
        if (!imageWorkPaused() && !presentationFrame && presentationJobs.size) presentationFrame = requestAnimationFrame(flushPresentation);
    }

    function queuePresentation(element, apply, request = null) {
        if (request?.settled) return;
        const board = request?.board || element.closest?.('#mapBoard');
        if (!board || (!touchDevice && !imageWorkPaused())) { apply(); return; }
        if (disposedBoards.has(board) || disposedImages.has(element)) return;
        presentationJobs.set(request || element, { element, board, group: imageGroup(element), apply, request });
        schedulePresentation();
    }

    function flushPresentation() {
        presentationFrame = 0;
        if (imageWorkPaused()) return;
        const available = [];
        for (const [key, job] of presentationJobs) {
            if (!job.element.isConnected || disposedBoards.has(job.board)) {
                presentationJobs.delete(key);
                if (job.request) settleRequest(job.request);
                continue;
            }
            if (presentationPaused(job.board)) continue;
            const state = states.get(job.board);
            // Squares and objects may appear during travel. Only new scenery
            // bindings wait; object visibility does not depend on terrain loads.
            if ((state?.scrolling || state?.cameraMotions.size) && job.group === 0 && job.request) continue;
            available.push([key, job]);
        }
        if (!available.length) { notifyPresentationWaiters(); return; }
        const group = available.some(([, job]) => job.group === 1) ? 1 : Math.min(...available.map(([, job]) => job.group));
        if (group === 1) available.sort(([, a], [, b]) =>
            (a.request?.priority ?? 0) - (b.request?.priority ?? 0) ||
            (a.request?.distance ?? 0) - (b.request?.distance ?? 0));
        // Prioritize square illustrations, one at a time, without a stop-time burst.
        let budget = [1, 1, 2][group];
        for (const [key, job] of available) {
            if (job.group !== group || !presentationJobs.has(key)) continue;
            presentationJobs.delete(key);
            job.apply();
            if (--budget === 0) break;
        }
        schedulePresentation();
        notifyPresentationWaiters();
    }

    function showImage(element) {
        if (element.style.visibility === 'hidden') queuePresentation(element, () => {
            element.style.visibility = '';
            states.get(element.closest?.('#mapBoard'))?.schedule();
        });
    }

    function hideImage(element) {
        presentationJobs.delete(element);
        if (element.style.visibility !== 'hidden') element.style.visibility = 'hidden';
        if (!(element.complete && element.naturalWidth)) releaseImage(element);
    }

    function cancelDetailTransition(state) {
        clearTimeout(state.detailTimer);
        cancelAnimationFrame(state.detailFrame);
        state.detailTimer = 0;
        state.detailFrame = 0;
        state.detailVersion++;
    }

    function scheduleDetailCommit(board, state) {
        if (state.detailFrame || state.disposed) return;
        const version = state.detailVersion;
        state.detailFrame = requestAnimationFrame(now => {
            state.detailFrame = 0;
            if (version !== state.detailVersion || state.disposed || !board.isConnected) return;
            const lowDetail = state.zoom < .5;
            if (!lowDetail && (state.previewing || state.scrolling || state.cameraMotions.size ||
                board.classList.contains('map-zoom-interacting'))) return;
            if (window.MapScene?.isViewportResizing?.() || window.MapScene?.ensureViewportStable?.(board) === false) return;

            const previous = state.lowDetail;
            if (previous && !lowDetail) prepareNormalPresentation(board);
            state.lowDetail = lowDetail;
            state.detailPending = false;
            // Register the destination viewport before drawing. The old mode's
            // CSS remains in place until the new buffer has been painted.
            if (!lowDetail) cull(board, state);
            if (window.MapViewportRenderer?.present?.(board, now) === false) {
                state.lowDetail = previous;
                state.detailPending = true;
                scheduleDetailCommit(board, state);
                return;
            }
            if (version !== state.detailVersion || state.disposed) return;
            if (lowDetail && !previous) cancelPendingImages(board);
            window.MapOverviewCache?.setZoom(board, state.zoom);
            if (!lowDetail) window.MapBackgroundCache?.showFallback?.(board);
            state.schedule();
            scheduleImagePump();
            schedulePresentation();
        });
    }

    function cancelPendingImages(board) {
        for (const request of [...pendingImages.values(), ...activeRequests.values()]) {
            if (request.board === board) releaseImage(request.element);
        }
        for (const [key, job] of presentationJobs) if (job.board === board) presentationJobs.delete(key);
        notifyPresentationWaiters();
    }

    function prepareNormalPresentation(board) {
        // The lightweight parent still hides detail here. Hide only loaded
        // display elements before revealing them through the paced queue.
        for (const image of board.querySelectorAll('img')) {
            if (!image.complete || !image.naturalWidth || image.closest('.boss-node')) continue;
            if (image.closest('.map-background') || image.closest('.map-workshop-objects')) {
                if (image.style.visibility !== 'hidden') image.style.visibility = 'hidden';
            }
        }
    }

    function settleRequest(request, image = null, error = null) {
        if (request.settled) return;
        request.settled = true;
        request.cleanup?.();
        if (pendingImages.get(request.element) === request) pendingImages.delete(request.element);
        if (activeRequests.get(request.element) === request) activeRequests.delete(request.element);
        presentationJobs.delete(request);
        request.entry.requests.delete(request);
        if (error) request.reject(error); else request.resolve(image);
        schedulePresentation();
    }

    function attachImage(request) {
        if (request.settled) return;
        const { element, entry } = request;
        pendingImages.delete(element);
        activeRequests.set(element, request);
        const finish = () => {
            if (element.naturalWidth) showImage(element);
            settleRequest(request, element.naturalWidth ? element : null);
        };
        const fail = () => settleRequest(request, null, new Error(`画像を表示できません: ${entry.url}`));
        const timer = setTimeout(fail, 4000);
        request.cleanup = () => {
            clearTimeout(timer);
            element.removeEventListener('load', finish);
            element.removeEventListener('error', fail);
        };
        element.addEventListener('load', finish, { once: true });
        element.addEventListener('error', fail, { once: true });
        element.decoding = 'async';
        if (element.getAttribute('src') !== entry.url) element.src = entry.url;
        if (element.complete && element.naturalWidth) finish();
    }

    function startImageLoad(entry, priority) {
        entry.loading = true;
        activeLoads.add(entry);
        const image = entry.image;
        image.decoding = 'async';
        if ('fetchPriority' in image) image.fetchPriority = priority === 0 ? 'high' : 'low';
        const cleanup = () => {
            clearTimeout(timer);
            image.onload = image.onerror = null;
            entry.loading = false;
            activeLoads.delete(entry);
            entry.cancel = null;
        };
        const finish = error => {
            if (!entry.loading) return;
            cleanup();
            if (error) {
                imageCache.delete(entry.url);
                image.removeAttribute('src');
                for (const request of [...entry.requests]) settleRequest(request, null, error);
            } else {
                entry.ready = true;
                entry.width = image.naturalWidth;
                entry.height = image.naturalHeight;
                for (const request of [...entry.requests]) {
                    queuePresentation(request.element, () => attachImage(request), request);
                    if (request.element.classList.contains('map-space-icon')) {
                        window.MapViewportRenderer?.schedule(request.board, false, false);
                    }
                }
            }
            scheduleImagePump();
        };
        const timer = setTimeout(() => finish(new Error(`画像読み込みがタイムアウトしました: ${entry.url}`)), 6000);
        entry.cancel = () => {
            cleanup();
            image.removeAttribute('src');
            imageCache.delete(entry.url);
            scheduleImagePump();
        };
        image.onload = async () => {
            if (!entry.loading) return;
            entry.decoding = true;
            try {
                if (typeof image.decode === 'function') await image.decode();
                finish();
            } catch (error) { finish(error); }
            finally { entry.decoding = false; }
        };
        image.onerror = () => finish(new Error(`画像を読み込めません: ${entry.url}`));
        image.src = entry.url;
    }

    function pumpImageLoads() {
        pumpScheduled = false;
        pumpTimer = 0;
        if (imageWorkPaused()) return;
        while (activeLoads.size < maxConcurrentImageLoads) {
            const request = [...pendingImages.values()].filter(request => {
                if (request.entry.loading || request.entry.ready) return false;
                if (!request.board) return true;
                if (cameraJumps.size || window.MapScene?.isViewportResizing?.()) return false;
                if (scrollPauses.size && imageGroup(request.element) === 0) return false;
                if (states.get(request.board)?.detailPending || (touchDevice && isLowDetail(request.board))) return false;
                if (touchDevice && request.board.classList.contains('map-zoom-interacting')) return false;
                return true;
            }).sort((a, b) => a.priority - b.priority ||
                Number(imageGroup(b.element) === 1) - Number(imageGroup(a.element) === 1) ||
                imageGroup(a.element) - imageGroup(b.element) || a.distance - b.distance)[0];
            if (!request) break;
            startImageLoad(request.entry, request.priority);
        }
    }

    function scheduleImagePump() {
        if (imageWorkPaused() || pumpScheduled || !pendingImages.size) return;
        pumpScheduled = true;
        pumpTimer = setTimeout(pumpImageLoads, 32);
    }

    function releaseImage(element) {
        presentationJobs.delete(element);
        const request = pendingImages.get(element) || activeRequests.get(element);
        if (request) {
            settleRequest(request);
            const entry = request.entry;
            if (!entry.ready && !entry.requests.size) {
                // Let an already-started decode finish in its single slot;
                // aborting it and starting another decode can overlap work.
                if (!entry.decoding) {
                    if (entry.cancel) entry.cancel(); else imageCache.delete(entry.url);
                }
            }
        }
        // Decoded cache owners are independent of display elements and players.
        if (element.hasAttribute('src')) element.removeAttribute('src');
        if (request) scheduleImagePump();
    }

    function enqueueImage(element, image, priority = 1, distance = 0) {
        const board = element.closest?.('#mapBoard');
        if (!image || disposedImages.has(element) || (board && disposedBoards.has(board))) return Promise.resolve(null);
        const url = new URL(image, document.baseURI).href;
        const current = pendingImages.get(element) || activeRequests.get(element);
        if (current?.entry.url === url) {
            current.priority = priority;
            current.distance = distance;
            return current.promise;
        }
        if (imageCache.get(url)?.ready && element.src === url && element.complete && element.naturalWidth) {
            return Promise.resolve(element);
        }
        releaseImage(element);
        let entry = imageCache.get(url);
        if (!entry) {
            entry = { url, image: new Image(), ready: false, loading: false, requests: new Set() };
            imageCache.set(url, entry);
        }
        let resolve, reject;
        const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
        const request = { element, board, image: url, entry, priority, distance, promise, resolve, reject, settled: false };
        pendingImages.set(element, request);
        entry.requests.add(request);
        if (entry.ready) queuePresentation(element, () => attachImage(request), request); else scheduleImagePump();
        return promise;
    }

    function loadImage(element, image, priority = 1) {
        return enqueueImage(element, image, priority, 0);
    }

    function getCachedImage(image) {
        if (!image) return null;
        const entry = imageCache.get(new URL(image, document.baseURI).href);
        return entry?.ready && entry.image.complete && entry.image.naturalWidth ? entry.image : null;
    }

    function updateImagePriority(element, priority, distance = 0) {
        const request = pendingImages.get(element) || activeRequests.get(element);
        if (request) { request.priority = priority; request.distance = distance; }
    }

    function imagePriority(tile, visible) {
        if (!visible) return { priority: 1, distance: 0 };
        const isVisible = intersects(tile, visible);
        const centerX = (visible.left + visible.right) / 2;
        const centerY = (visible.top + visible.bottom) / 2;
        return { priority: isVisible ? 0 : 1,
            distance: (tile.x + tile.width / 2 - centerX) ** 2 + (tile.y + tile.height / 2 - centerY) ** 2 };
    }

    function intersects(tile, bounds) {
        return tile.x < bounds.right && tile.x + tile.width > bounds.left &&
            tile.y < bounds.bottom && tile.y + tile.height > bounds.top;
    }

    function setTileSources(tiles, bounds, visible) {
        let ready = true;
        for (const tile of tiles) {
            const element = tile.element;
            if (disposedImages.has(element) || disposedBoards.has(element.closest?.('#mapBoard'))) continue;
            if (!bounds || !intersects(tile, bounds)) {
                hideImage(element);
                continue;
            }
            if (element.complete && element.naturalWidth) showImage(element);
            else if (touchDevice) element.style.visibility = 'hidden';
            const rank = imagePriority(tile, visible);
            if (!element.hasAttribute('src') || (element.complete && !element.naturalWidth)) {
                enqueueImage(element, tile.image, rank.priority, rank.distance).catch(() => {});
            } else {
                updateImagePriority(element, rank.priority, rank.distance);
            }
            if (visible && intersects(tile, visible) && (!(element.complete && element.naturalWidth) || element.style.visibility === 'hidden')) ready = false;
        }
        if (pendingImages.size) scheduleImagePump();
        return ready;
    }

    function stateFor(board) {
        if (!board || disposedBoards.has(board)) return null;
        let state = states.get(board);
        if (state) return state;
        const area = board.closest('.map-area');
        state = { area, nodes: [], nodeIndex: null, activeNodes: new Set(), important: [], bossPieces: [], zoom: 1, frame: 0, scrollSettleTimer: 0, lowDetail: null,
            detailPending: false, detailTimer: 0, detailFrame: 0, detailVersion: 0, previewing: false, cameraMotions: new Set(), lastCullTime: -Infinity,
            cameraJumps: new Set(), waits: new Set(), disposed: false, visibleOnly: false, scrolling: false };
        states.set(board, state);
        const schedule = () => {
            if (state.disposed || !board.isConnected || state.frame || state.cameraJumps.size || state.detailPending || window.MapScene?.isViewportResizing?.()) return;
            state.frame = requestAnimationFrame(now => {
                state.frame = 0;
                if (state.disposed || !board.isConnected) return;
                if (state.detailPending || board.classList.contains('map-zoom-interacting') || window.MapScene?.isViewportResizing?.()) return;
                if (touchDevice && (state.scrolling || state.cameraMotions.size) && now - state.lastCullTime < 32) {
                    schedule();
                    return;
                }
                state.lastCullTime = now;
                const visible = cull(board, state);
                if (visible) window.MapOverviewCache?.setMobileViewport?.(board, visible, state.zoom, { visibleOnly: state.visibleOnly });
            });
        };
        state.schedule = schedule;
        state.onScroll = () => {
            if (state.disposed || state.cameraJumps.size) return;
            if (state.visibleOnly) { schedule(); return; }
            state.scrolling = true;
            // Defer scenery decodes; squares and objects share the single load
            // slot without waiting for the camera to stop.
            updateCameraActivity(board, state);
            clearTimeout(state.scrollSettleTimer);
            state.scrollSettleTimer = setTimeout(() => {
                state.scrollSettleTimer = 0;
                if (state.disposed) return;
                state.scrolling = false;
                updateCameraActivity(board, state);
                if (state.detailPending) setZoom(board, state.zoom);
                scheduleImagePump();
                schedulePresentation();
                schedule();
            }, 160);
            scheduleImagePump();
            schedule();
        };
        area?.addEventListener('scroll', state.onScroll, { passive: true });
        state.observer = new ResizeObserver(() => {
            window.MapScene?.scheduleViewportResize?.(area);
        });
        state.observer.observe(area || board);
        if (area) state.observer.observe(board);
        return state;
    }

    function dispose(board) {
        if (!board || disposedBoards.has(board)) return;
        window.MapViewportRenderer?.dispose(board);
        disposedBoards.add(board);
        window.MapScene?.invalidateCameraLimits?.(board);
        const state = states.get(board);
        if (state) {
            state.disposed = true;
            state.observer.disconnect();
            state.area?.removeEventListener('scroll', state.onScroll);
            if (state.frame) cancelAnimationFrame(state.frame);
            clearTimeout(state.scrollSettleTimer);
            cancelDetailTransition(state);
            scrollPauses.delete(state);
            for (const token of state.cameraJumps) cameraJumps.delete(token);
            state.cameraJumps.clear();
            state.cameraMotions.clear();
            for (const stopWaiting of state.waits) stopWaiting();
            state.waits.clear();
            state.nodes = []; state.important = []; state.bossPieces = [];
            state.nodeIndex = null; state.activeNodes.clear();
            state.area = state.observer = state.onScroll = state.schedule = null;
            state.frame = state.scrollSettleTimer = 0;
            states.delete(board);
        }
        const images = new Set(board.querySelectorAll('img'));
        for (const [element, request] of [...pendingImages, ...activeRequests]) {
            if (request.board === board) images.add(element);
        }
        for (const image of images) {
            disposedImages.add(image);
            releaseImage(image);
        }
        for (const [key, job] of presentationJobs) if (job.board === board) presentationJobs.delete(key);
        scheduleImagePump();
    }

    function cull(board, state) {
        if (state.disposed || !board.isConnected || !state.area || state.cameraJumps.size) return;
        const viewport = window.MapScene.getViewport(board);
        if (!viewport) return;
        const { zoom, left: viewLeft, right: viewRight, top: viewTop, bottom: viewBottom } = viewport;
        const visible = { left: viewLeft, right: viewRight, top: viewTop, bottom: viewBottom };
        // The flat map shows every marker. Keep the previous normal-mode index
        // intact until the first normal paint, even if the camera moved far away.
        if (state.lowDetail && board.classList.contains('map-low-detail-active')) return visible;
        const margin = overscan / zoom;
        const { left, right, top, bottom } = { left: visible.left - margin, right: visible.right + margin,
            top: visible.top - margin, bottom: visible.bottom + margin };
        const near = state.visibleOnly ? visible : { left, right, top, bottom };
        if (!state.lowDetail) {
            if (!window.MapViewportRenderer?.setViewport(board, near, visible, state.nodes)) {
                window.MapBackgroundCache?.setViewport(board, near, visible);
                window.MapRoadCache?.setViewport(board, near, visible);
            }
            window.MapWorkshopScene?.setViewport(board, near, visible);
        }
        const candidates = state.nodeIndex?.query({ left, right, top, bottom }) || new Set();
        for (const row of state.activeNodes) candidates.add(row);
        const active = new Set();
        for (const row of candidates) {
            const outside = row.x < left || row.x > right || row.y < top || row.y > bottom;
            if (!outside) active.add(row);
            if (row.outside !== outside) {
                row.outside = outside;
                row.node.classList.toggle('map-detail-offscreen', outside);
            }
            if (touchDevice && !state.lowDetail && row.icon?.isConnected && !row.node.classList.contains('boss-node')) {
                const onScreen = row.x + 64 >= visible.left && row.x - 64 <= visible.right &&
                    row.y + 64 >= visible.top && row.y - 64 <= visible.bottom;
                // The parent node handles offscreen visibility. Keep its loaded
                // illustration intact so panning back does not need a reveal job.
                if (row.icon.complete && row.icon.naturalWidth) showImage(row.icon);
                else if (outside) releaseImage(row.icon);
                else enqueueImage(row.icon, row.icon.dataset.highQualitySrc, onScreen ? 0 : 1,
                    (row.x - (visible.left + visible.right) / 2) ** 2 + (row.y - (visible.top + visible.bottom) / 2) ** 2).catch(() => {});
            }
        }
        state.activeNodes = active;
        schedulePresentation();
        return visible;
    }

    function beginCameraJump(board) {
        const state = stateFor(board);
        if (!state) return null;
        const token = {};
        cameraJumps.add(token);
        state.cameraJumps.add(token);
        clearTimeout(state.scrollSettleTimer);
        state.scrollSettleTimer = 0;
        state.scrolling = false;
        updateCameraActivity(board, state);
        cancelPendingImages(board);
        if (state.frame) cancelAnimationFrame(state.frame);
        state.frame = 0;
        let finishing;
        return { finish() {
            if (finishing) return finishing;
            if (state.disposed) return finishing = Promise.resolve();
            finishing = (async () => {
                state.cameraJumps.delete(token);
                cameraJumps.delete(token);
                updateCameraActivity(board, state);
                if (state.cameraJumps.size) return;
                let timeout, stopWaiting;
                state.visibleOnly = true;
                const deadline = performance.now() + 1500;
                try {
                    // Rebuild requests only after the destination camera coordinates are final.
                    // Reuse decoded images; cancel only unfinished requests outside the new view.
                    const visible = board.isConnected && cull(board, state);
                    const overviewReady = visible && window.MapOverviewCache?.setMobileViewport?.(board, visible, state.zoom, { visibleOnly: true });
                    scheduleImagePump();
                    const visibleLoads = [...pendingImages.values(), ...activeRequests.values()]
                        .filter(request => request.board === board && request.priority === 0).map(request => request.promise);
                    await Promise.race([
                        Promise.allSettled([overviewReady, ...visibleLoads]).then(() =>
                            waitForPresentation(board, Math.max(0, deadline - performance.now())))
                            .then(() => window.MapViewportRenderer?.whenPresented(board)),
                        new Promise(resolve => {
                            stopWaiting = () => { clearTimeout(timeout); resolve(); };
                            state.waits.add(stopWaiting);
                            timeout = setTimeout(stopWaiting, 1500);
                        })
                    ]);
                } finally {
                    clearTimeout(timeout);
                    state.waits.delete(stopWaiting);
                    state.visibleOnly = false;
                    if (!state.disposed) {
                        scheduleImagePump();
                        state.schedule();
                    }
                }
            })();
            return finishing;
        } };
    }

    function setZoom(board, zoom, options = {}) {
        const state = stateFor(board);
        if (!state) return;
        const changed = state.zoom !== zoom || state.previewing;
        if (changed || options.preview === true) window.MapScene.invalidateCameraLimits(board);
        state.zoom = zoom;
        state.previewing = options.preview === true;
        if (touchDevice) {
            if (changed || state.previewing) cancelDetailTransition(state);
            if (state.lowDetail === null) {
                state.lowDetail = true;
                state.detailPending = true;
                window.MapOverviewCache?.setZoom(board, zoom);
            }
            const needsCommit = state.detailPending || state.lowDetail !== (zoom < .5);
            const viewportReady = !needsCommit || window.MapScene?.ensureViewportStable?.(board) !== false;
            if (!viewportReady || window.MapScene?.isViewportResizing?.()) prepareViewportResize(board);
            else if (zoom < .5) {
                if (changed || needsCommit) {
                    state.detailPending = true;
                    scheduleDetailCommit(board, state);
                }
            } else if (state.previewing) prepareViewportResize(board);
            else if (changed || (state.detailPending && !state.detailTimer && !state.detailFrame)) {
                state.detailPending = true;
                clearTimeout(state.detailTimer);
                state.detailTimer = setTimeout(() => {
                    state.detailTimer = 0;
                    scheduleDetailCommit(board, state);
                }, 180);
            } else if (!state.detailPending) window.MapOverviewCache?.setZoom(board, zoom);
        } else {
            state.lowDetail = false;
            if (!state.previewing) window.MapOverviewCache?.setZoom(board, zoom);
        }
        // Avoid invalidating inherited styles on every road, SVG and icon.
        // Keep pieces at their normal map-relative size from 0.5 upwards.
        // Counter-scale below that point so they stay legible without a jump.
        const emphasis = zoom < .5 ? .5 / zoom : 1;
        const value = String(emphasis);
        for (const element of state.important) {
            if (element.style.getPropertyValue('--map-important-scale') !== value) {
                element.style.setProperty('--map-important-scale', value);
            }
        }
        // A player standing on the enlarged boss square must cancel its scale too.
        for (const row of state.bossPieces) {
            const scale = String(row.base * emphasis);
            if (row.piece.style.getPropertyValue('--piece-node-scale') !== scale) {
                row.piece.style.setProperty('--piece-node-scale', scale);
            }
        }
        if (options.preview !== true) {
            scheduleImagePump();
            state.schedule();
        }
        window.MapViewportRenderer?.schedule(board, changed || options.preview === true, changed);
    }

    function prepareViewportResize(board) {
        const state = states.get(board);
        if (!touchDevice || !state) return;
        const alreadyPending = state.detailPending && !state.detailTimer;
        cancelDetailTransition(state);
        state.detailPending = true;
        if (!alreadyPending) window.MapBackgroundCache?.showFallback?.(board);
    }

    function refreshPieces(board, zoom) {
        const state = stateFor(board);
        if (!state) return;
        state.important = [...board.querySelectorAll('.player-piece,.boss-node')];
        state.bossPieces = [...board.querySelectorAll('.boss-node .player-piece')].map(piece => ({
            piece,
            base: parseFloat(piece.style.getPropertyValue('--piece-node-scale')) /
                (parseFloat(piece.closest('.boss-node').style.getPropertyValue('--map-important-scale')) || 1)
        }));
        if (board.style.getPropertyValue('--map-important-scale')) board.style.removeProperty('--map-important-scale');
        setZoom(board, zoom);
    }

    function refresh(board, zoom) {
        const state = stateFor(board);
        if (!state) return;
        state.nodes = [...board.querySelectorAll('.map-node')].map(node => ({
            node, icon: node.querySelector('.map-space-icon'), x: parseFloat(node.style.left), y: parseFloat(node.style.top), outside: true
        }));
        state.nodeIndex = window.MapScene.createSpatialIndex(state.nodes, row => ({ left: row.x, right: row.x, top: row.y, bottom: row.y }));
        state.activeNodes.clear();
        for (const row of state.nodes) if (!row.node.classList.contains('map-detail-offscreen')) row.node.classList.add('map-detail-offscreen');
        window.MapScene.invalidateCameraLimits(board);
        refreshPieces(board, zoom);
        cull(board, state);
    }
    window.MapDetailLevel = Object.freeze({ refresh, refreshPieces, setZoom, dispose, touchDevice, setTileSources,
        isLowDetail, prepareViewportResize, queuePresentation,
        cancelPresentation: element => presentationJobs.delete(element),
        loadImage, getCachedImage, requestImage: enqueueImage, updateImagePriority, releaseImage, beginCameraJump, beginCameraMotion,
        resumeWork() {
            const board = document.getElementById('mapBoard'), state = states.get(board);
            if (state) updateCameraActivity(board, state);
            scheduleImagePump();
            schedulePresentation();
            state?.schedule();
        },
        isCameraJumping: board => Boolean(states.get(board)?.cameraJumps.size),
        scheduleViewport: board => stateFor(board)?.schedule() });
})();
