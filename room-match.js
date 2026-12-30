// Only the owner runs local rules. A turn is transferred with its complete
// checkpoint, not when the piece lands. Other clients only present updates.
window.RoomMatch = (() => {
    'use strict';
    const code = new URLSearchParams(location.search).get('match');
    if (!/^\d{6}$/.test(code || '')) return null;
    const endpoint = 'https://nmnl-dice-room.nobustudio-official.chatgpt.site/room';
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const $ = id => document.getElementById(id);
    let key, state, timer, pending = Promise.resolve(), writing = 0, polling = false;
    let view, playing = false, disconnected = false, stopped = false, leaving = false;
    let showing = false, presented = -1, shownTurn = 0, dieView, handing = false, ending = false;
    let offset = 0, setup, lastSave, lastScene = '', lastMotion = '', panel, badge, hint, openMenu;
    const now = () => Date.now()+offset;
    const mine = () => state && !stopped && !handing && state.turn===state.me && shownTurn===state.seq;
    const hidden = () => document.hidden || leaving;
    function clearRoom(){
        if(localStorage.getItem('dice1-room')===code) localStorage.removeItem('dice1-room');
    }
    function title(){stopped=true;location.replace('./');}
    function lost(message){
        if(stopped)return;
        stopped=true; clearTimeout(timer); clearRoom(); panel?.close();
        alert(message); location.replace('./online/');
    }
    function lock(){
        if(view&&!ending)view.lock(!playing||!mine()||disconnected||leaving);
    }
    async function request(body,keepalive=false){
        const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),9000);
        try{
            const res=await fetch(endpoint,{method:'POST',credentials:'omit',keepalive,
                headers:{'Content-Type':'application/json'},signal:controller.signal,
                body:JSON.stringify({key,code,action:'engine',...body})});
            if(res.status===403||res.status===404){lost('対戦が終了したか、参加情報の期限が切れました。');return;}
            if(res.status===409)return {retry:true};
            if(res.status>=500)throw Error('通信を確認しています');
            const data=await res.json();
            if(!res.ok)return {error:data.message};
            return data;
        }finally{clearTimeout(timeout);}
    }
    function accept(data){
        if(!data||stopped||data.error||data.retry)return;
        disconnected=false;
        if(!state||!data.same&&data.rev>state.rev){
            state=data;
            if(state.closed){lost('親が対戦を終了しました。');return;}
            if(!state.started){stopped=true;location.replace('./online/?room='+code);return;}
            if(!state.setup&&setup)setup.finish();
        }
        offset=data.now-Date.now();
        setup?.update();
        lock(); refresh();
    }
    function offline(){
        disconnected=true;
        lock(); setup?.update();
    }
    function schedule(){
        clearTimeout(timer);
        if(stopped||hidden()||writing||state?.finished)return;
        timer=setTimeout(poll,disconnected?1500:setup?650:mine()?1750:500);
    }
    async function poll(){
        if(polling||writing||hidden()||stopped)return;
        polling=true;
        try{accept(await request({cmd:'look',rev:state?.rev}));}
        catch{offline();}
        finally{polling=false;schedule();}
    }
    // All commands are sequential, with one stable id for retries.
    function send(cmd,extra={}){
        const seq=state.seq,opId=crypto.randomUUID();
        ++writing;clearTimeout(timer);
        const run=async()=>{
            if(stopped||state.seq!==seq&&cmd!=='quit')return {ok:false};
            const body={cmd,seq,serial:state.serial,opId,...extra};
            while(!stopped){
                try{
                    const data=await request(body);
                    if(!data)return {ok:false};
                    if(data.retry){await wait(350);continue;}
                    if(data.error){
                        console.warn('[対戦]',cmd,data.error);
                        if(setup){await pollSetup();return {ok:false};}
                        if(cmd==='quit')return {ok:false};
                        stopped=true; lock();
                        alert('対戦の最新の状態に戻ります。'+data.error);
                        location.reload();
                        return {ok:false};
                    }
                    accept(data);
                    return {ok:true,result:data.die};
                }catch(error){
                    offline();
                    if(cmd==='config')return {ok:false};
                    await wait(1200);
                }
            }
            return {ok:false};
        };
        const done=pending.then(run).finally(()=>{--writing;schedule();});
        pending=done;
        return done;
    }
    async function pollSetup(){accept(await request({cmd:'look'}));}
    function menu(){
        badge=document.createElement('button');badge.id='roomMenu';badge.type='button';
        badge.textContent='ルーム';badge.hidden=!state.setup;badge.setAttribute('aria-label','対戦状況と一時離席');
        panel=document.createElement('dialog');panel.id='roomDialog';
        panel.innerHTML='<h2>ルーム '+code+'</h2><div id="roomSeats"></div><p>一時離席しても、同じ端末から「対戦に戻る」で復帰できます。離席中の人の手番では復帰を待ちます。</p><button id="roomContinue">対戦に戻る</button><button id="roomAway">一時離席</button><button id="roomQuit">対戦を終了</button>';
        hint=document.createElement('div');hint.id='roomScene';hint.hidden=true;
        document.body.append(badge,panel,hint);
        const update=()=>{
            const absent=state.players.filter((p,i)=>i!==state.me&&(!p.seen||now()-p.seen>16500));
            if(panel.open){
                panel.querySelector('h2').textContent='ルーム '+code+(disconnected?'　再接続中…':'');
                $('roomSeats').replaceChildren(...state.players.map((p,i)=>{
                    const row=document.createElement('div');
                    row.textContent=p.name+(i===state.me?'（あなた）':'')+'　'+(absent.includes(p)?'離席中':state.turn===i&&!state.setup?'手番':'参加中');
                    return row;
                }));
            }
        };
        setInterval(update,850);update();
        openMenu=()=>{if(!ending&&!stopped){panel.showModal();update();}};
        badge.onclick=openMenu;
        panel.addEventListener('close',()=>{if(playing)$('otherButton')?.focus({preventScroll:true});});
        $('roomContinue').onclick=()=>panel.close();
        $('roomAway').onclick=()=>away(true);
        $('roomQuit').hidden=state.me!==0;
        $('roomQuit').onclick=async()=>{
            if(!confirm('全員の対戦を終了します。終了後は復帰できません。よろしいですか？'))return;
            await send('quit');
        };
    }
    async function away(lobby=false){
        if(leaving||stopped)return;
        leaving=true;lock();
        $('roomAway').textContent='保存中…';
        const flushed=await Promise.race([pending.then(()=>true),wait(6500).then(()=>false)]);
        if(!flushed&&!confirm('まだ通信できません。最後に保存できた状態まで戻る場合があります。一時離席しますか？')){
            leaving=false;$('roomAway').textContent='一時離席';lock();schedule();return;
        }
        if(flushed)await Promise.race([request({cmd:'away'},true).catch(()=>{}),wait(1800)]);
        stopped=true;
        if(lobby)location.replace('./online/');else title();
    }
    async function connect(){
        key=localStorage.getItem('dice1-key');
        if(!key){lost('参加した端末で開いてください。');return;}
        await poll();
        while(!state&&!stopped){await wait(1000);await poll();}
        if(stopped)return;
        shownTurn=state.seq;
        menu();
        function wake(){
            clearTimeout(timer);
            if(hidden()){
                if(!stopped)request({cmd:'away'},true).catch(()=>{});
                return;
            }
            if(setup)setup.report(); else poll();
        }
        document.addEventListener('visibilitychange',wake);
        window.addEventListener('pageshow',wake);
        window.addEventListener('online',wake);
        window.addEventListener('offline',offline);
        if(state.setup)await configure();
        if(!stopped)return state;
    }
    function configure(){
        return new Promise(resolve=>{
            const host=state.me===0, me=state.players[state.me];
            let characterId=me.characterId,confirmed=me.confirmed,turns=state.maxTurns,started=false;
            const landscape=()=>window.GameOrientation.isLandscape()&&!hidden();
            const fresh=p=>p.confirmed&&p.landscape&&now()-p.seen<6500;
            const canStart=()=>host&&!started&&!disconnected&&confirmed&&landscape()&&state.players.every(fresh)
                &&turns===state.maxTurns&&Number.isInteger(turns)&&turns>=1&&turns<=300;
            const data=()=>({characterId,confirmed,landscape:landscape(),...(host&&Number.isInteger(turns)&&turns>=1&&turns<=300?{turns}:{})});
            let dirty=false,sending=false;
            async function report(){
                if(!setup||hidden()||started)return;
                dirty=true;update();
                if(sending)return;
                sending=true;
                while(dirty&&setup&&!started){dirty=false;await send('config',data());}
                sending=false;update();
            }
            function update(){
                if(!setup)return;
                if(!confirmed){
                    state.players.forEach((p,i)=>{
                        if(i===state.me)return;
                        const row=$('player-names').querySelectorAll('.player-name-input')[i];
                        if(!row)return;
                        row.querySelector('img').src=PLAYER_CONTENTS[p.characterId].icon;
                        row.querySelector('.player-name-label').textContent=p.confirmed?'決定済み':'選択中';
                    });
                    return;
                }
                const input=$('turnCountInput');
                if(!input)return;
                if(!host&&Number(input.value)!==state.maxTurns){
                    input.value=String(state.maxTurns);
                    input.dispatchEvent(new Event('input'));
                }
                const count=state.players.filter(fresh).length;
                const guide=document.querySelector('.orientation-guide__text');
                guide.textContent=(!landscape()?'スマホを横画面にしてください':count<state.players.length?'ほかの人の準備を待っています':host?'全員の準備ができました':'親が開始するまでお待ちください')+'　'+count+' / '+state.players.length;
                $('confirmTurnButton').disabled=!canStart();
                $('confirmTurnButton').hidden=!host;
            }
            function show(){
                if(!confirmed){
                    renderRoomPlayers(state,characterId,id=>{characterId=id;report();},()=>{
                        confirmed=true;show();report();
                    });
                    return;
                }
                titleSetupDraft.turns=host?turns:state.maxTurns;
                showTurnSelectScreen(state.players);
                const input=$('turnCountInput');
                input.disabled=!host;
                document.querySelectorAll('[data-turn-step]').forEach(b=>b.disabled=!host);
                if(!host){
                    document.querySelector('.turn-select-scroll > p').textContent='親がターン数を選びます。';
                    document.querySelector('.title-screen__setup-card h2').textContent='プレイ時間の確認';
                }else input.addEventListener('input',()=>{turns=Number(input.value);report();});
                $('confirmTurnButton').onclick=async()=>{
                    if(!canStart())return;
                    started=true;update();
                    await send('begin',data());
                    started=false;update();
                };
                update();
            }
            const onChange=()=>report();
            const orientation=window.screen?.orientation;
            const beat=setInterval(report,2000);
            const tick=setInterval(update,400);
            setup={report,update,back(){
                if(confirmed){confirmed=false;show();report();}
                else if(host)send('lobby');
                else openMenu();
            },finish(){
                clearInterval(beat);clearInterval(tick);
                window.removeEventListener('resize',onChange);
                window.removeEventListener('orientationchange',onChange);
                orientation?.removeEventListener?.('change',onChange);
                document.querySelector('.player-character-window')?.remove();
                setup=null;resolve();
            }};
            window.addEventListener('resize',onChange);
            window.addEventListener('orientationchange',onChange);
            orientation?.addEventListener?.('change',onChange);
            show();report();
        });
    }
    function checkpoint(phase,details={}){
        if(!view||!playing||!mine()||ending||!state.ready)return;
        const save=view.capture(phase,details);
        if(!save||save.state.currentPlayer!==state.me)return;
        if(phase==='ending'){
            ending=true;panel.close();hint.hidden=true;
            return send('result',{save}).then(()=>{clearRoom();history.replaceState(null,'','./');});
        }
        if(phase==='movement'&&save.state.remainingSteps<=0)return;
        lastSave=save;
        return send('save',{save});
    }
    function pass(){
        if(!mine()||ending)return;
        const save=view.capture('turn-start',{});
        handing=true;lock();
        return send('pass',{save});
    }
    function watchIntro(apply){
        const id=setInterval(()=>{if(!document.hidden)apply(state.intro);},75);
        return ()=>clearInterval(id);
    }
    const sync={
        requestDice:()=>send('roll',{six:view.six()}),
        revealDice:()=>send('reveal')
    };
    function presentScene(){
        if(!playing||ending||!mine()||!state.ready||leaving||hidden()||writing>1)return;
        const text=view.scene();
        if(text===lastScene)return;
        lastScene=text;
        send('scene',{text});
    }
    async function follow(frame){
        if(frame.die){
            if(!dieView)dieView={...view.remoteDice(),roll:frame.die};
            if(!frame.revealed)return;
            dieView.stop(frame.die);
            await dieView.done;
            await view.follow(frame.travel||frame.trail,!!frame.travel,!!frame.travel);
        }else{
            if(dieView){
                if(frame.land){
                    dieView.stop(dieView.roll);
                    await dieView.done;
                    await view.follow(frame.land,true,true);
                }else dieView.stop.cancel();
                dieView=null;
                view.clear();
            }
            if(frame.save&&frame.serial!==lastMotion){
                lastMotion=frame.serial;
                if(frame.save.step.phase==='movement'&&frame.save.state.movement.isItemMovement){
                    const move=frame.save.state.movement;
                    view.itemMotion(move);
                    await view.follow(frame.travel||move.history,!!frame.travel,!!frame.travel);
                }else view.observe(frame.save);
            }
        }
        if(frame.seq!==state.seq)return;
        hint.hidden=!frame.scene;
        hint.textContent=frame.scene||'';
    }
    async function refresh(){
        if(!view||!playing||stopped||showing||ending||hidden()||presented===state.rev)return;
        showing=true;
        try{
            const frame=state;
            presented=frame.rev;
            if(frame.finished){
                ending=true;panel.close();hint.hidden=true;
                clearRoom();history.replaceState(null,'','./');
                dieView?.stop.cancel();view.clear();
                view.end(frame.save);
                return;
            }
            if(frame.seq!==shownTurn){
                hint.hidden=true;
                dieView?.stop.cancel();dieView=null;lastScene='';
                await view.handoff(frame,handing);
                shownTurn=frame.seq;
                handing=false;
                lock();
                if(mine())view.start();
            }
            if(!mine()&&!handing)await follow(frame);
        }catch(error){
            console.error('[対戦] 同期を再試行します',error);
            presented=-1;
            await wait(900);
        }finally{
            showing=false;lock();
            if(state.rev!==presented&&!stopped&&!ending&&!hidden())queueMicrotask(refresh);
        }
    }
    function begin(){
        playing=true;
        lock();
        if(mine()&&!state.finished){
            if(state.die)view.resume(state,sync);
            else if(state.save)view.resumeStep(state.save);
            else checkpoint('ready');
        }
        refresh();
        setInterval(presentScene,380);
    }
    return {
        connect,mine,pass,begin,watchIntro,sync,away,
        get state(){return state;},
        back:()=>setup?.back(),
        availability:()=>setup?.update(),
        advance:(step,final)=>send('advance',{step,final}),
        travel:path=>{if(mine())send('travel',{path:path.slice()});},
        session:{checkpoint,pending(){},cameraChanged(){},snapshot:()=>lastSave,flush:()=>pending,finish:()=>pending},
        openMenu:()=>openMenu(),
        attach(table){badge.remove();view=table;shownTurn=state.seq;lock();}
    };
})();
