// Renderer-only QA. In-memory data; no database, provider requests, or real records.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AIUsageView } from '../../src/renderer/src/views/AIUsageView'
import { AISettingsPanel } from '../../src/renderer/src/components/AISettingsPanel'
import { AppNav } from '../../src/renderer/src/components/AppNav'
import { summarizeUsage, round6 } from '../../src/main/assistant/usageStats'
import './preview.css'

let failure = false
let empty = false
let calls = 0
const records = Array.from({length:30},(_,i) => {
  const date = new Date(Date.UTC(2026,8,15+i)).toISOString().slice(0,10)
  const n = i%6===0?0:1800+((i*1373)%15000)
  return { createdAt:date+'T12:00:00Z',localDate:date,promptTokens:n,completionTokens:Math.round(n*.24),costUsd:round6(n*.0000012) }
}).filter(r=>r.promptTokens)
function summary() {
  const data=empty?[]:records
  const stats=summarizeUsage(data,new Date('2026-10-14T16:00:00Z'),{timeZone:'America/New_York'})
  return { ...stats,totalPromptTokens:data.reduce((n,r)=>n+r.promptTokens,0),totalCompletionTokens:data.reduce((n,r)=>n+r.completionTokens,0),totalCostUsd:round6(data.reduce((n,r)=>n+r.costUsd,0)),monthCostUsd:stats.monthToDate.costUsd,month:'2026-10',budgetUsd:2,nearBudget:false,overBudget:false }
}
window.donny = {
  ai:{getUsage:async()=>{calls++;document.getElementById('qa-calls')!.textContent=`Usage loads: ${calls}`;if(failure)throw new Error('Synthetic failure');return summary()},getConfig:async()=>({configured:false,enabled:false,consent:false,model:'deepseek-chat',maxOutputTokens:1024,monthlyBudgetUsd:2,priceInPerMTok:.28,priceOutPerMTok:.42})},
  shortcuts:{list:async()=>[]}
} as any
function Preview(){
 const [page,setPage]=useState<'stats'|'settings'>('stats')
 const [revision,setRevision]=useState(0)
 const fixture=(mode:string)=>{failure=mode==='error';empty=mode==='empty';setRevision(v=>v+1)}
 return <><div className="qa-controls"><span>DONNY DEV · REAL COMPONENTS · SYNTHETIC DATA</span><button onClick={()=>fixture('sample')}>Sample usage</button><button onClick={()=>fixture('empty')}>No usage</button><button onClick={()=>fixture('error')}>Load error</button><span id="qa-calls">Usage loads: 0</span></div><div className="qa-window app-shell workspace-scope"><div className="qa-chrome"><span/><span/><span/><small>DEV</small><strong>Donny</strong></div><div className="donny-workspace is-panel-closed"><AppNav coreState="idle" active={page} pendingApprovals={0} onSelect={value=>{if(value==='stats'||value==='settings')setPage(value)}}/><main className="donny-workspace-main">{page==='stats'?<AIUsageView key={revision}/>:<div className="qa-settings"><h2>Settings</h2><AISettingsPanel/></div>}</main></div></div></>
}
createRoot(document.getElementById('root')!).render(<Preview/> )
