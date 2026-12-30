// Optional ordered data channels for devices that can reach each other.
// No media, third-party signalling or relay service. The room remains the
// authority for the turn, dice and recovery; journal indices suppress echoes.
window.RoomLink = function({me,signal,onData}){
    const peers=new Map();
    const session=crypto.randomUUID();
    let closed=false;
    function close(peer){
        if(!peer)return;
        peers.delete(peer.id);
        peer.pc?.close();
    }
    function bind(peer,channel){
        if(channel.label!=='board'||peer.channel){channel.close();return;}
        peer.channel=channel;
        channel.onmessage=e=>{
            if(closed||peers.get(peer.id)!==peer||typeof e.data!=='string'||e.data.length>28000)return;
            try{onData(peer.id,JSON.parse(e.data));}catch{}
        };
    }
    async function describe(peer,offer){
        const pc=peer.pc;
        await pc.setLocalDescription(offer?await pc.createOffer():await pc.createAnswer());
        if(pc.iceGatheringState!=='complete')await new Promise(resolve=>{
            const timer=setTimeout(resolve,1700);
            pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(timer);resolve();}};
        });
        if(closed||peers.get(peer.id)!==peer||!pc.localDescription)return;
        await signal({session,to:peer.id,dest:peer.session,sdp:pc.localDescription.sdp});
    }
    function update(state){
        if(closed||state.players[me]?.session!==session)return;
        state.players.forEach((p,i)=>{
            if(i===me||!p.session)return;
            let peer=peers.get(i);
            if(peer?.session!==p.session){
                close(peer);
                peer={id:i,session:p.session};
                peers.set(i,peer);
                try{
                    peer.pc=new RTCPeerConnection({iceServers:[]});
                    if(me<i){
                        bind(peer,peer.pc.createDataChannel('board',{ordered:true}));
                        describe(peer,true).catch(()=>{});
                    }else peer.pc.ondatachannel=e=>bind(peer,e.channel);
                }catch{return;}
            }
            const s=state.links?.[i];
            if(!peer.pc||!s||s.from!==peer.session||s.dest!==session||peer.received)return;
            peer.received=true;
            peer.pc.setRemoteDescription({type:me<i?'answer':'offer',sdp:s.sdp})
                .then(()=>{if(me>i)return describe(peer,false);}).catch(()=>{});
        });
    }
    function send(data){
        if(closed)return;
        const payload=JSON.stringify(data);
        for(const {channel:c} of peers.values()){
            if(c?.readyState==='open'&&c.bufferedAmount<64000){
                try{c.send(payload);}catch{}
            }
        }
    }
    const ready=id=>peers.get(id)?.channel?.readyState==='open';
    signal({session}).catch(()=>{});
    return {update,send,ready,close(){closed=true;for(const p of peers.values())close(p);}};
};
