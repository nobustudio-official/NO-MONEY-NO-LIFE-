/* Viewport-sized sea surface, with a bounded overlap underneath coastal terrain. */
(function () {
    'use strict';
    const urls = ['images/map/backgrounds/world/ocean/base-repeat.svg','images/map/backgrounds/world/ocean/ripples-repeat.svg'];
    const maxPixels = 1920 * 1080, maxSide = 2048, channelWidth = 36;
    const landOverlapPixels = 96; // CSS pixels, independent of map zoom.
    let current = null, geometry = null;
    const disabled = new WeakSet();
    function shapes() {
        if (geometry) return geometry;
        const coast = window.MapContinentData.coast;
        const coastPath = new Path2D(coast.map((p,i)=>(i?'L':'M')+p.x+','+p.y).join(' ')+' Z');
        const outside = new Path2D();outside.rect(-100000,-100000,200000,200000);outside.addPath(coastPath);
        const withoutLake = new Path2D();withoutLake.rect(-100000,-100000,200000,200000);
        const lake=window.MapRegionData.lake;
        withoutLake.ellipse(lake.x,lake.y,lake.radiusX,lake.radiusY,lake.rotation*Math.PI/180,0,Math.PI*2);
        const channels=window.MapRegionData.boundaryLinks.map(row=>{
            const values=row.path.match(/-?\d+(?:\.\d+)?/g).map(Number),xs=[],ys=[];
            for(let i=0;i<values.length;i+=2){xs.push(values[i]);ys.push(values[i+1]);}
            const points=[{x:values[0],y:values[1]}];
            for(let i=2;i+5<values.length;i+=6){
                const start=points[points.length-1];
                for(let step=1;step<=64;step++){
                    const t=step/64,u=1-t;
                    points.push({x:u*u*u*start.x+3*u*u*t*values[i]+3*u*t*t*values[i+2]+t*t*t*values[i+4],
                        y:u*u*u*start.y+3*u*u*t*values[i+1]+3*u*t*t*values[i+3]+t*t*t*values[i+5]});
                }
            }
            return {path:new Path2D(row.path),points,left:Math.min(...xs)-18,right:Math.max(...xs)+18,top:Math.min(...ys)-18,bottom:Math.max(...ys)+18};
        });
        geometry={coast,coastPath,outside,withoutLake,channels};return geometry;
    }
    function insideCoast(x,y,coast) {
        let inside=false;
        for(let i=0,j=coast.length-1;i<coast.length;j=i++){
            const a=coast[i],b=coast[j];
            if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside;
        }
        return inside;
    }
    const intersects=(a,b)=>a.left<=b.right&&a.right>=b.left&&a.top<=b.bottom&&a.bottom>=b.top;
    function crosses(a,b,v){
        let low=0,high=1;const dx=b.x-a.x,dy=b.y-a.y;
        for(const [p,q]of [[-dx,a.x-v.left],[dx,v.right-a.x],[-dy,a.y-v.top],[dy,v.bottom-a.y]]){
            if(Math.abs(p)<1e-9){if(q<0)return false;continue;}
            const t=q/p;if(p<0)low=Math.max(low,t);else high=Math.min(high,t);
            if(low>high)return false;
        }
        return true;
    }
    const expand=(v,margin)=>({left:v.left-margin,right:v.right+margin,top:v.top-margin,bottom:v.bottom+margin});
    function seaVisible(view,g,overlap) {
        const v=expand(view,overlap);
        if([[v.left,v.top],[v.right,v.top],[v.left,v.bottom],[v.right,v.bottom]].some(([x,y])=>!insideCoast(x,y,g.coast)))return true;
        // Detect a concave coastline crossing the view even if all corners are land.
        for(let i=0;i<g.coast.length;i++){
            const a=g.coast[i],b=g.coast[(i+1)%g.coast.length];
            if(crosses(a,b,v))return true;
        }
        const expanded={left:v.left-18,right:v.right+18,top:v.top-18,bottom:v.bottom+18};
        return g.channels.some(channel=>intersects(v,channel)&&channel.points.some((point,i)=>i>0&&crosses(channel.points[i-1],point,expanded)));
    }
    function create(board) {
        current?.dispose();
        const area=board.closest('.map-area'),screen=board.closest('.game-screen');
        if(!area||!screen)return null;
        const canvas=document.createElement('canvas');canvas.className='map-ocean-surface';canvas.hidden=true;canvas.width=canvas.height=0;canvas.setAttribute('aria-hidden','true');
        let ctx;try{ctx=canvas.getContext('2d');}catch{}
        if(!ctx){disabled.add(board);return null;}
        screen.insertBefore(canvas,area);
        const state={board,area,screen,canvas,ctx,frame:0,disposed:false,images:null,patterns:new Map(),signature:'',revision:0};
        function schedule(){if(!state.disposed&&!state.frame)state.frame=requestAnimationFrame(()=>{state.frame=0;if(!window.MapScene.isViewportResizing()&&!board.classList.contains('map-zoom-interacting'))render(state,window.MapScene.getViewport(board));});}
        const observer=new MutationObserver(()=>{if(!board.isConnected)state.dispose();else schedule();});
        observer.observe(board,{attributes:true,attributeFilter:['style','class']});
        observer.observe(area,{attributes:true,attributeFilter:['style','class','hidden']});
        observer.observe(screen,{attributes:true,childList:true,attributeFilter:['style','class','hidden']});
        observer.observe(screen.parentElement,{childList:true,attributes:true,attributeFilter:['style','hidden']});
        document.addEventListener('visibilitychange',schedule);
        state.load=()=>{
            if(state.images)return;
            state.images=urls.map(url=>{
                const image=new Image();image.onload=()=>{if(!state.disposed){state.revision++;schedule();}};
                image.onerror=()=>{if(!state.disposed)console.warn('[map] 海画像を読み込めません:',url);};image.src=url;return image;
            });
        };
        state.dispose=()=>{
            if(state.disposed)return;state.disposed=true;observer.disconnect();document.removeEventListener('visibilitychange',schedule);
            if(state.frame)cancelAnimationFrame(state.frame);
            for(const image of state.images||[]){image.onload=image.onerror=null;image.removeAttribute('src');}
            state.patterns.clear();canvas.width=canvas.height=0;canvas.remove();area.classList.remove('map-ocean-surface-active');
            if(current===state)current=null;
        };
        current=state;return state;
    }
    function paint(state,v) {
        if(state.disposed)return;
        const {board,area,screen,canvas,ctx}=state;
        if(!board.isConnected||!screen.isConnected){state.dispose();return;}
        const player=window.players?.[window.getCurrentPlayerIndex?.()??0];
        // Preserve the original flat sea below 0.5 zoom, including detail-mode handoffs.
        const simple=v&&(v.zoom<.5||board.classList.contains('map-low-detail-active'));
        const overlap=v?landOverlapPixels/v.zoom:0;
        const show=v&&!simple&&!document.hidden&&!player?.underground&&area.getClientRects().length>0&&board.getClientRects().length>0&&seaVisible(v,shapes(),overlap);
        if(!show){
            canvas.hidden=true;if(canvas.width)canvas.width=canvas.height=0;
            state.signature='';
            if(simple){
                if(area.classList.contains('map-ocean-surface-active'))area.classList.remove('map-ocean-surface-active');
                if(!area.classList.contains('map-ocean-flat'))area.classList.add('map-ocean-flat');
            }else if(!area.classList.contains('map-ocean-surface-active'))area.classList.add('map-ocean-surface-active');
            return;
        }
        const ratio=Math.min(window.devicePixelRatio||1,1.5,maxSide/v.width,maxSide/v.height,Math.sqrt(maxPixels/(v.width*v.height)));
        const width=Math.max(1,Math.floor(v.width*ratio)),height=Math.max(1,Math.floor(v.height*ratio));
        const signature=[v.left,v.top,v.zoom,v.width,v.height,width,height,state.revision].join(':');
        if(signature===state.signature)return;
        state.signature=signature;state.load();canvas.hidden=false;
        if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
        canvas.style.left=area.offsetLeft+'px';canvas.style.top=area.offsetTop+'px';canvas.style.width=v.width+'px';canvas.style.height=v.height+'px';
        ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);
        ctx.setTransform(width/v.width*v.zoom,0,0,height/v.height*v.zoom,-v.left*width/v.width*v.zoom,-v.top*height/v.height*v.zoom);
        ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
        const g=shapes(),coverage=expand(v,overlap);
        function draw(fill){
            ctx.save();ctx.clip(g.outside,'evenodd');ctx.fillStyle=fill;ctx.fillRect(v.left,v.top,v.right-v.left,v.bottom-v.top);ctx.restore();
            ctx.save();ctx.clip(g.coastPath);ctx.clip(g.withoutLake,'evenodd');ctx.strokeStyle=fill;ctx.lineCap=ctx.lineJoin='round';
            // Terrain and sea can present on adjacent scroll frames. Cover the seam underneath land.
            ctx.lineWidth=overlap*2;ctx.stroke(g.coastPath);
            ctx.lineWidth=channelWidth+overlap*2;
            for(const channel of g.channels)if(intersects(coverage,channel))ctx.stroke(channel.path);
            ctx.restore();
        }
        draw('#178bbb');
        for(const image of state.images)if(image.complete&&image.naturalWidth){
            let pattern=state.patterns.get(image);
            if(!pattern){pattern=ctx.createPattern(image,'repeat');if(pattern)state.patterns.set(image,pattern);}
            if(pattern)draw(pattern);
        }
        canvas.dataset.imagesReady=String(state.images.every(image=>image.complete&&image.naturalWidth));
        if(!area.classList.contains('map-ocean-surface-active'))area.classList.add('map-ocean-surface-active');
    }
    function render(state,viewport){
        try{paint(state,viewport);}catch(error){
            disabled.add(state.board);state.dispose();console.warn('[map] 海画像の表示を休止します:',error);
        }
    }
    function update(board,viewport){
        if(!board||disabled.has(board))return;
        const state=current?.board===board?current:create(board);
        if(state)render(state,viewport);
    }
    window.MapOceanSurface=Object.freeze({update,dispose:()=>current?.dispose()});
})();
