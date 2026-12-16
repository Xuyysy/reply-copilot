// Optional direct-parent context. Invalid or missing evidence never blocks the
// selected reply. Keep the old input shape exactly when no parent is available.
export function normalizeParentPost(value, sourceUrl) {
  if(!value||typeof value!=="object"||Array.isArray(value))return undefined;
  const child=typeof sourceUrl==="string"&&sourceUrl.match(/^https:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/[A-Za-z0-9_]{1,15}\/status\/(\d{1,25})$/)?.[1];
  if(!child||typeof value.statusId!=="string"||!/^\d{1,25}$/.test(value.statusId)||child===value.statusId||
     typeof value.text!=="string"||!value.text.trim()||value.text.length>1200)return undefined;
  return {statusId:value.statusId,text:value.text.trim()};
}
