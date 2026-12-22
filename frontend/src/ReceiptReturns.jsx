import { useRef, useState } from 'react'
const money = value => new Intl.NumberFormat('id-ID', {style:'currency',currency:'IDR'}).format(value)
export const remainingBill = receipt => Math.max(0, Math.round((receipt.total - (receipt.reversals || []).reduce((sum, entry) => sum + entry.value, 0)) * 100) / 100)

function ReturnDialog({ receipt, type, save, close, busy }) {
  const [error, setError] = useState('')
  const [actionId] = useState(() => crypto.randomUUID())
  const submitting = useRef(false)
  const previous = receipt.reversals || []
  const lines = receipt.lines.map(line => ({...line, remaining: Math.max(0, Math.round((line.quantity - previous.flatMap(entry => entry.lines).filter(item => item.key === line.key).reduce((sum,item)=>sum+item.quantity,0))*1000)/1000)})).filter(line=>line.remaining>0)
  async function submit(event) {
    event.preventDefault(); if(busy || submitting.current) return
    setError('');const form=new FormData(event.currentTarget)
    const selected=lines.map(line=>({key:line.key,quantity:type==='cancel'?line.remaining:Number(form.get('qty:'+line.key)),restock:receipt.status==='draft'?0:Number(form.get('stock:'+line.key))})).filter(line=>line.quantity>0 || line.restock>0)
    if(!selected.length || selected.some(line=>line.restock>line.quantity || line.quantity>lines.find(item=>item.key===line.key).remaining)) {
      setError('Periksa jumlah: retur tidak boleh melebihi barang yang tersisa, dan stok masuk tidak boleh melebihi jumlah retur.');return
    }
    submitting.current=true
    try { if(await save({actionId,type,reason:form.get('reason').trim(),lines:selected})) close() }
    finally {submitting.current=false}
  }
  return <dialog className="nota-customer-dialog" aria-labelledby="return-title" ref={element=>{if(element&&!element.open)element.showModal()}}
    onCancel={event=>{event.preventDefault();if(!busy)close()}}><form onSubmit={submit}>
    <header><h2 id="return-title">{type==='cancel'?'Batalkan nota':'Retur barang'}</h2><button type="button" disabled={busy} aria-label="Tutup" onClick={close}>×</button></header>
    <div className="nota-customer-fields"><p>Nota {receipt.number} · {receipt.customer.name}</p>
      <p>{type==='cancel'?'Seluruh nota akan dibatalkan.':'Pilih jumlah barang yang benar-benar dikembalikan.'} Nota asli dan alasannya tetap tersimpan.</p>
      {receipt.status==='draft'?<p>Draft belum mengurangi stok; pembatalan tidak menambah stok.</p>:<p>Isi stok masuk hanya untuk barang layak jual yang sudah diterima kembali. Barang rusak tidak masuk stok jual.</p>}
      {lines.map(line=><fieldset key={line.key} disabled={busy} style={{border:'1px solid #dbe3df',borderRadius:12,padding:12}}><legend>{line.name} — tersisa {line.remaining} {line.unit}</legend>
        {type==='return'&&<label>Jumlah retur<input name={'qty:'+line.key} type="number" defaultValue="0" min="0" max={line.remaining} step="0.001" required /></label>}
        {receipt.status!=='draft'&&<label>Jumlah layak jual masuk stok<input name={'stock:'+line.key} type="number" defaultValue={type==='cancel'?line.remaining:0} min="0" max={line.remaining} step="0.001" required /></label>}
      </fieldset>)}
      <label>Alasan<textarea name="reason" required maxLength={500} /></label>
      {receipt.paymentStatus==='paid'&&<p>Nilai barang dihitung memakai harga pada nota. Uang belum dianggap dikembalikan sampai kamu mengonfirmasinya setelah sinkronisasi.</p>}
      <p>Jika offline, permintaan disimpan dahulu. Stok dan refund diperbarui setelah server menyetujuinya.</p>
      {error&&<p role="alert">{error}</p>}
    </div><footer><button type="button" disabled={busy} onClick={close}>Batal</button><button className="nota-primary" disabled={busy} type="submit">{busy?'Menyimpan…':type==='cancel'?'Konfirmasi pembatalan':'Simpan retur'}</button></footer>
  </form></dialog>
}

export default function ReceiptReturns({receipt,save,refund,busy}) {
  const [type,setType]=useState('')
  const eligible=!receipt.local&&!receipt.pending&&!receipt.failed&&receipt.paymentStatus!=='partial'
  return <section className="nota-detail-status" aria-label="Pembatalan dan retur"><h2>Pembatalan dan retur</h2>
    {(receipt.reversals||[]).map(entry=><div key={entry.id} style={{padding:'12px 0',borderBottom:'1px solid #dbe3df'}}>
      <strong>{entry.type==='cancel'?'Pembatalan':'Retur'} · {money(entry.value)}</strong><p>{entry.reason}</p>
      <p>{new Date(entry.createdAt).toLocaleString('id-ID')} · {entry.lines.map(line=>{const item=receipt.lines.find(item=>item.key===line.key);return `${item?.name||line.key}: ${line.quantity} ${item?.unit||''}, masuk stok ${line.restock}`}).join('; ')}</p>
      {entry.refundDue>0&&<p>{entry.refunded?'Uang sudah dikembalikan':'Uang perlu dikembalikan'}: {money(entry.refundDue)}</p>}
      {entry.refundDue>0&&!entry.refunded&&<button disabled={busy||!eligible} onClick={()=>refund(entry)}>Catat pengembalian uang</button>}
    </div>)}
    {['draft','ready'].includes(receipt.status)&&<button disabled={busy||!eligible} onClick={()=>setType('cancel')}>Batalkan nota</button>}
    {receipt.status==='delivered'&&receipt.lines.some(line=>line.quantity>(receipt.reversals||[]).flatMap(entry=>entry.lines).filter(item=>item.key===line.key).reduce((sum,item)=>sum+item.quantity,0))&&<button disabled={busy||!eligible} onClick={()=>setType('return')}>Retur barang</button>}
    {!eligible&&receipt.status!=='cancelled'&&<p>Selesaikan sinkronisasi nota terlebih dahulu. Nota dengan pembayaran sebagian memerlukan rekonsiliasi.</p>}
    {type&&<ReturnDialog receipt={receipt} type={type} close={()=>setType('')} busy={busy} save={save} />}
  </section>
}
