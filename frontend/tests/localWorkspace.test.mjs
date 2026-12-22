import test from 'node:test'
import assert from 'node:assert/strict'
import { createLocalWorkspace } from '../src/localWorkspace.js'
const storage = () => { const values=new Map();return {getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)} }
const empty = { items:[],customers:[],receipts:[],incomeEntries:[],productUnits:[] }
test('offline creations, history, income and profile survive restart and remain account scoped', async () => {
  const disk=storage();let online=true
  const remote=async()=>({...empty,receipts:[{number:'NT-1',total:100}]})
  const app=createLocalWorkspace(disk,'server:one',remote,()=>online)
  await app.request();online=false
  await app.request('/customers','POST',{name:'Toko'})
  await app.request('/products','POST',{name:'Telur',price:10,stock:4,unit:'rak'})
  await app.request('/income','POST',{description:'Tunai',amount:10})
  await app.request('/profile','PUT',{storeName:'Shop',storeAddress:'Street',photo:''})
  const reopened=createLocalWorkspace(disk,'server:one',remote,()=>false)
  assert.equal(reopened.view().receipts.length,1)
  assert.equal(reopened.view().items.length,1)
  assert.equal(reopened.view().customers.length,1)
  assert.equal(reopened.view().incomeEntries.length,1)
  assert.equal(reopened.view().profile.storeName,'Shop')
  assert.equal(createLocalWorkspace(disk,'server:two',remote,()=>false).view().customers.length,0)
})
test('stable operation id retries lost response and maps temporary entity ids', async () => {
  const disk=storage();let online=false;let attempts=0;const calls=[]
  const app=createLocalWorkspace(disk,'user',async(path,method,op)=>{
    calls.push(op); if (++attempts===1) throw {offline:true}
    return {id:'12',...op.body}
  },()=>online)
  const customer=await app.request('/customers','POST',{name:'First'})
  await app.request('/customers/'+customer.id,'PUT',{name:'Second'})
  online=true;await assert.rejects(app.sync());await app.sync()
  assert.equal(calls[0].operationId,calls[1].operationId)
  assert.equal(calls[2].path,'/customers/12')
  assert.equal(app.view().customers.length,1)
  assert.equal(app.view().customers[0].name,'Second')
  assert.equal(app.resolve({customerId:customer.id}).customerId,'12')
})
test('conflicts retain local edits and stop subsequent dependent operations', async()=>{
  let online=false;const app=createLocalWorkspace(storage(),'user',async()=>{throw {status:409,message:'Stok berubah'}},()=>online)
  await app.request('/products','POST',{name:'Local'})
  online=true;await assert.rejects(app.sync());await app.sync()
  assert.equal(app.pending()[0].error,'Stok berubah')
  assert.equal(app.view().items[0].name,'Local')
})
test('storage failure does not report a successful save',async()=>{
  const app=createLocalWorkspace({getItem:()=>null,setItem:()=>{throw new Error('Quota')}},'user',async()=>{},()=>false)
  await assert.rejects(app.request('/customers','POST',{name:'Test'}),/Quota/)
})

test('draft edits retain receipt details and reserve stock even when server returns only a number', async () => {
  let online = true
  const snapshot = { ...empty, items: [{key:'1',name:'Egg',stock:8,price:10,unit:'rak'}],
    receipts: [{number:'NT-1',customer:{name:'Shop'},status:'draft',lines:[{key:'1',quantity:1,price:10}],quantities:{'1':1}}] }
  const app = createLocalWorkspace(storage(), 'user', async path => path ? {number:'NT-1'} : snapshot, () => online)
  await app.request(); online = false
  await app.request('/receipts/NT-1/draft', 'PUT', {status:'ready',items:[{key:'1',quantity:3,price:10}]})
  assert.equal(app.view().items[0].stock,5)
  assert.equal(app.view().receipts[0].quantities['1'],3)
  online = true; await app.sync()
  assert.equal(app.view().receipts[0].customer.name,'Shop')
  assert.equal(app.view().receipts[0].total,30)
  assert.equal(app.view().items[0].stock,5)
})

test('discard removes dependent local edits and a blocked receipt is explicitly unsent', async () => {
  let online = false
  const app = createLocalWorkspace(storage(),'user',async()=>{throw {status:409,message:'Conflict'}},()=>online)
  const customer = await app.request('/customers','POST',{name:'Shop'})
  await app.request('/customers/'+customer.id,'PUT',{name:'Renamed'})
  online = true
  await assert.rejects(app.request('/receipts','POST',{customerId:customer.id}), error=>error.unsent===true)
  await app.discard(app.pending()[0].operationId)
  assert.equal(app.pending().length,0)
  assert.equal(app.view().customers.length,0)
})

test('repair uses a new operation ID only after rejection and retains dependent changes', async () => {
  let online = false, reject = true
  const calls = []
  const app = createLocalWorkspace(storage(), 'user', async (path, method, op) => {
    if (!path) return {...empty, items:[{key:'12',stock:4}]}
    calls.push(op)
    if (reject) throw {status:409, message:'Stok berubah'}
    return {key:'12',...op.body}
  }, () => online)
  await app.request('/products','POST',{name:'Egg',stock:5})
  const id = app.pending()[0].operationId
  await assert.rejects(app.repair(id, {stock:4}), /tidak lagi/)
  online = true; await assert.rejects(app.sync())
  const context = await app.inspect(id)
  assert.equal(context.latest.items[0].stock,4)
  await app.repair(id,{name:'Egg',stock:4})
  assert.notEqual(app.pending()[0].operationId,id)
  reject = false; await app.sync()
  assert.equal(app.view().items[0].stock,4)
  assert.equal(app.pending().length,0)
  assert.notEqual(calls[0].operationId,calls[1].operationId)
})

test('offline cancellation retains original receipt lines and never credits stock before confirmation', async () => {
  let online=true
  const line={key:'1',name:'Egg',unit:'rak',quantity:2,price:10}
  const data={...empty,items:[{key:'1',stock:8,price:10}],receipts:[{number:'NT-1',status:'ready',lines:[line],total:20}]}
  const app=createLocalWorkspace(storage(),'user',async path=>path?{number:'NT-1',status:'cancelled',reversals:[{id:'r',value:20}]}:data,()=>online)
  await app.request();online=false
  await app.request('/receipts/NT-1/reversals','POST',{type:'cancel',reason:'Cancelled',lines:[{key:'1',quantity:2,restock:2}]})
  assert.deepEqual(app.view().receipts[0].lines,[line])
  assert.equal(app.view().receipts[0].pending,true)
  assert.equal(app.view().items[0].stock,8)
  online=true;await app.sync()
  assert.equal(app.view().receipts[0].status,'cancelled')
  assert.deepEqual(app.view().receipts[0].lines,[line])
})

test('new receipt references and quantities map to synced customer and product IDs', async () => {
  let online = false, received
  const app = createLocalWorkspace(storage(), 'user', async (path, method, body) => {
    if (path === '/offline-sync') return body.path === '/customers' ? { ...body.body, id:'7' } : { ...body.body, key:'9' }
    received = body; return {number:'NT-NEW'}
  }, () => online)
  const customer = await app.request('/customers','POST',{name:'Shop'})
  const product = await app.request('/products','POST',{name:'Egg',stock:8,price:10})
  online = true
  await app.request('/receipts','POST',{clientId:'same-id',customerId:customer.id,items:[{key:product.key,quantity:2,price:10}]})
  assert.equal(received.customerId,'7');assert.equal(received.items[0].key,'9')
  assert.deepEqual(app.resolve({[product.key]:2}), {'9':2})
})
