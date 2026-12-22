import assert from 'node:assert/strict'
import { writeFileSync, unlinkSync } from 'node:fs'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { chromium } from '../../backend/node_modules/playwright/index.mjs'
let server, browser
try {
  writeFileSync('frontend/qa-returns.html', `<div id="root"></div><script type="module">
    import React,{useState} from 'react';import{createRoot}from'react-dom/client';import Returns from '/src/ReceiptReturns.jsx';import '/src/ReceiptPage.css';
    function Harness(){const [receipt,setReceipt]=useState({number:'NT-1',customer:{name:'Shop'},status:'delivered',paymentStatus:'paid',total:400,lines:[{key:'1',name:'Egg',quantity:4,unit:'rak',price:100}],reversals:[]});window.changeReceipt=setReceipt;
    return React.createElement('div',{className:'nota-page'},React.createElement(Returns,{receipt,busy:false,save:async body=>{window.saved=body;setReceipt(current=>({...current,reversals:[...current.reversals,{id:body.actionId,type:body.type,reason:body.reason,createdAt:new Date().toISOString(),lines:body.lines,value:200,refundDue:200,refunded:false}]}));return true},refund:entry=>{window.refunded=entry.id;setReceipt(current=>({...current,reversals:current.reversals.map(item=>({...item,refunded:true}))}));return true}}))};createRoot(document.getElementById('root')).render(React.createElement(Harness));</script>`)
  server=await createServer({root:process.cwd()+'/frontend',configFile:false,server:{host:'127.0.0.1',port:0},plugins:[react()]})
  await server.listen();browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
  const page=await browser.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/qa-returns.html')
  await page.getByRole('button',{name:'Retur barang',exact:true}).click()
  await page.locator('[name="qty:1"]').fill('2');await page.locator('[name="stock:1"]').fill('3');await page.locator('[name=reason]').fill('Satu rusak')
  await page.getByRole('button',{name:'Simpan retur'}).click()
  await page.getByRole('alert').waitFor();assert.equal(await page.evaluate(()=>window.saved),undefined)
  await page.locator('[name="stock:1"]').fill('1');await page.getByRole('button',{name:'Simpan retur'}).click()
  await page.getByText(/Uang perlu dikembalikan/).waitFor()
  assert.equal((await page.evaluate(()=>window.saved)).lines[0].restock,1)
  await page.getByRole('button',{name:'Catat pengembalian uang'}).click();await page.getByText(/Uang sudah dikembalikan/).waitFor()
  await page.evaluate(()=>window.changeReceipt({number:'NT-2',customer:{name:'Shop'},status:'draft',paymentStatus:'unpaid',total:100,lines:[{key:'1',name:'Egg',quantity:1,unit:'rak',price:100}],reversals:[]}))
  await page.getByRole('button',{name:'Batalkan nota',exact:true}).click();await page.locator('[name=reason]').fill('Batal pesan')
  assert.equal(await page.locator('[name="stock:1"]').count(),0)
  await page.getByRole('button',{name:'Konfirmasi pembatalan'}).click()
  await page.locator('dialog').waitFor({state:'detached'})
  assert.equal((await page.evaluate(()=>window.saved)).lines[0].restock,0)
  assert.deepEqual(errors,[])
  console.log('PASS return form validation, damaged stock, refund indication, and draft cancellation without restock')
} finally { await browser?.close();await server?.close();unlinkSync('frontend/qa-returns.html') }
