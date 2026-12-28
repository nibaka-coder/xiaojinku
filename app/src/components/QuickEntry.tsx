import { useLayoutEffect, useRef, useState } from 'react'
import AddTransaction from '@/pages/AddTransaction'
import { Icon } from './Icon'

export default function QuickEntry({onClose}:{onClose:()=>void}) {
  const panel=useRef<HTMLDivElement>(null)
  const dirty=useRef(false)
  const [confirm,setConfirm]=useState(false)
  const requestClose=()=>dirty.current?setConfirm(true):onClose()
  useLayoutEffect(()=>{
    const el=panel.current!
    const previous=document.activeElement
    const background=document.querySelectorAll<HTMLElement>('.vault-bar,main.vault-width')
    background.forEach(node=>{node.inert=true})
    const overflow=document.body.style.overflow
    document.body.style.overflow='hidden'
    const viewport=window.visualViewport
    const resize=()=>{
      el.style.height=(viewport?.height??window.innerHeight)+'px'
      el.style.top=(viewport?.offsetTop??0)+'px'
      if(el.contains(document.activeElement))document.activeElement?.scrollIntoView({block:'nearest'})
    }
    viewport?.addEventListener('resize',resize)
    viewport?.addEventListener('scroll',resize)
    resize()
    el.querySelector<HTMLInputElement>('[inputmode=decimal]')?.focus({preventScroll:true})
    return ()=>{
      viewport?.removeEventListener('resize',resize)
      viewport?.removeEventListener('scroll',resize)
      document.body.style.overflow=overflow
      background.forEach(node=>{node.inert=false})
      if(previous instanceof HTMLElement)previous.focus({preventScroll:true})
    }
  },[])
  return <div className="entry-shade" ref={panel}
    onClick={e=>{if(e.target===e.currentTarget&&!confirm)requestClose()}}
    onKeyDown={e=>{
      if(e.key==='Escape'){e.preventDefault();confirm?setConfirm(false):requestClose()}
      if(e.key==='Tab'){
        const controls=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:enabled,input:enabled,summary'))
          .filter(node=>node.getClientRects().length)
        const first=controls[0],last=controls[controls.length-1]
        if(e.shiftKey&&e.target===first){e.preventDefault();last.focus()}
        if(!e.shiftKey&&e.target===last){e.preventDefault();first.focus()}
      }
    }}>
    <div role="dialog" aria-modal="true" aria-label="快速记账" className="entry-sheet">
      {confirm&&<div className="p-5 space-y-4">
        <h2 className="font-semibold">放弃这笔未保存的记录？</h2>
        <div className="flex gap-3 justify-end">
          <button autoFocus className="btn-primary" onClick={()=>setConfirm(false)}>继续填写</button>
          <button className="btn-ghost" onClick={onClose}>放弃记录</button>
        </div>
      </div>}
      <div hidden={confirm} onChange={()=>{dirty.current=true}}>
        <button className="entry-close" aria-label="关闭记账" onClick={requestClose}><Icon name="close" size={19}/></button>
        <AddTransaction onSaved={onClose} markDirty={()=>{dirty.current=true}}/>
      </div>
    </div>
  </div>
}
