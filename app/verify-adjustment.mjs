import assert from 'node:assert/strict'
import {build} from 'esbuild'

const bundle=await build({entryPoints:['src/lib/calc.ts'],bundle:true,write:false,format:'esm',alias:{'@':'./src'}})
const calc=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const row={datetime:'2026-03-01T12:00:00',fund_source:'cash',currency:'CNY',is_balance_adjustment:true}
const rows=[{...row,type:'income',amount:500},{...row,type:'expense',amount:25.25}]
const history=calc.netWorthTrend(['2026-02','2026-03'],rows,[],1000)
assert.deepEqual(history.map(p=>p.net),[1000,1474.75])
assert.equal(calc.cashBalance(rows,1000,Date.parse(row.datetime)-1),1000)
for(const fn of [calc.actualMonthlySummary,calc.monthlySummary]){
  assert.deepEqual(fn('2026-03',rows),fn('2026-03',[]))
}
for(const fn of [calc.periodSummary,calc.actualPeriodSummary,calc.topExpenses,calc.categoryBreakdownRange,calc.actualCategoryBreakdownRange]){
  const args=fn===calc.topExpenses?[10]:[[]]
  assert.deepEqual(fn(0,Date.parse('2026-04-01'),rows,...args),fn(0,Date.parse('2026-04-01'),[],...args))
}
console.log('PASS historical net worth, cash cutoff, daily and amortized summaries, categories and ranking')
