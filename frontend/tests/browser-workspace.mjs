import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from '../../backend/node_modules/playwright/index.mjs'

let server, browser
try {
  server = await createServer({ root: new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), configFile: false, server: { host: '127.0.0.1', port: 0 } })
  server.middlewares.use('/qa-db.html', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><title>Offline database QA</title>') })
  await server.listen()
  browser = await chromium.launch({ ...(process.platform === 'win32' ? { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' } : {}), headless: true })
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/qa-db.html')
  const result = await page.evaluate(async () => {
    const { openWorkspaceDatabase } = await import('/src/workspaceDatabase.js')
    const { createLocalWorkspace } = await import('/src/localWorkspace.js')
    const base = { items:[{key:'2',name:'Egg',stock:8,price:10}],customers:[],receipts:[{number:'NT-9'},{number:'NT-1'}],incomeEntries:[],productUnits:['rak'] }
    const values = new Map([
      ['indo-workspace-v1:qa:1',JSON.stringify({base,pending:[],ids:{}})],
      ['indo-telur-receipt-queue-v1',JSON.stringify([{ownerId:'1',payload:{clientId:'queued'},receipt:{number:'Local-1'}},{ownerId:'2',payload:{clientId:'other'},receipt:{number:'Local-2'}}])],
    ])
    const legacy = {getItem:key=>values.get(key) || null}
    const db = await openWorkspaceDatabase('qa:1','1',legacy)
    const app = createLocalWorkspace(db,'qa:1',async()=>{},()=>false)
    await app.request('/customers','POST',{name:'Offline shop'})
    await app.request('/income','POST',{description:'Cash',amount:10})
    await db.writeQueue([...db.readQueue(),{payload:{clientId:'new'},receipt:{number:'Local-new'}}])
    db.close()
    const reopened = await openWorkspaceDatabase('qa:1','1',legacy)
    const restored = createLocalWorkspace(reopened,'qa:1',async()=>{},()=>false)
    const data = restored.view()
    const second = await openWorkspaceDatabase('qa:1','1',legacy)
    const stale = second.readWorkspace()
    await restored.request('/products','POST',{name:'Rice',stock:2,price:20})
    let conflict = false
    try { await second.writeWorkspace(stale) } catch { conflict = true }
    second.close()
    // Abort an actual write transaction: neither data nor queue metadata may change.
    const originalPut = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function(...args) {
      const request = originalPut.apply(this,args)
      if(this.name==='records') this.transaction.abort()
      return request
    }
    let aborted = false
    let changeAborted = false
    try { await reopened.writeQueue([{payload:{clientId:'aborted'},receipt:{}}]) } catch { aborted = true }
    try { await restored.request('/customers','POST',{name:'Must not survive abort'}) } catch { changeAborted = true }
    finally { IDBObjectStore.prototype.put=originalPut }
    reopened.close()
    const final = await openWorkspaceDatabase('qa:1','1',legacy)
    const other = await openWorkspaceDatabase('qa:2','2',legacy)
    values.set('indo-workspace-v1:bad','not json')
    let corrupt = false
    try { await openWorkspaceDatabase('bad','1',legacy) } catch { corrupt = true }
    values.set('indo-workspace-v1:bad',JSON.stringify({base,pending:[],ids:{}}))
    const recovered = await openWorkspaceDatabase('bad','1',legacy)
    const output = {customers:data.customers.length,income:data.incomeEntries.length,order:data.receipts.map(r=>r.number),
      queue:final.readQueue().map(e=>e.payload.clientId),pending:final.readWorkspace().pending.length,
      otherQueue:other.readQueue().map(e=>e.payload.clientId),otherCustomers:other.readWorkspace().base.customers.length,
      retained:values.has('indo-workspace-v1:qa:1'),conflict,aborted,changeAborted,corrupt,recovered:recovered.readWorkspace().base.items.length}
    final.close(); other.close(); recovered.close()
    return output
  })
  assert.deepEqual(result,{customers:1,income:1,order:['NT-9','NT-1'],queue:['queued','new'],pending:3,otherQueue:['other'],otherCustomers:0,retained:true,conflict:true,aborted:true,changeAborted:true,corrupt:true,recovered:1})
  console.log('PASS IndexedDB migration, restart, account isolation, ordering, atomic abort, stale-tab protection and corrupt-source retry')
} finally { await browser?.close(); await server?.close() }
