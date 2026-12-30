// The lobby only transports player identities and commands. All gameplay is
// presented by game.js using the same controls, dice and board as local play.
window.RoomMatch = (() => {
    'use strict';
    const code = new URLSearchParams(location.search).get('match');
    if (!/^\d{6}$/.test(code || '')) return null;
    const endpoint = 'https://nmnl-dice-room.nobustudio-official.chatgpt.site/room';
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    let state, key, timer, pending = Promise.resolve(), writes = 0, generation = 0;
    let disconnected = false, stopped = false, status, table;
    let shown = 0, playing = false, rolling = null, animating = false, restoring = false;
    const mine = () => state && state.turn === state.me && state.seq === shown;
    function lock() {
        if (!table) return;
        table.lock(!playing || !mine() || animating || disconnected || stopped);
    }
    function notice(text) {
        if (!status) {
            status = document.createElement('div');
            status.setAttribute('role','status');
            status.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:12%;transform:translateX(-50%);color:white;background:#102946f2;padding:10px 18px;border-radius:10px;pointer-events:none';
            document.body.append(status);
        }
        status.textContent = text;
        status.hidden = !text;
    }
    function unavailable() {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        lock();
        if (localStorage.getItem('dice1-room') === code) localStorage.removeItem('dice1-room');
        alert('対戦に復帰できませんでした。入室画面に戻ります。');
        location.replace('./online/');
    }
    async function request(body) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8500);
        try {
            const response = await fetch(endpoint, {
                method:'POST', credentials:'omit', headers:{'Content-Type':'application/json'},
                body:JSON.stringify({key,code,...body}), signal:controller.signal
            });
            if ([403,404].includes(response.status)) { unavailable(); return null; }
            if (response.status >= 500) throw Error('Room temporarily unavailable');
            const data = await response.json();
            return {ok:response.ok, data};
        } finally { clearTimeout(timeout); }
    }
    function accept(result) {
        if (!result || !result.ok || stopped) return;
        if (disconnected) { disconnected = false; notice(''); }
        const next = result.data;
        if (!next.same && (!state || next.rev > state.rev)) state = next;
        lock();
        refresh();
    }
    function retry() {
        disconnected = true;
        notice('再接続しています…');
        lock();
    }
    function schedule() {
        clearTimeout(timer);
        if (stopped || document.hidden || writes) return;
        timer = setTimeout(poll, disconnected ? 1600 : mine() ? 1800 : 460);
    }
    async function poll() {
        if (writes || stopped || document.hidden) return;
        const token = ++generation;
        try {
            const result = await request({action:'poll', rev:state.rev});
            if (token === generation) accept(result);
        } catch { if (token === generation) retry(); }
        finally { if (token === generation) schedule(); }
    }
    // Serialise rapid arrows, undo and arrival. A lost acknowledgement can
    // only retry its original revision, never the next player's command.
    function send(action, extra = {}) {
        const seq = state.seq;
        ++writes; ++generation;
        clearTimeout(timer);
        const run = async () => {
            if (stopped || state.seq !== seq) return {ok:false};
            const body = {action, rev:state.rev, ...extra};
            while (!stopped) {
                try {
                    let result = await request(body);
                    if (!result) break;
                    if (!result.ok) {
                        const latest = await request({action:'poll'});
                        accept(latest);
                        if (!latest || stopped) break;
                        const applied = state.seq !== seq || (action === 'roll' && state.die)
                            || (action === 'reveal' && state.revealed)
                            || (action === 'advance' && state.intro > extra.step);
                        if (!applied && !['progress','travel'].includes(action)) {
                            console.warn('Room command declined', action, result.data.message);
                            location.reload();
                            return {ok:false};
                        }
                    } else accept(result);
                    return {ok:true, result:state.die};
                } catch {
                    retry();
                    await wait(1200);
                }
            }
            return {ok:false};
        };
        const job = pending.then(run).finally(() => { --writes; schedule(); });
        pending = job;
        return job;
    }
    async function connect() {
        key = localStorage.getItem('dice1-key');
        if (!key) { unavailable(); return; }
        while (!stopped) {
            try {
                let result = await request({action:'poll'});
                if (!result) return;
                if (!result.data.started) { location.replace('./online/?room='+code); return; }
                if (!result.data.native) result = await request({action:'adopt'});
                if (!result?.ok) { await wait(1200); continue; }
                state = result.data;
                shown = state.seq;
                restoring = state.ready;
                disconnected = false;
                notice('');
                break;
            } catch { retry(); await wait(1200); }
        }
        const wake = () => {
            clearTimeout(timer);
            if (document.hidden) return;
            if (!writes) poll();
        };
        document.addEventListener('visibilitychange', wake);
        window.addEventListener('pageshow', wake);
        window.addEventListener('online', wake);
        schedule();
        return state;
    }
    function watchIntro(apply) {
        const timer = setInterval(() => { if (!document.hidden) apply(state.intro); }, 75);
        return () => clearInterval(timer);
    }
    const sync = {
        requestDice: () => send('roll'),
        revealDice: () => send('reveal')
    };
    // A follower uses the same tap-to-stop animation, then the same step and
    // camera functions. Polls may combine several actions into one snapshot.
    async function refresh() {
        if (!playing || !table || animating || stopped || document.hidden) return;
        animating = true;
        try {
            const frame = state;
            const advanced = frame.seq > shown;
            const actor = shown % frame.players.length;
            const record = advanced && frame.seq === shown+1 ? frame.log.at(-1) : null;
            if (advanced) lock();
            if (actor !== frame.me && (record || !advanced && frame.die)) {
                if (!rolling) rolling = table.remoteDice();
                if (!record && !frame.revealed) return;
                rolling.stop(record ? record.die : frame.die);
                await rolling.done;
                await table.follow(record?.path || frame.travel || frame.trail, record ? record.fast : !!frame.travel, !!(record || frame.travel));
            }
            if (advanced) {
                rolling?.stop.cancel();
                rolling = null;
                await table.handoff(frame);
                shown = frame.seq;
                restoring = false;
            } else if (restoring && actor === frame.me && frame.die) {
                restoring = false;
                table.resume(frame,sync);
            } else restoring = false;
        } catch (error) {
            console.error('Room presentation interrupted',error);
            stopped = true;
            notice('対戦画面を再読み込みしてください。');
        } finally {
            animating = false;
            lock();
            if (state.seq > shown && !document.hidden && !stopped) queueMicrotask(refresh);
        }
    }
    return {
        connect, sync, watchIntro, mine,
        get state() { return state; },
        advance:(step,final) => send('advance',{step,final}),
        progress:path => { if (mine()) send('progress',{path:path.slice()}); },
        travel:path => { if (mine()) send('travel',{path:path.slice()}); },
        arrive:(path,fast) => { if (mine()) send('move',{path,fast}); },
        attach(view) { table = view; shown = state.seq; restoring = state.ready; lock(); },
        begin() { playing = true; lock(); refresh(); }
    };
})();
