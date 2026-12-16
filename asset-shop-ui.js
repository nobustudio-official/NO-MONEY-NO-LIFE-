/* Asset purchase view delegates to the shared approved shop panels. */
(function(){
 'use strict';
 function render({player,playerIndex,assets,title,titleParts,canPurchase,ownerIcon,onBuy,onClose,headerAction,suppressGreeting=false,preserveOpenState=false}){
  GamePanels.show({id:'assetPurchasePopup',listId:'assetPurchaseList',closeId:'assetPurchaseCloseButton',kind:'asset-shop',
   player,playerIndex,screenType:'asset-purchase',title,titleParts,scene:ASSET_SCENE_CONTENTS,voice:suppressGreeting?false:ASSET_SCENE_CONTENTS.voice,
   greeting:'本日はどの子をご指名ですか？',purchaseThanks:'ご指名ありがとうございます。',feedback:false,onClose,headerAction,widths:['38%','23%','13%','14%','12%'],canAct:()=>canPurchase,
   resetOnOpen:!preserveOpenState,
   onView:panel=>window.syncOnlineScreenView?.('asset-purchase',player,'open',{panel,suppressGreeting}),
   rows:()=>assets.filter(Boolean).sort(compareAssetPurchaseOrder)
    .map(asset=>({key:'asset:'+asset.id,name:asset.name,cpu:{price:Number(asset.price),purchase:true,category:'asset',yield:Number(asset.yield),priority:50},values:[Number(asset.price).toLocaleString('ja-JP')+'G',asset.yield+'％'],classes:['gp-price','gp-yield'],
     owner:asset.owner==null?null:ownerIcon(asset.owner),disabled:asset.owner!=null||player.money<asset.price,
     label:asset.owner!=null?(Number(asset.owner)===playerIndex?'所有済み':'売却済み'):player.money<asset.price?'資金不足':'購入',
     action:button=>onBuy(asset.id,button)}))});
 }
 window.AssetShopUI=Object.freeze({render,close:()=>GamePanels.get('assetPurchasePopup')?.presentation?.close()});
})();
