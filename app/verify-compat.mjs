// Only Git source and deterministic synthetic fixtures. Never open a browser profile or a backup.
import {build} from 'esbuild'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const baseline='bc775cf353f8b80eb06b9f4334220bfaabf42903'
const source=(file,old)=>old
  ?execFileSync('git',['show',`${baseline}:app/src/lib/${file}.ts`],{encoding:'utf8'})
  :readFileSync(`src/lib/${file}.ts`,'utf8')
async function load(old){
  const bundle=await build({stdin:{contents:source('calc',old),loader:'ts'},format:'esm',bundle:true,write:false,
    plugins:[{name:'date',setup(b){
      b.onResolve({filter:/^@\/lib\/date$/},()=>({path:'date',namespace:'fixture'}))
      b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:source('date',old),loader:'ts'}))
    }}]})
  return import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
}
const [old,now]=await Promise.all([load(true),load(false)])
let count=0
const tested=new Set()
function compare(fn,...args){
  const original=structuredClone(args)
  const expected=old[fn](...original)
  const actual=now[fn](...args)
  assert.deepEqual(actual,expected,`${fn}: mismatch at case ${count+1}`)
  tested.add(fn)
  count++
}
const months=Array.from({length:36},(_,i)=>`${2024+Math.floor(i/12)}-${String(i%12+1).padStart(2,'0')}`)
const categories=[{id:'daily',name:'模拟分类',type:'expense',icon:'wallet',color:'#000',order:1}]
const loans=[{id:'credit_pool',kind:'credit',balance:0},{id:'loan',kind:'loan',balance:10200.05,created_at:'2024-02-29T12:00:00'}]
const rows=months.flatMap((m,i)=>{
  const date=`${m}-01T00:00:00`
  const end=new Date(2024,i+1,1).getTime()-1
  return [
    {type:'income',amount:3500.35},
    {amount:110.31,category_id:'daily'},
    {amount:81.26,fund_source:'credit'},
    {amount:71.15,is_repayment:true,liability_id:i%2?'credit_pool':undefined},
    ...(i>1?[{amount:320.15,is_repayment:true,liability_id:'loan'}]:[]),
    {amount:77.51,is_investment_transfer:true},
    {type:'income',amount:41.02,is_investment_transfer:true},
    {amount:100.01,amortize_months:3,amortize_start_ym:m,category_id:'daily'},
    {amount:1.01,datetime:new Date(end).toISOString(),category_id:'deleted'},
  ].map((v,j)=>({id:`t${i}-${j}`,datetime:date,currency:'CNY',fund_source:'cash',type:'expense',...v}))
})
const original=structuredClone(rows)
for(const [i,m] of months.entries()){
  const end=new Date(2024,i+1,1).getTime()-1
  const start=new Date(2024,i-2,1).getTime()
  compare('cashBalance',rows,-200.01,end)
  compare('creditLiability',rows,end)
  compare('liabilitiesTotal',loans,rows,end)
  for(const l of loans)compare('liabilityCurrentBalance',l,rows,end)
  for(const name of ['periodSummary','actualPeriodSummary'])compare(name,start,end,rows)
  for(const name of ['monthlySummary','actualMonthlySummary'])compare(name,m,rows)
  for(const name of ['categoryBreakdownRange','actualCategoryBreakdownRange'])compare(name,start,end,rows,categories)
  compare('categoryBreakdown',m,rows,categories)
  compare('topExpenses',start,end,rows,5)
  const item=rows.find(t=>t.amortize_start_ym===m)
  compare('isAmortized',item)
  compare('amortizedExpenseInMonth',item,m)
}
for(const set of [[],rows,rows.slice().reverse()]){
  compare('netWorth',set,loans,500.01)
  compare('netWorthTrend',months,set,loans,500.01)
  compare('trend',months,set)
  compare('actualTrend',months,set)
}
assert.deepEqual(rows,original)
const securities=['CNY','HKD','USD'].map((currency,i)=>({id:`s${i}`,currency,lastPrice:23.55}))
const trades=securities.flatMap(({id,currency})=>[
  ['buy',50,15,0.2],['buy',40,16,0.25],['dividend',90,0.23,1],
  ['sell',10,19,0.11],['split',80,0,0],['sell',30,10,0.2],['dividend',0,20,2],
].map(([type,shares,price,fee],i)=>({
  id:`${id}-${i}`,security_id:id,currency,type,shares,price,fee,
  datetime:`2024-02-29T10:0${Math.max(0,i-1)}:00`,
  ...(i===3?{matchedLots:[{lotId:`${id}-1`,shares:10}]}:{}),
})))
const before=structuredClone(trades)
for(const set of [trades,trades.slice().reverse(),[]]){
  compare('deriveLots',securities,set,7.21,0.93)
  compare('investYtdInvested',set,7.21,0.93,2024)
  for(const basis of ['actual','amortized']){
    compare('investSummary',securities,set,7.21,0.93,basis)
    for(const s of securities)compare('deriveHolding',s,set,7.21,0.93,basis)
  }
  for(const s of securities){
    compare('totalDividend',set,s.id)
    compare('firstBuyTs',s.id,set)
    compare('sharesHeldAt',s.id,set,Date.parse('2024-02-29T10:02:00'))
  }
}
for(const t of trades){
  compare('investTxnAmount',t)
  if(t.type==='dividend'){compare('dividendGross',t);compare('dividendAmount',t)}
}
assert.deepEqual(trades,before)
assert.deepEqual(Object.keys(old).filter(k=>typeof old[k]==='function'&&!tested.has(k)),[])
console.log(`PASS ${count} comparisons across ${tested.size} v2.38 functions; ${rows.length} ledger entries and ${trades.length} investment records unchanged`)
