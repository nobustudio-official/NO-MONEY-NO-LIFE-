/* Kept separate so removing this module restores the original human-only setup. */
(function(){
 'use strict';
 function mount(row,type,onChange){
  const select=document.createElement('select');select.className='cpu-control-select';
  for(const [value,text]of [['human','プレイヤー'],['cpu','CPU']]){const option=document.createElement('option');option.value=value;option.textContent=text;select.append(option);}
  select.value=type==='cpu'?'cpu':'human';select.setAttribute('aria-label',(row.querySelector('.player-name')?.getAttribute('aria-label')||'プレイヤー').replace('の名前','の操作'));
  select.addEventListener('change',onChange);row.append(select);
 }
 window.CpuSetup=Object.freeze({mount});
})();
