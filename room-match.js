window.RoomMatch = (() => {
    'use strict';
    const code = new URLSearchParams(location.search).get('match');
    if (!/^\d{6}$/.test(code || '')) return null;
    const endpoint = 'https://nmnl-dice-room.nobustudio-official.chatgpt.site/room';
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const $ = id => document.getElementById(id);
    let key, state, timer, pending = Promise.resolve(), writing = 0, polling = false;
    let view, playing = false, disconnected = false, stopped = false, leaving = false;
    let showing = false, shownTurn = 0, handing = false, ending = false;
    let offset = 0, setup, lastSave, panel, badge, openMenu;
    const early=new Map();
    let link,earlyDie=0,earlyIntro=0;
    function directData(seat,msg){
        if(stopped||hidden()||!state||!msg)return;
        if(msg.notify){
            // Re-read the server for a change of controls, never trust a peer to grant a turn.
            if(msg.rev>state.rev&&!polling&&!writing)poll();
            return;
        }
        if(seat!==state.turn||state.seq!==msg.seq)return;
        if(!playing){
            if(!state.setup&&seat===0&&Number.isInteger(msg.intro)&&msg.intro===state.intro+1)
                earlyIntro=msg.intro;
            return;
        }
        if(shownTurn!==msg.seq||mine())return;
        if(Number.isInteger(msg.rolled)&&msg.rolled>0&&msg.rolled<=6)earlyDie=msg.rolled;
        if(!Array.isArray(msg.items)||!Number.isSafeInteger(msg.first)||msg.items.length>12)return;
        msg.items.forEach((a,i)=>{
            const index=msg.first+i;
            if(index<cursor||index>cursor+120||!a||typeof a.id!=='string'||a.id.length>150||
                !Number.isFinite(a.t)||!Array.isArray(a.path)||a.path.length>40||
                a.path.some(k=>!Number.isSafeInteger(k)||k<0||k>6000))return;
            if(!early.has(index))early.set(index,a);
        });
        refresh();
    }
    function startLink(){
        if(!window.RTCPeerConnection||!window.RoomLink||state.players.length<2)return;
        try{
            link=window.RoomLink({me:state.me,signal:async data=>{
                const r=await request({cmd:'link',...data});
                if(r&&!r.error)accept(r);
            },onData:directData});
        }catch{} // The ordered server log is always active.
    }
    const now = () => Date.now()+offset;
    const mine = () => state && !stopped && !handing && state.turn===state.me && shownTurn===state.seq;
    const hidden = () => document.hidden || leaving;
    function clearRoom(){
        if(localStorage.getItem('dice1-room')===code) localStorage.removeItem('dice1-room');
    }
    function title(){stopped=true;location.replace('./');}
    function lost(message){
        if(stopped)return;
        stopped=true;link?.close();clearTimeout(timer); clearRoom(); panel?.close();
        alert(message); location.replace('./online/');
    }
    function lock(){
        input.lock(!playing||!mine()||disconnected||leaving||restoring);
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
            link?.update(state);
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
        if(stopped||hidden()||writing)return;
        timer=setTimeout(poll,disconnected?850:30);
    }
    async function poll(){
        if(polling||writing||hidden()||stopped)return;
        polling=true;
        try{accept(await request({cmd:'look',rev:state?.rev,wait:!!state}));}
        catch{offline();}
        finally{polling=false;schedule();}
    }
    // A single ordered write can carry many inputs and the most recent
    // checkpoint. Never alter a request after dispatch (including retries).
    let queued=null;
    function mergeWrite(seq,cmd,extra){
        if(!queued||queued.seq!==seq||!['play','save'].includes(queued.cmd))return false;
        if(!['play','save','pass','result','roll'].includes(cmd))return false;
        if(cmd==='roll'&&queued.cmd==='save')return false;
        const items=[...(queued.extra.items||[]),...(extra.items||[])];
        if(items.length>80||JSON.stringify(items).length>40000)return false;
        if(cmd!=='play'){
            queued.cmd=cmd;
            queued.extra=extra;
        }
        if(items.length)queued.extra.items=items;
        return true;
    }
    async function transmit(body){
        if(body.cmd!=='roll'&&body.cmd!=='pass')return request(body);
        // If a committed write loses its reply, a read can recover the same
        // outcome. Never issue a second draw or infer a die locally.
        let alarm;
        try{
            const probe=new Promise(resolve=>{
                alarm=setTimeout(async()=>{
                    try{
                        if(stopped)return;
                        const data=await request({cmd:'look'});
                        if(data?.lastOp===body.opId||(body.cmd==='pass'&&data?.seq>body.seq))resolve(data);
                    }catch{}
                },650);
            });
            return await Promise.race([request(body),probe]);
        }finally{clearTimeout(alarm);}
    }
    function send(cmd,extra={}){
        const seq=state.seq;
        if(mergeWrite(seq,cmd,extra))return pending;
        const entry=queued={seq,cmd,extra};
        ++writing;clearTimeout(timer);
        const run=async()=>{
            if(queued===entry)queued=null;
            const {cmd,extra}=entry,opId=crypto.randomUUID();
            if(stopped||state.seq!==seq&&cmd!=='quit')return {ok:false};
            const body={cmd,seq,serial:state.serial,opId,...extra};
            while(!stopped){
                try{
                    const data=await transmit(body);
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
                    if(cmd==='roll')link?.send({seq,rolled:data.die});
                    if(cmd==='advance')link?.send({seq,intro:data.intro});
                    if(['pass','begin','quit','lobby'].includes(cmd))link?.send({notify:true,rev:data.rev});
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
        document.body.append(badge,panel);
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
        flush();leaving=true;lock();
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
        startLink();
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
        badge.remove();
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
    const input=window.RoomPlay;
    let cursor=0, restoring=false, batch=[], flushTimer, drawn=Object.create(null);
    // Use distinct streams for game decisions. Decorative animation randomness
    // and device frame rates cannot alter gameplay rolls.
    function random(stream){
        if(!state)return Math.random();
        let v=drawn[stream]??((Math.floor(state.seed*4294967296)^Math.imul(shownTurn+1,0x9e3779b1)^Math.imul(stream,0x85ebca6b))>>>0);
        v=drawn[stream]=(v+0x6d2b79f5)>>>0;
        v=Math.imul(v^(v>>>15),v|1);
        v^=v+Math.imul(v^(v>>>7),v|61);
        return ((v^(v>>>14))>>>0)/4294967296;
    }
    function takeInputs(){
        clearTimeout(flushTimer);
        if(!batch.length)return {};
        const items=batch.splice(0);
        link?.send({seq:shownTurn,first:cursor-items.length,items});
        return {items};
    }
    function flush(){
        if(batch.length)send('play',takeInputs());
    }
    function write(item){
        if(!mine()||restoring||leaving)return;
        const last=batch[batch.length-1];
        if(item.k==='scroll'&&last?.k==='scroll'&&last.id===item.id&&String(last.path)===String(item.path)){
            batch[batch.length-1]=item;return;
        }
        batch.push(item);cursor++;
        if(batch.length>=12)flush();
        else if(!['drag','scroll','input','down'].includes(item.k)){
            clearTimeout(flushTimer);
            flushTimer=setTimeout(flush,0);
        }else if(batch.length===1)flushTimer=setTimeout(flush,55);
    }
    function checkpoint(phase,details={}){
        if(!view||!playing||!mine()||restoring||ending||!state.ready)return;
        const save=view.capture(phase,details);
        if(!save||save.state.currentPlayer!==state.me)return;
        if(phase==='movement'&&save.state.remainingSteps<=0)return;
        // pass already stored the next player's turn-start snapshot.
        if(phase==='turn-start'&&state.base&&cursor===0&&state.save?.step?.phase==='turn-start')return;
        const inputs=takeInputs();
        save.cursor=cursor;save.drawn={...drawn};
        lastSave=save;
        if(phase==='ending'){
            ending=true;panel.close();
            return send('result',{save,...inputs}).then(clearFinished);
        }
        return send('save',{save,...inputs});
    }
    function clearFinished(){
        clearRoom();
        history.replaceState(null,'','./');
    }
    function pass(prepare){
        if(handing||ending)return;
        const owner=mine();
        const inputs=owner?takeInputs():{};
        handing=true;lock();
        if(owner){
            const save=view.capture('turn-start',{});
            if(prepare)prepare(save.state);
            save.cursor=0;save.drawn={};
            return send('pass',{save,...inputs});
        }
        refresh();
    }
    function watchIntro(apply){
        const id=setInterval(()=>{if(!document.hidden)apply(Math.max(earlyIntro,state.intro));},32);
        return ()=>clearInterval(id);
    }
    const frameForTurn=()=>state.seq===shownTurn?state:state.previous?.seq===shownTurn?state.previous:null;
    const sync={
        async requestDice(){
            const six=view.six();
            if(mine()&&!restoring)return send('roll',{six,...takeInputs()});
            const seq=shownTurn;
            while(!stopped&&seq===shownTurn&&frameForTurn()){
                const n=frameForTurn().rolled||frameForTurn().die||earlyDie;
                if(n)return {ok:true,result:n};
                await wait(16);
            }
            return {ok:false};
        }
    };
    const endOf=track=>track?track.first+track.items.length:0;
    function catchUp(){
        if(stopped)return;
        stopped=true;
        location.reload();
    }
    async function refresh(){
        if(!view||!playing||stopped||showing||hidden())return;
        showing=true;
        try{
            while(!stopped&&!hidden()){
                const frame=frameForTurn();
                if(!frame){catchUp();return;}
                if(state.finished&&!ending){ending=true;clearFinished();}
                const track=frame.track;
                if(track&&cursor<track.first){
                    if(restoring)cursor=track.first;
                    else{catchUp();return;}
                }
                if(!handing&&(cursor<endOf(track)||early.has(cursor))){
                    const action=cursor<endOf(track)?track.items[cursor-track.first]:early.get(cursor);
                    early.delete(cursor);
                    cursor++;
                    const ok=await input.play(action,restoring);
                    if(!ok&&action.k==='click')console.warn('[対戦] 操作対象を再確認',action.id);
                    continue;
                }
                if(restoring){
                    restoring=false;
                    lock();
                }
                if(state.seq===shownTurn)break;
                // The presentation can finish later on a slower device.
                // Keep its last input alive across the server turn boundary.
                if(!handing){
                    const until=performance.now()+12000;
                    while(!handing&&!stopped&&!hidden()&&performance.now()<until)await wait(50);
                    if(hidden())break;
                    if(!handing){catchUp();return;}
                }
                const next=state;
                await view.handoff(next.base||next.save);
                shownTurn=next.seq;
                cursor=0;drawn=Object.create(null);early.clear();earlyDie=0;
                handing=false;
                input.reset();lock();
                view.start();
            }
        }catch(error){
            console.error('[対戦] 本編の同期を復元します',error);
            await wait(800);
            catchUp();
        }finally{
            showing=false;lock();
        }
    }
    function begin(){
        const save=state.save;
        shownTurn=state.seq;
        cursor=save?.cursor??0;
        drawn={...save?.drawn};
        playing=true;
        restoring=cursor<endOf(state.track);
        input.enable({owns:mine,write,assets:view.assets});
        lock();
        if(state.finished){ending=true;clearFinished();}
        if(save)view.resumeStep(save);
        else if(!restoring)checkpoint('ready');
        refresh();
    }
    return {
        connect,mine,pass,begin,watchIntro,sync,away,random,
        get state(){return state;},
        connected:seat=>!!link?.ready(seat),
        back:()=>setup?.back(),
        availability:()=>setup?.update(),
        advance:(step,final)=>send('advance',{step,final}),
        session:{checkpoint,pending(){},cameraChanged(){},snapshot:()=>lastSave,flush:()=>{flush();return pending;},finish:()=>{flush();return pending;}},
        openMenu:()=>openMenu(),
        attach(table){view=table;shownTurn=state.seq;lock();}
    };
})();
