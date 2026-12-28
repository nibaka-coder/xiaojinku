// Device-only display preference. Never included in ledger exports or sync payloads.
const key='xiaojinku.hideSummary'
export function hideSummary(){
  try{return localStorage.getItem(key)==='1'}catch{return true}
}
export function setHideSummary(value:boolean){
  localStorage.setItem(key,value?'1':'0')
}
