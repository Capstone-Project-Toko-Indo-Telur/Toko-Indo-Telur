import { useRef, useState } from 'react'
const money = value => new Intl.NumberFormat('id-ID', {style:'currency',currency:'IDR'}).format(value)
export const remainingBill = receipt => Math.max(0, Math.round((receipt.total - (receipt.reversals || []).reduce((sum, entry) => sum + entry.value, 0)) * 100) / 100)

function ReturnDialog({ receipt, type, save, close, busy }) {
  const [actionId] = useState(() => crypto.randomUUID())
  const submitting = useRef(false)
  const previous = receipt.reversals || []
  const lines = receipt.lines.map(line => ({...line, remaining: Math.max(0, Math.round((line.quantity - previous.flatMap(entry => entry.lines).filter(item => item.key === line.key).reduce((sum,item)=>sum+item.quantity,0))*1000)/1000)})).filter(line=>line.remaining>0)
  async function submit(event) {
    event.preventDefault(); if(busy || submitting.current) return
    const form=new FormData(event.currentTarget)
    const selected=lines.map(line=>({key:line.key,quantity:line.remaining,restock:receipt.status==='draft'?0:line.remaining}))
    if(!selected.length) return
    submitting.current=true
    try { if(await save({actionId,type,reason:form.get('reason').trim(),lines:selected})) close() }
    finally {submitting.current=false}
  }
  return <dialog className="nota-customer-dialog" aria-labelledby="return-title" ref={element=>{if(element&&!element.open)element.showModal()}}
    onCancel={event=>{event.preventDefault();if(!busy)close()}}><form onSubmit={submit}>
    <header><h2 id="return-title">{type==='cancel'?'Batalkan nota':'Retur seluruh barang'}</h2><button type="button" disabled={busy} aria-label="Tutup" onClick={close}>×</button></header>
    <div className="nota-customer-fields"><p>Nota {receipt.number} · {receipt.customer.name}</p>
      <p>{type==='cancel'?'Seluruh nota akan dibatalkan.':'Seluruh barang yang belum diretur akan dikembalikan.'}</p>
      <p>{receipt.status==='draft'?'Stok tidak berubah karena nota masih draft.':'Seluruh barang dikembalikan ke stok secara otomatis.'}</p>
      <label>Alasan (opsional)<textarea name="reason" maxLength={500} placeholder="Boleh dikosongkan" /></label>
      <p>{receipt.paymentStatus==='paid'?'Nilai pengembalian langsung dicatat sebagai pengeluaran di catatan keuangan. Aplikasi tidak mentransfer uang.':'Tagihan berkurang otomatis. Tidak ada pengeluaran uang karena nota belum dibayar.'}</p>
      <p>Jika offline, perubahan diproses setelah sinkronisasi berhasil.</p>
    </div><footer><button type="button" disabled={busy} onClick={close}>Kembali</button><button className="nota-primary" disabled={busy} type="submit">{busy?'Menyimpan…':type==='cancel'?'Ya, batalkan nota':'Ya, retur seluruh barang'}</button></footer>
  </form></dialog>
}

export default function ReceiptReturns({receipt,save,refund,busy}) {
  const [type,setType]=useState('')
  const eligible=!receipt.local&&!receipt.pending&&!receipt.failed&&receipt.paymentStatus!=='partial'
  return <section className="nota-detail-status" aria-label="Pembatalan dan retur"><h2>Pembatalan dan retur</h2>
    {(receipt.reversals||[]).map(entry=><div key={entry.id} style={{padding:'12px 0',borderBottom:'1px solid #dbe3df'}}>
      <strong>{entry.type==='cancel'?'Pembatalan':'Retur'} · {money(entry.value)}</strong>{entry.reason&&<p>{entry.reason}</p>}
      <p>{new Date(entry.createdAt).toLocaleString('id-ID')} · {entry.lines.map(line=>{const item=receipt.lines.find(item=>item.key===line.key);return `${item?.name||line.key}: ${line.quantity} ${item?.unit||''}, masuk stok ${line.restock}`}).join('; ')}</p>
      {entry.refundDue>0&&<p>{entry.refunded?'Pengurangan keuangan tercatat':'Pengembalian uang belum tercatat'}: {money(entry.refundDue)}</p>}
      {entry.refundDue>0&&!entry.refunded&&<button disabled={busy||!eligible} onClick={()=>refund(entry)}>Catat pengembalian uang</button>}
    </div>)}
    {['draft','ready'].includes(receipt.status)&&<button disabled={busy||!eligible} onClick={()=>setType('cancel')}>Batalkan nota</button>}
    {receipt.status==='delivered'&&receipt.lines.some(line=>line.quantity>(receipt.reversals||[]).flatMap(entry=>entry.lines).filter(item=>item.key===line.key).reduce((sum,item)=>sum+item.quantity,0))&&<button disabled={busy||!eligible} onClick={()=>setType('return')}>Retur seluruh barang</button>}
    {!eligible&&receipt.status!=='cancelled'&&<p>Selesaikan sinkronisasi nota terlebih dahulu. Nota dengan pembayaran sebagian memerlukan rekonsiliasi.</p>}
    {type&&<ReturnDialog receipt={receipt} type={type} close={()=>setType('')} busy={busy} save={save} />}
  </section>
}
