/* Fixed movement display. Game rules and online authority remain in game.js. */
(function(){
 'use strict';
 function ensure(){
  let panel=document.getElementById('diceMovementPanel');
  if(!panel){
   panel=document.createElement('div');panel.id='diceMovementPanel';panel.className='dice-movement-panel';panel.hidden=true;
   panel.setAttribute('role','status');panel.setAttribute('aria-live','polite');
   const value=document.createElement('span');value.className='dice-movement-remaining';panel.append(value);document.body.append(panel);
  }
  return panel;
 }
 function layout(panel){
  const hud=document.querySelector('.game-hud'),screen=document.querySelector('.game-screen');
  const action=document.getElementById('rouletteButton')||document.querySelector('.action-menu-button'),name=document.querySelector('.game-hud .hud-player-name');
  const hudBox=hud?.getBoundingClientRect(),screenBox=screen?.getBoundingClientRect(),actionBox=action?.getBoundingClientRect();
  const missionLayout=window.Missions?.movementCounterLayout?.();
  const width=missionLayout?.width||(actionBox?.width||190),height=missionLayout?.height||(actionBox?.height||92);
  panel.style.width=`${width}px`;panel.style.height=`${height}px`;
  panel.style.left=`${missionLayout?.left??((screenBox?.left||0)+((screenBox?.width||innerWidth)-width)/2)}px`;
  panel.style.right='auto';
  panel.style.top=`${missionLayout?.top??(actionBox?.height?actionBox.top:hudBox?.height?hudBox.bottom+16:100)}px`;
  if(hud){const style=getComputedStyle(hud);for(const property of ['backgroundImage','backgroundColor','border','borderRadius','boxShadow','color'])panel.style[property]=style[property];}
  if(action)panel.style.borderRadius=getComputedStyle(action).borderRadius;
  const text=getComputedStyle(name||document.body);
  panel.style.fontFamily=text.fontFamily;panel.style.fontWeight=name?text.fontWeight:'900';panel.style.fontSize=missionLayout?.fontSize||(name?text.fontSize:'30px');
 }
 function show(steps,observer=false){
  if(!Number.isInteger(Number(steps))||Number(steps)<=0){hide(observer);return;}
  const panel=ensure();panel.classList.toggle('observer-dice-movement-counter',observer);
  panel.querySelector('.dice-movement-remaining').textContent=`あと${Number(steps)}マス`;
  panel.hidden=false;layout(panel);
 }
 function hide(observerOnly=false){const panel=document.getElementById('diceMovementPanel');if(panel&&(!observerOnly||panel.classList.contains('observer-dice-movement-counter')))panel.remove();}
 function relayout(){const panel=document.getElementById('diceMovementPanel');if(panel&&!panel.hidden)layout(panel);}
 addEventListener('resize',relayout);
 window.DiceMovementCounter={ensure,show,hide,relayout};
})();
