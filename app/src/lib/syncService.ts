import type { ExportData, SyncConfig } from '@/types'
import { checkBackup, toTransferPayload } from './ledger'
import { canSync } from '@/sessionGate'

export type Head={version:number;ledgerId:string;revision:string;updatedAt?:string}
export type RemoteState=Head & {data:ExportData|null}
export type HistoryRow=Pick<Head,'version'|'revision'|'updatedAt'> & {count:number}
const validId=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)

// 时间戳不是账本内容；数组顺序（含同一时刻的交易与批次）必须参与对比。
export async function digest(data:ExportData){
  const {exported_at,...content}=toTransferPayload(data)
  const json=JSON.stringify(content,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
    ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
  const bytes=new TextEncoder().encode(json)
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}

async function request(cfg:SyncConfig,history?:string,body?:unknown){
  if(!canSync())throw Error('请先完成登录验证')
  const url=new URL(cfg.url,location.href)
  if(url.protocol!=='https:'&&url.origin!==location.origin)throw Error('远程同步需要 HTTPS')
  url.searchParams.set('protocol','3')
  if(history)url.searchParams.set('history',history)
  else url.searchParams.delete('history')
  const controller=new AbortController()
  const abort=()=>controller.abort()
  const timer=setTimeout(abort,10000)
  window.addEventListener('xjk:locked',abort)
  try{
    const response=await fetch(url,{
      cache:'no-store',redirect:'error',signal:controller.signal,
      headers:{'Content-Type':'application/json','X-Sync-Token':cfg.token},
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
    })
    if(response.status===409)throw Error('云端已变化，未覆盖。请重新核对版本。')
    if(!response.ok)throw Error(`同步接口返回 ${response.status}`)
    const result=await response.json()
    if(result?.protocol!==3||result.ok!==true)throw Error('需要新版小金库同步接口')
    return result
  }catch(e){
    if(e instanceof TypeError||e instanceof SyntaxError||controller.signal.aborted)throw Error('连接中断或响应无效')
    throw e
  }finally{
    clearTimeout(timer)
    window.removeEventListener('xjk:locked',abort)
  }
}

function checkHead(s:Head){
  if(!Number.isSafeInteger(s.version)||s.version<1||!validId(s.ledgerId)||!validId(s.revision))
    throw Error('云端版本信息无效')
}
export async function pull(cfg:SyncConfig,history?:string):Promise<RemoteState>{
  const s=await request(cfg,history)
  if(!history&&s.version===0&&s.data===null&&s.revision===''&&s.ledgerId==='')return s
  checkHead(s)
  if(!checkBackup(s.data)||history&&s.revision!==history)throw Error('云端账本格式不完整，已停止同步')
  return {...s,data:toTransferPayload(s.data)}
}
export async function push(cfg:SyncConfig,base:Head,data:ExportData):Promise<Head>{
  if(!checkBackup(data))throw Error('本机账本格式不完整，已停止上传')
  const next=await request(cfg,undefined,{
    baseVersion:base.version,baseRevision:base.revision,data:toTransferPayload(data),
  })
  checkHead(next)
  if(next.version!==base.version+1||base.ledgerId&&next.ledgerId!==base.ledgerId)throw Error('云端写入结果待核对')
  return next
}
export async function listHistory(cfg:SyncConfig):Promise<HistoryRow[]>{
  const result=await request(cfg,'list')
  if(result.ledgerId!==cfg.baseline?.ledgerId||!Array.isArray(result.history)
    ||!result.history.every((h:HistoryRow)=>validId(h.revision)&&Number.isSafeInteger(h.version)&&Number.isSafeInteger(h.count)))
    throw Error('历史版本信息无效')
  return result.history
}
