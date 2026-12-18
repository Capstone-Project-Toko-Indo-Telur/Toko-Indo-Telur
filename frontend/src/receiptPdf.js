import { jsPDF } from 'jspdf'

// Render the same receipt as the preview, including Unicode names and signature space.
// Each page is drawn separately so long orders cannot exceed canvas height limits.
export function createReceiptPdf(text, number) {
  const width = 580, margin = 30, lineHeight = 34
  const canvas = document.createElement('canvas')
  canvas.width = width
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Perangkat tidak dapat membuat PDF.')
  const font = '26px monospace'
  context.font = font
  const lines = []
  for (const original of text.split('\n')) {
    let line = ''
    for (const character of original) {
      if (line && context.measureText(line + character).width > width - margin * 2) {
        lines.push(line)
        line = ''
      }
      line += character
    }
    lines.push(line)
  }
  const perPage = 78
  let pdf
  for (let offset = 0; offset < lines.length; offset += perPage) {
    const pageLines = lines.slice(offset, offset + perPage)
    canvas.height = margin * 2 + pageLines.length * lineHeight
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, canvas.height)
    context.fillStyle = '#172121'
    context.font = font
    context.textBaseline = 'top'
    pageLines.forEach((line, index) => context.fillText(line, margin, margin + index * lineHeight))
    const height = Math.max(58, canvas.height / 10)
    if (!pdf) pdf = new jsPDF({ unit: 'mm', format: [58, height], compress: true })
    else pdf.addPage([58, height], 'portrait')
    pdf.addImage(canvas, 'PNG', 0, 0, 58, canvas.height / 10)
  }
  pdf.setProperties({ title: 'Nota ' + number, creator: 'Kasir Indo Telur' })
  return pdf.output('blob')
}
