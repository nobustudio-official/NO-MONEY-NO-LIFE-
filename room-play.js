// Translate a turn owner's gestures to game controls, never to executable
// markup or selectors. Both devices use the normal game listeners and audio.
window.RoomPlay = (() => {
    'use strict';
    if(!/^\d{6}$/.test(new URLSearchParams(location.search).get('match')||''))return null;
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const personal='#roomDialog,#roomMenu,#otherSoundButton,#otherTitleButton,#soundSettingsPopup,#otherTitleConfirm';
    const excluded=personal+',a,form,[contenteditable],input[type=file],input[type=password],#titleScreen,script,iframe';
    const gestures={pointerdown:'down',pointerup:'up',pointercancel:'cancel',pointermove:'drag'};
    const events={down:'pointerdown',up:'pointerup',cancel:'pointercancel',drag:'pointermove'};
    const gameSelector='.game-screen,.game-container,.battle-new-popup,.bf-ending-sequence,.casino-presentation';
    let hooks,locked=true,enabled=false,start=0,down,lastDrag=0,lastScroll=0,lastLocalGesture=0;
    let previousTime=0,playedAt=0;
    function allowed(el){
        if(!(el instanceof HTMLElement || el instanceof SVGElement)||el.closest(excluded))return false;
        if(el===document.body||el===document.documentElement)return false;
        if(el.closest(gameSelector))return true;
        // Full-screen presentations (casino, dividends, ceremonies, etc.) are
        // mounted next to the board by the local game.
        return !!el.closest('body > div,body > section,body > aside,body > dialog,body > main');
    }
    function identify(node){
        const item=node.closest('.battle-new-magic-item');
        if(item)return {id:'@magic',path:[Number(item.dataset.magicId)]};
        const arrow=node.closest('.dice-movement-arrow');
        if(arrow)return {id:'@arrow',path:[Number(arrow.dataset.roomSquare)]};
        const cell=node.closest('.map-node[data-square-id]');
        if(cell)return {id:'@cell',path:[Number(cell.dataset.squareId)],stop:cell.classList.contains('reachable-stop-highlight')};
        const path=[];
        for(let el=node;el&&el!==document.body;el=el.parentElement){
            if(el.id&&document.getElementById(el.id)===el)return {id:el.id,path};
            if(el.parentElement===document.body){
                const cls=el.classList[0];
                if(!cls)return null;
                return {id:'@root:'+cls,path};
            }
            if(!el.parentElement||path.length>32)return null;
            path.unshift(Array.prototype.indexOf.call(el.parentElement.children,el));
        }
        return null;
    }
    function locate(a){
        const special={'@cell':['.map-node','squareId'],'@arrow':['.dice-movement-arrow','roomSquare'],'@magic':['.battle-new-magic-item','magicId']};
        let el;
        if(Object.hasOwn(special,a.id)){
            const [selector,key]=special[a.id];
            el=[...document.querySelectorAll(selector)].find(n=>Number(n.dataset[key])===a.path[0]);
            if(a.stop&&!el?.classList.contains('reachable-stop-highlight'))return null;
            // A destination can be outside a narrower phone's culled viewport.
            if(a.id==='@cell'||a.id==='@arrow')return allowed(el)?el:null;
        }else{
            el=a.id.startsWith('@root:')?[...document.body.children].find(n=>n.classList[0]===a.id.slice(6)):document.getElementById(a.id);
            for(const index of a.path)el=el?.children?.[index];
        }
        if(a.id==='otherAssetButton'&&el&&allowed(el))return el;
        if(!allowed(el)||el.tagName!==a.tag||el.closest('[hidden],button:disabled')||!el.getClientRects().length||
            getComputedStyle(el).visibility==='hidden')return null;
        return el;
    }
    function control(el){
        return el.closest('button, [role=button], .dice-movement-arrow, #goldRoulette, #itemRoulette, .map-node, .battle-field, .battle-context')||el;
    }
    function position(e,el){
        const r=el.getBoundingClientRect();
        return {x:+((e.clientX-r.left)/(r.width||1)).toFixed(3),y:+((e.clientY-r.top)/(r.height||1)).toFixed(3)};
    }
    function record(k,node,extra={}){
        if(!allowed(node))return;
        const key=identify(node);
        if(!key||!key.id||key.id.length>150)return;
        hooks.write({...key,k,tag:node.tagName,t:Math.max(0,Math.round(performance.now()-start)),...extra});
    }
    function capture(e){
        if(!enabled||!e.isTrusted||!e.target?.closest)return;
        const raw=e.target;
        if(raw.closest(personal)){
            if(e.type==='click'&&!locked&&hooks.owns()&&raw.closest('#otherTitleButton,#otherSoundButton'))
                record('click',document.getElementById('otherMenuCloseButton'));
            return;
        }
        if(raw.closest('#otherButton,#otherMenuCloseButton')&&(locked||!hooks.owns()))return;
        if(locked||!hooks.owns()){
            if(e.cancelable)e.preventDefault();
            e.stopImmediatePropagation();
            return;
        }
        if(!allowed(raw))return;
        const node=control(raw);
        if(e.type==='click'&&node.matches('.map-node')&&node.classList.contains('reachable-stop-highlight')){
            const area=node.closest('.map-area');
            if(area)record('scroll',area,{x:(area.scrollLeft+area.clientWidth/2)/area.scrollWidth,
                y:(area.scrollTop+area.clientHeight/2)/area.scrollHeight,zoom:window.getMapZoomUI?.()});
        }
        if(e.type==='click'){
            // A slot ignores further taps during its automatic deceleration.
            if(node.matches('#goldRoulette,#itemRoulette')&&!node.onclick)return;
            record('click',node,position(e,node));
        }else if(e.type==='input'||e.type==='change'){
            if(raw.matches('input,select,textarea'))record(e.type,raw,{v:raw.value.slice(0,80),checked:!!raw.checked});
        }else if(e.type==='contextmenu'&&node.matches('.map-node')){
            record('hold',node,position(e,node));
        }else if(gestures[e.type]){
            const now=performance.now();
            if(e.type==='pointerdown'){
                lastLocalGesture=now;
                if(!node.closest('.map-node,#battleNewMagicList,[data-scroll-direction]')&&!node.onpointerdown)return;
                down=node;
            }
            if(!down)return;
            if(e.type==='pointermove'&&now-lastDrag<80)return;
            if(e.type==='pointermove')lastDrag=now;
            const target=down.isConnected?down:raw;
            record(gestures[e.type],target,position(e,target));
            if(e.type==='pointerup'||e.type==='pointercancel')down=null;
        }else if(e.type==='wheel'||e.type==='touchmove')lastLocalGesture=performance.now();
    }
    for(const type of ['pointerdown','pointermove','pointerup','pointercancel','mousedown','mouseup','touchstart','touchmove','touchend','click','dblclick','contextmenu','keydown','keyup','input','change','wheel']){
        window.addEventListener(type,capture,{capture:true,passive:false});
    }
    function scroll(e){
        const node=e.target;
        if(!enabled||locked||!hooks.owns()||!node?.matches?.('.map-area,.gp-scroll,#battleNewMagicList,.inventory-list,.magic-list,[data-room-scroll]'))return;
        const map=node.matches('.map-area'),now=performance.now();
        if(now-lastScroll<110&&e.type!=='scrollend'||map&&(now-lastLocalGesture>1200||window.isSquareMovementInProgress))return;
        lastScroll=now;
        const w=node.scrollWidth,h=node.scrollHeight;
        if(!w||!h)return;
        record('scroll',node,{x:(node.scrollLeft+node.clientWidth/2)/w,y:(node.scrollTop+node.clientHeight/2)/h,
            zoom:map?window.getMapZoomUI?.():undefined});
    }
    window.addEventListener('scroll',scroll,true);
    window.addEventListener('scrollend',scroll,true);
    const fraction=v=>Number.isFinite(v)?Math.max(-5,Math.min(5,v)):0.5;
    async function play(a,fast=false){
        const gap=playedAt?Math.min(fast?90:2400,Math.max(0,a.t-previousTime)):0;
        const delay=gap-(performance.now()-playedAt);
        if(delay>0)await wait(delay);
        if(a.id==='@confirm'&&a.k==='click'){
            previousTime=a.t;playedAt=performance.now();
            window.GameSE?.playRoomConfirm(a.path[0]===1).catch(()=>{});
            return true;
        }
        const until=performance.now()+(a.k==='scroll'||a.k==='drag'?90:4800);
        let el;
        while(!(el=locate(a))){
            if(performance.now()>until)return false;
            await wait(32);
        }
        const r=el.getBoundingClientRect(), opts={bubbles:true,cancelable:true,view:window,detail:1,
            clientX:r.left+fraction(a.x)*r.width,clientY:r.top+fraction(a.y)*r.height};
        playedAt=performance.now();previousTime=a.t;
        if(a.id==='otherAssetButton'&&a.k==='click'){
            hooks.assets();
        }else if(a.k==='scroll'){
            if(el.matches('.map-area')&&Number.isFinite(a.zoom)&&a.zoom>0&&a.zoom<=5&&window.getMapZoomUI?.()!==a.zoom)window.setMapZoomUI?.(a.zoom);
            el.scrollTo({left:fraction(a.x)*el.scrollWidth-el.clientWidth/2,top:fraction(a.y)*el.scrollHeight-el.clientHeight/2,behavior:'instant'});
        }else if(a.k==='input'||a.k==='change'){
            if(!el.matches('input,select,textarea')||typeof a.v!=='string')return false;
            el.value=a.v;
            if(el.type==='checkbox'||el.type==='radio')el.checked=!!a.checked;
            el.dispatchEvent(new Event(a.k,{bubbles:true}));
        }else if(a.k==='click'||a.k==='hold'){
            el.dispatchEvent(new MouseEvent(a.k==='hold'?'contextmenu':'click',opts));
        }else if(Object.hasOwn(events,a.k)){
            el.dispatchEvent(new PointerEvent(events[a.k],{...opts,pointerType:'touch',pointerId:10001,isPrimary:true,buttons:a.k==='up'?0:1}));
        }
        return true;
    }
    function reset(){start=performance.now();previousTime=playedAt=0;down=null;}
    // Carry the owner's actual decision to play a tap sound. Audio decoding
    // can otherwise change whether another effect is still playing.
    function confirm(advance){
        if(!enabled)return true;
        if(!hooks.owns()||locked)return false;
        hooks.write({k:'click',id:'@confirm',path:[advance?1:0],t:Math.max(0,Math.round(performance.now()-start))});
        return true;
    }
    return {play,reset,confirm,enable(api){hooks=api;enabled=true;reset();},lock(value){locked=value;}};
})();
