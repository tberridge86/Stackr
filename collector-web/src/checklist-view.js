/** View goals are derived from catalogue variants, never provider prices or copy counts. */
export function versionProgress(card, holdings) {
  const ownedIds=new Set(holdings.filter(h=>h.cardId===card.cardId&&h.quantity>0&&h.variantId).map(h=>h.variantId));
  return {owned:card.variants.filter(v=>ownedIds.has(v.variantId)).length,total:card.variants.length};
}
export function isMissing(card,holdings,master){
  if(!master)return !holdings.some(h=>h.cardId===card.cardId&&h.quantity>0);
  const progress=versionProgress(card,holdings);
  return progress.total===0||progress.owned<progress.total;
}
export function terminalPage(response){
  const pagination=response.meta?.pagination;
  return Boolean(pagination&&Object.hasOwn(pagination,'nextCursor')&&pagination.nextCursor===null);
}
export function completeSetChecklist(data){
  const expected=data.set?.total??data.set?.printedTotal;
  return data.finished===true&&data.cards.length>0&&Number.isInteger(expected)&&expected>0&&data.cards.length>=expected;
}
