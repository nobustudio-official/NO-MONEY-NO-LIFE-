/* Kept separate so removing this module restores the original human-only setup. */
(function(){
 'use strict';
 const fields=new Map();
 const observer=new ResizeObserver(entries=>{
  for(const {target} of entries){
   const button=fields.get(target);
   if(!target.isConnected||!button?.isConnected){observer.unobserve(target);fields.delete(target);continue;}
   const bounds=target.getBoundingClientRect();
   if(!bounds.width||!bounds.height)continue;
   button.style.width=bounds.width+'px';button.style.height=bounds.height+'px';
   button.style.fontSize=getComputedStyle(target).fontSize;
  }
 });
 function mount(row,type,onChange){
  for(const [field,control]of fields)if(!field.isConnected||!control.isConnected){observer.unobserve(field);fields.delete(field);}
  const button=document.createElement('button');button.type='button';button.className='cpu-control-toggle';
  button.value=type==='cpu'?'cpu':'human';
  button.setAttribute('aria-label',(row.querySelector('.player-name')?.getAttribute('aria-label')||'プレイヤー').replace('の名前','の操作'));
  const paint=()=>{button.textContent=button.value==='cpu'?'CPU':'プレイヤー';button.setAttribute('aria-pressed',String(button.value==='cpu'));};
  button.addEventListener('click',()=>{button.value=button.value==='cpu'?'human':'cpu';paint();onChange?.();});
  paint();row.append(button);
  const field=row.querySelector('.player-name');
  if(field){fields.set(field,button);observer.observe(field);}
 }
 window.CpuSetup=Object.freeze({mount});
})();
