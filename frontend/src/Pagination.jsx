import { useState } from 'react'

export function usePagination(entries, pageSize, filterKey = '') {
  const [selection, setSelection] = useState({ filterKey, page: 1 })
  const pageCount = Math.max(1, Math.ceil(entries.length / pageSize))
  const page = selection.filterKey === filterKey ? Math.min(selection.page, pageCount) : 1
  const offset = (page - 1) * pageSize

  if (selection.filterKey !== filterKey || selection.page !== page) {
    setSelection({ filterKey, page })
  }

  return {
    entries: entries.slice(offset, offset + pageSize),
    page,
    pageCount,
    first: offset + 1,
    last: Math.min(offset + pageSize, entries.length),
    total: entries.length,
    setPage: (next) => setSelection({ filterKey, page: Math.min(pageCount, Math.max(1, next)) }),
  }
}

export function Pagination({ pagination, label, listId }) {
  const { page, pageCount, first, last, total, setPage } = pagination
  if (pageCount <= 1) return null

  function goTo(next) {
    setPage(next)
    const list = document.getElementById(listId)
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: 'start' })
  }

  return (
    <nav className="nota-pagination" aria-label={'Halaman ' + label}>
      <span className="nota-pagination-range" role="status"><strong>{first}–{last}</strong> dari {total}</span>
      <div className="nota-pagination-actions">
        <button type="button" className="nota-pagination-prev" disabled={page === 1} onClick={() => goTo(page - 1)} aria-controls={listId}>Sebelumnya</button>
        <label className="nota-pagination-page">
          <span>Hal.</span>
          <select value={page} aria-label={'Pilih halaman ' + label} aria-controls={listId}
            onChange={(event) => goTo(Number(event.target.value))}>
            {Array.from({ length: pageCount }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
          </select>
          <span>/ {pageCount}</span>
        </label>
        <button type="button" className="nota-pagination-next" disabled={page === pageCount} onClick={() => goTo(page + 1)} aria-controls={listId}>Berikutnya</button>
      </div>
    </nav>
  )
}
