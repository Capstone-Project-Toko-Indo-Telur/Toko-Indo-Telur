import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import pg from 'pg';
import {chromium} from 'playwright';

assert.equal(process.env.PGHOST,'127.0.0.1');assert.equal(process.env.PGPORT,'53510');assert.equal(process.env.PGDATABASE,'toko_indo_telur_test');assert.equal(process.env.PGUSER,'toko_qa');
const admin=new pg.Client();await admin.connect();
const schema='fr18_'+randomUUID().replaceAll('-','');let pool,server,browser;
const output=new URL('../../docs/receipt-payment/',import.meta.url);await mkdir(output,{recursive:true});const checks=[];
try{
 await admin.query(`CREATE SCHEMA "${schema}"`);process.env.PGOPTIONS='-c search_path='+schema;process.env.SERVE_FRONTEND='true';process.env.NODE_ENV='test';
 ({pool}=await import('../src/config/database.js'));
 assert.equal((await pool.query('SELECT current_schema() AS name')).rows[0].name,schema);
 for(const f of (await readdir(new URL('../src/database/migrations/',import.meta.url))).filter(f=>f.endsWith('.sql')).sort())await pool.query(await readFile(new URL('../src/database/migrations/'+f,import.meta.url),'utf8'));
 const password=randomBytes(24).toString('hex');const {hashPassword}=await import('../src/auth.js');await pool.query('INSERT INTO users(username,display_name,password_hash) VALUES ($1,$2,$3)',['fr18_qa','Kasir QA',await hashPassword(password)]);
 const {app}=await import('../src/server.js');server=app.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
 const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'fr18_qa',password})});const cookie=login.headers.get('set-cookie').split(';')[0];
 async function api(path,method='GET',body,status=200,authenticated=true){const r=await fetch(base+'/api/dashboard'+path,{method,headers:{'Content-Type':'application/json',...(authenticated?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});assert.equal(r.status,status);return(await r.json()).data;}
 const customer=await api('/customers','POST',{name:'Warung QA FR18'},201);const product=await api('/products','POST',{name:'Telur QA',category:'Telur',unit:'rak',stock:50,price:56000},201);
 async function receipt(status='delivered'){const r=await api('/receipts','POST',{clientId:randomUUID(),customerId:customer.id,status:'ready',items:[{key:product.key,quantity:1,price:56000}]},201);if(status==='delivered')await api('/receipts/'+r.number+'/status','PATCH',{status});return r;}
 const cash=await receipt(),transfer=await receipt(),network=await receipt(),ready=await receipt('ready');
 const stockBefore=(await api('')).items[0].stock;const linesBefore=(await pool.query('SELECT * FROM transaction_items ORDER BY id')).rows;
 await api('/receipts/'+cash.number+'/payment','PATCH',{paymentMethod:'card'},400);checks.push('TC-FR18-03 PASS');
 await api('/receipts/missing/payment','PATCH',{paymentMethod:'cash'},404);checks.push('TC-FR18-04 PASS');
 await api('/receipts/'+ready.number+'/payment','PATCH',{paymentMethod:'cash'},409);checks.push('TC-FR18-06 PASS');
 await api('/receipts/'+cash.number+'/payment','PATCH',{paymentMethod:'cash'},401,false);checks.push('TC-FR18-07 PASS');
 browser=await chromium.launch({channel:'chrome',headless:true});const context=await browser.newContext({viewport:{width:1440,height:900}});const page=await context.newPage();
 await page.goto(base);await page.locator('[name=username]').fill('fr18_qa');await page.locator('[name=password]').fill(password);await page.getByRole('button',{name:'Masuk',exact:true}).click();await page.getByRole('heading',{name:'Produk dan stok'}).waitFor();
 async function open(number){await page.locator('[data-view=history]').click();await page.getByRole('button',{name:new RegExp('Lihat nota '+number+' ')}).click();}
 async function pay(number,method){await open(number);await page.getByRole('region',{name:'Pembayaran nota'}).getByText('Belum Lunas',{exact:true}).waitFor();await page.getByRole('button',{name:'Catat Pembayaran',exact:true}).click();await page.getByLabel('Metode pembayaran').selectOption(method);assert.equal(await page.getByRole('dialog').locator('input[type=number]').count(),0);await page.getByRole('button',{name:'Konfirmasi Pembayaran',exact:true}).click();await page.getByRole('region',{name:'Pembayaran nota'}).getByText('Lunas',{exact:true}).waitFor();}
 await pay(cash.number,'cash');checks.push('TC-FR18-01 PASS');await page.setViewportSize({width:390,height:844});await pay(transfer.number,'transfer');checks.push('TC-FR18-02 PASS','TC-FR18-15 PASS');
 const beforeRetry=(await api('')).receipts.find(r=>r.number===cash.number);const results=await Promise.all(Array.from({length:2},()=>api('/receipts/'+cash.number+'/payment','PATCH',{paymentMethod:'cash',amount:1,total:1})));
 assert.ok(results.every(r=>r.paidAt===beforeRetry.paidAt));await api('/receipts/'+cash.number+'/payment','PATCH',{paymentMethod:'transfer'},409);checks.push('TC-FR18-09 PASS','TC-FR18-10 PASS');
 await page.setViewportSize({width:1440,height:900});await page.reload();await open(cash.number);await page.getByRole('region',{name:'Pembayaran nota'}).getByText('Lunas',{exact:true}).waitFor();checks.push('TC-FR18-12 PASS');
 await page.locator('[data-view=finance]').click();await page.getByText('Rp 112.000',{exact:true}).first().waitFor();checks.push('TC-FR18-13 PASS');
 await page.getByRole('button',{name:'Ekspor',exact:true}).click();
 const download=page.waitForEvent('download');await page.getByRole('dialog').getByRole('button',{name:'Ekspor',exact:true}).click();
 const report=await download;assert.match(report.suggestedFilename(),/\.xlsx$/);assert.equal(await report.failure(),null);
 await page.getByRole('button',{name:'Keluar',exact:true}).click();await page.getByRole('heading',{name:'Masuk ke kasir'}).waitFor();
 await page.locator('[name=username]').fill('fr18_qa');await page.locator('[name=password]').fill(password);await page.getByRole('button',{name:'Masuk',exact:true}).click();await page.getByRole('heading',{name:'Produk dan stok'}).waitFor();
 await open(cash.number);await page.getByRole('region',{name:'Pembayaran nota'}).getByText('Lunas',{exact:true}).waitFor();
 await open(network.number);await page.getByRole('button',{name:'Catat Pembayaran',exact:true}).click();await page.route('**/receipts/*/payment',route=>route.abort());await page.getByRole('button',{name:'Konfirmasi Pembayaran',exact:true}).click();await page.getByRole('dialog').getByRole('alert').first().waitFor();assert.equal((await api('')).receipts.find(r=>r.number===network.number).paymentStatus,'unpaid');checks.push('TC-FR18-14 PASS');
 assert.equal((await api('')).items[0].stock,stockBefore);assert.deepEqual((await pool.query('SELECT * FROM transaction_items ORDER BY id')).rows,linesBefore);checks.push('TC-FR18-11 PASS'); const simultaneous=await receipt();const pair=await Promise.all([api('/receipts/'+simultaneous.number+'/payment','PATCH',{paymentMethod:'cash'}),api('/receipts/'+simultaneous.number+'/payment','PATCH',{paymentMethod:'cash'})]);assert.equal(pair[0].paidAt,pair[1].paidAt);assert.equal((await api('')).receipts.filter(r=>r.number===simultaneous.number).length,1);
 checks.push('TC-FR18-05 N/A: cancelled not a valid persisted state; constraint rejects it','TC-FR18-08 N/A: shared store, no per-receipt ownership','TC-FR18-16 covered by existing test:dashboard legacy backup cases');
 console.log(checks.join('\n'));
}finally{await writeFile(new URL('results.json',output),JSON.stringify(checks,null,2));if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));if(pool)await pool.end();await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.end();}
