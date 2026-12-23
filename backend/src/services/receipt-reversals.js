const fail = (message, status=400) => { throw Object.assign(new Error(message), {status}); };
const quantity = n => typeof n==='number' && Number.isFinite(n) && n>=0 && n===Number(n.toFixed(3));
const money = n => Math.round(n*100)/100;
const subtotal = (quantity, price) => Math.round(Math.round(quantity*1000)*Math.round(price*100)/1000)/100;

export function validateReversals(entries, lines, paidAmount = 0) {
  if (!Array.isArray(entries) || entries.length>1000) fail('Riwayat retur tidak valid.');
  const totals=new Map(), ids=new Set(); let refunds=0;
  for(const entry of entries) {
    if (!entry || !/^[0-9a-f-]{36}$/i.test(entry.id) || ids.has(entry.id) || !['cancel','return'].includes(entry.type) ||
      typeof entry.reason!=='string' || entry.reason.length>500 || !Number.isFinite(Date.parse(entry.createdAt)) ||
      !Array.isArray(entry.lines) || !entry.lines.length || typeof entry.refunded!=='boolean') fail('Riwayat pembatalan/retur tidak valid.');
    ids.add(entry.id);let value=0;const keys=new Set();
    for(const line of entry.lines) {
      const sold=lines.find(item=>item.key===line.key);
      if(!sold || keys.has(line.key) || !quantity(line.quantity) || line.quantity<=0 || !quantity(line.restock) || line.restock>line.quantity) fail('Rincian retur tidak valid.');
      keys.add(line.key);
      const before=totals.get(line.key)||0;
      const sum=before+Math.round(line.quantity*1000);
      if(sum>Math.round(sold.quantity*1000)) fail('Jumlah retur melebihi jumlah yang dijual.',409);
      totals.set(line.key,sum);value+=subtotal(sum/1000,sold.price)-subtotal(before/1000,sold.price);
    }
    if(entry.value!==money(value) || !Number.isFinite(entry.refundDue) || entry.refundDue<0 || entry.refundDue>entry.value || entry.refundDue!==money(entry.refundDue) ||
      (entry.refunded && (!entry.refundDue || !Number.isFinite(Date.parse(entry.refundedAt))))) fail('Nominal retur/refund tidak valid.');
    refunds+=entry.refundDue;
  }
  if(money(refunds)>paidAmount) fail('Refund melebihi pembayaran yang diterima.');
  return entries;
}

export async function reverseReceipt(client, number, body) {
  const {rows:[sale]}=await client.query('SELECT * FROM transactions WHERE invoice_number=$1 FOR UPDATE',[number]);
  if(!sale) fail('Nota tidak ditemukan.',404);
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.actionId || '')) fail('ID pembatalan/retur tidak valid.');
  const request={type:body.type,reason:body.reason ?? '',lines:body.lines};
  const previous=sale.reversals.find(entry=>entry.id===body.actionId);
  if(previous) {
    if(!isDeepStrictEqual(previous.request,request)) fail('ID retur sudah digunakan untuk perubahan berbeda.',409);
    return {number,status:sale.fulfillment_status,reversals:sale.reversals};
  }
  if(sale.payment_status==='partial') fail('Nota pembayaran sebagian perlu direkonsiliasi sebelum pembatalan/retur.',409);
  if(!['cancel','return'].includes(body.type) || typeof request.reason!=='string' || request.reason.length>500) fail('Jenis pembatalan/retur atau alasan tidak valid (maksimal 500 karakter).');
  if(body.type==='cancel' && !['draft','ready'].includes(sale.fulfillment_status)) fail('Pembatalan hanya untuk draft/siap antar. Gunakan retur untuk nota yang sudah diantar.',409);
  if(body.type==='return' && sale.fulfillment_status!=='delivered') fail('Retur hanya untuk nota yang sudah diantar.',409);
  const {rows:lines}=await client.query('SELECT product_id::text AS key, quantity::float8 AS quantity, unit_price::float8 AS price FROM transaction_items WHERE transaction_id=$1',[sale.id]);
  if(!Array.isArray(body.lines) || !body.lines.length || body.lines.length>200) fail('Pilih barang yang dibatalkan/diretur.');
  if(body.lines.some(line=>!line || typeof line.key!=='string')) fail('Rincian retur tidak valid.');
  const selected=body.lines.map(line=>({key:line.key,quantity:line.quantity,restock:line.restock}));
  if(body.type==='cancel' && (selected.length!==lines.length || lines.some(line=>!selected.some(item=>item.key===line.key && item.quantity===line.quantity)))) fail('Pembatalan harus mencakup seluruh barang nota.');
  if(sale.fulfillment_status==='draft' && selected.some(line=>line.restock!==0)) fail('Draft belum mengurangi stok, sehingga tidak boleh menambah stok.');
  const value=money(selected.reduce((sum,line)=>{
    const price=lines.find(item=>item.key===line.key)?.price??0;
    const before=sale.reversals.flatMap(entry=>entry.lines).filter(item=>item.key===line.key).reduce((qty,item)=>qty+Math.round(item.quantity*1000),0);
    return sum+subtotal((before+Math.round(line.quantity*1000))/1000,price)-subtotal(before/1000,price);
  },0));
  const createdAt=new Date().toISOString();
  const refundDue=sale.payment_status==='paid'?value:0;
  const entry={id:body.actionId,request,type:body.type,reason:request.reason.trim(),createdAt,lines:selected,value,
    refundDue,refunded:refundDue>0,refundedAt:refundDue>0?createdAt:null};
  const reversals=validateReversals([...sale.reversals,entry],lines,Number(sale.paid_amount ?? (sale.payment_status==='paid'?sale.total_amount:0)));
  await client.query('SELECT id FROM products WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',[selected.map(line=>line.key)]);
  for(const line of selected) if(line.restock>0) await client.query("INSERT INTO stock_movements (product_id,transaction_id,movement_type,quantity_change,notes) VALUES ($1,$2,'return',$3,$4)",[line.key,sale.id,line.restock,entry.reason]);
  const status=body.type==='cancel'?'cancelled':sale.fulfillment_status;
  await client.query('UPDATE transactions SET reversals=$2,fulfillment_status=$3 WHERE id=$1',[sale.id,JSON.stringify(reversals),status]);
  return {number,status,reversals};
}

export async function recordRefund(client, number, body) {
  const {rows:[sale]}=await client.query('SELECT reversals FROM transactions WHERE invoice_number=$1 FOR UPDATE',[number]);
  if(!sale) fail('Nota tidak ditemukan.',404);
  const entry=sale.reversals.find(item=>item.id===body.reversalId);
  if(!entry || !entry.refundDue) fail('Tidak ada pengembalian uang untuk retur ini.',409);
  if(!entry.refunded) {entry.refunded=true;entry.refundedAt=new Date().toISOString();}
  await client.query('UPDATE transactions SET reversals=$2 WHERE invoice_number=$1',[number,JSON.stringify(sale.reversals)]);
  return {number,reversals:sale.reversals};
}
import { isDeepStrictEqual } from 'node:util';
