import assert from 'node:assert/strict';
import {writeFileSync,unlinkSync} from 'node:fs';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from '../../backend/node_modules/playwright/index.mjs';
let server,browser;
const fixture={items:[{key:'1',name:'Telur contoh',stock:10,price:1000,unit:'rak',category:'Telur',icon:'egg'}],customers:[{id:'1',name:'Toko contoh',owner:'Ibu',area:'Bontang',initial:'T'}],productUnits:['rak'],incomeEntries:[],receipts:[{number:'NT-TEST',customer:{id:'1',name:'Toko contoh',area:'Bontang'},date:'2026-12-21',time:'09.00',status:'delivered',total:1000,paymentStatus:'unpaid',quantities:{'1':1},lines:[{key:'1',name:'Telur contoh',price:1000,quantity:1,unit:'rak'}]}]};
try {
 writeFileSync('frontend/qa-offline.html','<div id="root"></div><script type="module">import React from "react";import{createRoot}from"react-dom/client";import ReceiptPage from"/src/ReceiptPage.jsx";createRoot(document.getElementById("root")).render(React.createElement(React.StrictMode,null,React.createElement(ReceiptPage,{account:{id:"qa",username:"qa",displayName:"QA"},initialView:"products"})));</script>');
 server=await createServer({root:process.cwd()+'/frontend',configFile:false,server:{host:'127.0.0.1',port:0},plugins:[react()]});
 await server.listen();browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(10000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>localStorage.getItem('qa-offline')!=='1'}));
 let requests=0, mutations=0, productAttempts=[];
 await page.route('**/api/**',async route=>{
   requests++; let data=fixture;
   if(route.request().url().endsWith('/offline-sync')) {
     const op=route.request().postDataJSON(); mutations++;
     if(op.path==='/products/2') {productAttempts.push(op);if(productAttempts.length===1) {fixture.items[1].stock=3;return route.fulfill({status:409,json:{success:false,message:'Stok berubah. Muat ulang data sebelum mengubah produk.'}})}data={...fixture.items[1],...op.body};fixture.items[1]=data}
     else if(op.path==='/products') {data={...op.body,key:'2',icon:'egg'};fixture.items.push(data)}
     else if(op.path==='/customers') {data={...op.body,id:'2',initial:'T'};fixture.customers.push(data)}
     else if(op.path==='/income') {data={...op.body,id:'1'};fixture.incomeEntries.push(data)}
     else if(op.path==='/profile') {data=op.body;fixture.profile=data}
   }
   if(route.request().url().endsWith('/receipts')) {const body=route.request().postDataJSON();assert.equal(body.customerId,'2');assert.equal(body.items[0].key,'2');fixture.receipts.push({number:'NT-SYNCED',clientId:body.clientId,customer:fixture.customers[1],status:body.status,date:'2026-12-21',time:'10.00',total:4000,quantities:{'2':2},lines:[{key:'2',name:'Produk offline',quantity:2,price:2000,unit:'rak'}]});data={number:'NT-SYNCED'}}
   await route.fulfill({json:{success:true,data}})
 });
 await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/qa-offline.html');
 await page.getByText('Telur contoh',{exact:true}).waitFor();
 await page.evaluate(()=>{localStorage.setItem('qa-offline','1');window.dispatchEvent(new Event('offline'))});
 const initialRequests=requests;
 await page.getByRole('button',{name:'Tambah produk',exact:true}).click();
 await page.locator('dialog [name=name]').fill('Produk offline');
 await page.locator('dialog [name=stock]').fill('8');await page.locator('dialog [name=price]').fill('2000');
 await page.getByRole('button',{name:'Simpan produk',exact:true}).click();
 await page.getByRole('table',{name:'Produk dan stok'}).getByText('Produk offline',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Pelanggan',exact:true}).first().click();
 await page.getByRole('button',{name:'Tambah pelanggan',exact:true}).click();
 await page.locator('dialog [name=name]').fill('Toko offline');await page.locator('dialog [name=owner]').fill('Ibu Offline');
 await page.getByRole('button',{name:'Simpan pelanggan',exact:true}).click();
 await page.getByText('Toko offline',{exact:true}).first().waitFor();
 await page.getByRole('button',{name:/[Kk]euangan/}).first().click();
 await page.getByRole('button',{name:'+ Pemasukan',exact:true}).click();
 await page.locator('dialog [name=description]').fill('Catatan offline');await page.locator('dialog [name=amount]').fill('25000');
 await page.getByRole('button',{name:'Simpan pemasukan',exact:true}).click();
 await page.getByText('Catatan offline',{exact:true}).first().waitFor();
 await page.getByRole('button',{name:'Pengaturan profil QA'}).click();
 await page.locator('dialog [name=storeName]').fill('Toko offline QA');
 await page.getByRole('button',{name:'Simpan perubahan',exact:true}).click();await page.locator('dialog[open]').waitFor({state:'detached'});
 await page.getByRole('button',{name:'Nota baru',exact:true}).first().click();
 await page.getByRole('button',{name:/Toko offline Ibu Offline/}).click();
 await page.getByRole('button',{name:'Tambah Produk offline',exact:true}).click();
 await page.getByRole('button',{name:'Lanjut simpan nota'}).click();
 await page.getByRole('radio',{name:/Draft/}).check();
 await page.getByRole('button',{name:'Simpan nota',exact:true}).click();
 await page.getByRole('heading',{name:'Buat nota'}).waitFor();
 await page.getByRole('button',{name:'Riwayat',exact:true}).first().click();
 await page.getByRole('row').filter({hasText:'Toko offline'}).click();
 await page.getByRole('button',{name:'Tambah Produk offline',exact:true}).click();
 await page.getByRole('button',{name:'Lanjut simpan nota'}).click();
 await page.getByRole('button',{name:'Simpan nota',exact:true}).click();
 await page.getByRole('heading',{name:'Riwayat nota'}).waitFor();
 await page.reload();await page.getByRole('table',{name:'Produk dan stok'}).getByText('Produk offline',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Riwayat',exact:true}).first().click();await page.getByText('NT-TEST',{exact:true}).waitFor();
 assert.equal(requests,initialRequests);
 const persisted=await page.evaluate(async()=>{const {openWorkspaceDatabase}=await import('/src/workspaceDatabase.js');const db=await openWorkspaceDatabase(location.origin+':qa','qa');const state=db.readWorkspace();db.close();return state});
 assert.equal(persisted.pending.length,4);assert.equal(persisted.base.receipts.length,1);assert.deepEqual(errors,[]);
 await page.getByText('Toko offline QA',{exact:true}).waitFor();
 await page.evaluate(()=>{localStorage.setItem('qa-offline','0');window.dispatchEvent(new Event('online'))});
 for(let n=0;n<50;n++){const done=await page.evaluate(async()=>{const {openWorkspaceDatabase}=await import('/src/workspaceDatabase.js');const db=await openWorkspaceDatabase(location.origin+':qa','qa');const done=db.readWorkspace().pending.length===0 && db.readQueue().length===0;db.close();return done});if(done)break;await page.waitForTimeout(100)}
 assert.equal(mutations,4);assert.equal(fixture.items.length,2);assert.equal(fixture.customers.length,2);assert.equal(fixture.incomeEntries.length,1);
 assert.deepEqual(errors,[]);
 await page.getByRole('button',{name:'Produk',exact:true}).first().click();
 await page.getByRole('button',{name:'Ubah Produk offline',exact:true}).click();
 await page.locator('dialog [name=stock]').fill('9');
 await page.getByRole('button',{name:'Simpan produk',exact:true}).click();
 await page.getByRole('button',{name:'Perbaiki dan coba lagi',exact:true}).click();
 await page.getByText(/Stok server: 3/).waitFor();
 await page.locator('dialog [name=stock]').fill('3');
 await page.getByRole('button',{name:'Simpan dan coba lagi',exact:true}).click();
 await page.getByRole('button',{name:'Perbaiki dan coba lagi',exact:true}).waitFor({state:'detached'});
 assert.equal(productAttempts.length,2);assert.equal(productAttempts[1].body.expectedStock,3);assert.notEqual(productAttempts[0].operationId,productAttempts[1].operationId);assert.equal(fixture.items[1].stock,3);
 console.log('PASS repair UI: stock conflict, latest server stock, edit and retry with new operation ID');
 console.log('PASS reconnect: automatic sync of all four changes without duplicate records');
 console.log('PASS browser: offline product, customer and income creation, history and product retention after reload, no API requests while offline, no render errors');
}catch(e){console.error(e.stack.slice(0,1800));process.exitCode=1}finally{await browser?.close();await server?.close();unlinkSync('frontend/qa-offline.html')}
