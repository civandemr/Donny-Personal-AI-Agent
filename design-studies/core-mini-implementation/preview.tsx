// Isolated QA harness: real renderer + native layout policy, in-memory adapters only.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { AppShell } from '../../src/renderer/src/shell/AppShell'
import { StoreProvider } from '../../src/renderer/src/store'
import { NativeWindowLayoutController } from '../../src/main/nativeWindowLayout'
import { todayISO, addDays, toISODate } from '../../src/renderer/src/lib/date'
import '../../src/renderer/src/styles/globals.css'
import './preview.css'

const frame = document.getElementById('native-frame')!
const listeners = new Set<(state: any) => void>()
const collapseListeners = new Set<(value: boolean) => void>()
let bounds = { x: 0, y: 0, width: 390, height: 92 }
let maximized = false
const prefs = { alwaysOnTop: false, launchAtLogin: false, accent: '#9a79f2', brightspaceHomeUrl: '' }
const fakeWindow = {
  isDestroyed: () => false, isMaximized: () => maximized,
  unmaximize: () => { maximized = false }, maximize: () => { maximized = true },
  getBounds: () => ({ ...bounds }), getNormalBounds: () => ({ ...bounds }),
  setMinimumSize() {}, setMaximumSize() {},
  setBounds(next: typeof bounds) {
    bounds = { ...next }; frame.style.width = `${bounds.width}px`;frame.style.height = `${bounds.height}px`
    document.getElementById('preview-size')!.textContent = `${bounds.width} × ${bounds.height} · Donny Dev · local fixtures`
  }
}
const controller = new NativeWindowLayoutController(fakeWindow as any,
  { workspace: () => null, saveWorkspace() {}, read: () => null, write() {} },
  () => ({ x: 0, y: 0, width: 1280, height: 900 }),
  state => { listeners.forEach(fn => fn(state));collapseListeners.forEach(fn => fn(state.layout === 'collapsed')) })
controller.initialize()
const today = todayISO()
const common = { notes: '', completed: false, priority: 'medium', category: 'academic', externalId: null, externalSource: null, externalUrl: null, createdAt: new Date().toISOString(), completedAt: null }
let tasks: any[] = [
  { ...common, id: 1, title: 'CS 436 quiz review', courseId: 1, dueDate: today, dueTime: '10:00' },
  { ...common, id: 2, title: 'Chapter 4 reading', courseId: 2, dueDate: today, dueTime: '19:00' },
  { ...common, id: 3, title: 'Project milestone', courseId: 3, dueDate: toISODate(addDays(new Date(), 1)), dueTime: '15:00' }
]
const courses = [{ id: 1, code: 'CS 436', name: 'Computer Science', color: '#729fef' }, { id: 2, code: 'MUS 110', name: 'Music', color: '#ab8cea' }, { id: 3, code: 'Project Management', name: 'Project Management', color: '#79bba0' }]
const mutate = async (id: number, patch: any) => { const task=tasks.find(t=>t.id===id);Object.assign(task,patch);return {...task} }
window.donny = {
  window: {
    getState: async () => ({ ...controller.state, collapsed: controller.state.layout === 'collapsed', isMaximized: maximized, alwaysOnTop: prefs.alwaysOnTop }),
    onLayoutChange(fn: any) { listeners.add(fn); return () => listeners.delete(fn) },
    onCollapsedChange(fn: any) { collapseListeners.add(fn);return () => collapseListeners.delete(fn) },
    setPresentation: (value: any) => controller.setPresentation(value), setChatLayout: (open: boolean) => controller.setChat(open),
    setMiniPanel: (open: boolean) => controller.setPanel(open), setMiniEditor: (open: boolean) => controller.setEditor(open),
    collapse: () => controller.collapse(), expand: () => controller.expand(), toggleMaximize: () => controller.toggleMaximize(),
    hide() {}, minimize() {}, setAlwaysOnTop: async (value: boolean) => (prefs.alwaysOnTop = value)
  },
  prefs: { get: async () => ({prefs, bounds:null}),set:async(patch:any)=>({prefs:Object.assign(prefs,patch),bounds:null}) },
  tasks: { list: async () => tasks.map(t=>({...t})), create: async (input: any) => {const task={...common,...input,id:Date.now()};tasks=[...tasks,task];return task}, update: mutate, toggle: (id:number,completed:boolean)=>mutate(id,{completed}),remove:async(id:number)=>{tasks=tasks.filter(t=>t.id!==id)} },
  courses: { list: async () => courses }, integrations: { onSynced: () => () => {} },
  ai: { getConfig: async () => ({provider:'openai',model:'preview',hasApiKey:false,enabled:false}),listConversations:async()=>[],createConversation:async()=>({id:1,title:'Visual QA',createdAt:'',updatedAt:''}),getConversation:async()=>({messages:[]}),listProposals:async()=>[],onStream:()=>()=>{} },
  app: { openExternal: async () => {} }
} as any
createRoot(document.getElementById('root')!).render(<StoreProvider><AppShell /></StoreProvider>)
