import {create} from 'zustand'
import {useStore} from './useStore'
import {digest,pull,push,type RemoteState,type Head} from '@/lib/syncService'
import {canSync} from '@/sessionGate'
import type {SyncConfig} from '@/types'

type Conflict={state:RemoteState;local:string;config:SyncConfig}
type Mode='auto'|'review'|'local'|'remote'|'restore'
interface SyncState {
  status:'idle'|'syncing'
  lastError:string
  conflict:Conflict|null
  syncNow:()=>Promise<void>
  review:()=>Promise<void>
  restore:(revision:string)=>Promise<void>
  resolveWithLocal:()=>Promise<void>
  resolveWithRemote:()=>Promise<void>
  dismissConflict:()=>void
}
const cfg=()=>useStore.getState().settings.sync
let deferred=false
let started=false
let epoch=0
let timer:number
let applying=false
let queued=false
const baseline=(head:Head,local:string)=>({ledgerId:head.ledgerId,revision:head.revision,digest:local})

export const useSyncStore=create<SyncState>((set,get)=>{
  async function run(mode:Mode,revision?:string){
    const config=cfg()
    const decision=get().conflict
    const generation=epoch
    if(!started||!config.enabled||!config.url||!canSync()||get().status==='syncing')return
    if(mode==='auto'&&(deferred||decision))return
    if(mode==='restore'&&decision)return
    const current=()=>epoch===generation&&cfg()===config&&canSync()
    const snapshot=useStore.getState()
    const data=snapshot.exportData()
    const unchanged=()=>current()&&snapshot===useStore.getState()
    set({status:'syncing',lastError:''})
    try{
      const local=await digest(data)
      if(!current())return
      const remote=await pull(config)
      if(!unchanged())throw Error('本机记录已变化，请重新核对')
      const base=config.baseline
      const same=base&&base.revision===remote.revision&&config.version===remote.version
      if(base&&(base.ledgerId!==remote.ledgerId||remote.version<config.version||
        (remote.version===config.version&&!same)))throw Error('账本标识或版本异常，已暂停同步，请先备份并核对')
      const review=()=>{
        deferred=false
        set({conflict:{state:remote,local,config}})
      }
      if(mode==='review')return review()
      if(mode==='local'||mode==='remote'){
        if(!decision||decision.config!==config||decision.local!==local||
          decision.state.revision!==remote.revision||decision.state.version!==remote.version)return review()
      }
      if(mode==='auto'&&(!base||(!same&&base.digest!==local)))return review()
      if(mode==='auto'&&same&&base?.digest===local)return
      if(mode==='remote'||(mode==='auto'&&!same)){
        if(!remote.data)throw Error('云端暂无账本')
        const hash=await digest(remote.data)
        if(!unchanged())throw Error('本机记录已变化，未下载')
        applying=true
        snapshot.applyRemote(remote.data,remote.version,baseline(remote,hash))
      }else{
        let payload=data,hash=local
        if(mode==='restore'){
          if(!same||base?.digest!==local||!revision)throw Error('请先完成同步，再恢复历史版本')
          const old=await pull(config,revision)
          if(!old.data||old.ledgerId!==remote.ledgerId||old.version>=remote.version)throw Error('历史版本不匹配')
          payload=old.data
          hash=await digest(payload)
        }
        if(remote.data&&payload.settings.isSeed&&mode!=='restore')throw Error('示例账本不能覆盖已有云端账本')
        if(!unchanged())throw Error('本机记录已变化，未上传')
        const next=await push(config,remote,payload)
        if(!current())return
        if(mode==='restore'&&!unchanged())throw Error('云端已恢复，本机有新修改，请核对冲突')
        applying=true
        if(mode==='restore')snapshot.applyRemote(payload,next.version,baseline(next,hash))
        else snapshot.markSynced(next.version,baseline(next,hash))
      }
      deferred=false
      set({conflict:null})
    }catch(e){
      if(current())set({lastError:e instanceof Error?e.message:'同步失败',conflict:null})
    }finally{
      applying=false
      if(epoch===generation){
        set({status:'idle'})
        if(queued){queued=false;schedule()}
      }
    }
  }
  return {
    status:'idle',lastError:'',conflict:null,
    syncNow:()=>run('auto'),review:()=>run('review'),restore:r=>run('restore',r),
    resolveWithLocal:()=>run('local'),resolveWithRemote:()=>run('remote'),
    dismissConflict:()=>{
      if(get().status==='syncing')return
      deferred=true
      set({conflict:null,lastError:'已暂停，请在云同步中核对版本'})
    },
  }
})

function sync(){void useSyncStore.getState().syncNow()}
function schedule(){
  clearTimeout(timer)
  if(useSyncStore.getState().status==='syncing'){queued=true;return}
  timer=window.setTimeout(sync,2000)
}
function cancel(){
  epoch++
  queued=false
  clearTimeout(timer)
  useSyncStore.setState({status:'idle',conflict:null})
}
export function startSyncWatcher(){
  if(started)return
  started=true
  window.addEventListener('xjk:locked',cancel)
  window.addEventListener('xjk:verified',sync)
  const poll=window.setInterval(sync,30000)
  const unsubscribe=useStore.subscribe((state,prev)=>{
    if(applying)return
    if(state.settings.sync!==prev.settings.sync){
      cancel()
      deferred=false
      useSyncStore.setState({lastError:''})
      if(cfg().enabled)sync()
    }else if(cfg().enabled)schedule()
  })
  return ()=>{
    started=false
    unsubscribe()
    clearInterval(poll)
    window.removeEventListener('xjk:locked',cancel)
    window.removeEventListener('xjk:verified',sync)
    cancel()
  }
}
