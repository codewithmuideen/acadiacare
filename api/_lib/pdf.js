/**
 * Builds the "Application Form Submission" PDF attached to the office and applicant emails.
 * Layout follows Acadia's paper form: a From/To/Subject/Date header, then ruled rows with
 * the question in bold on the left and the answer on the right.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const PINK = rgb(0.875, 0.247, 0.714)
const PINK_PALE = rgb(0.992, 0.941, 0.98)
const DARK = rgb(0.13, 0.11, 0.15)
const LABEL = rgb(0.27, 0.25, 0.3)
const MUTED = rgb(0.45, 0.42, 0.48)
const RULE = rgb(0.78, 0.78, 0.8)
const RULE_SOFT = rgb(0.88, 0.88, 0.9)

// Standard PDF fonts only cover WinAnsi; replace anything else safely.
const safe = (s = '') => String(s)
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/\t/g, ' ')
  .replace(/[^\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '?')

function wrap(text, font, size, width) {
  const lines = []
  for (const para of safe(text).split(/\r?\n/)) {
    let line = ''
    for (const word of para.split(/ +/)) {
      const test = line ? `${line} ${word}` : word
      if (font.widthOfTextAtSize(test, size) <= width) line = test
      else {
        if (line) lines.push(line)
        let w = word
        while (font.widthOfTextAtSize(w, size) > width) { // very long words
          let i = w.length
          while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > width) i--
          lines.push(w.slice(0, i)); w = w.slice(i)
        }
        line = w
      }
    }
    lines.push(line)
  }
  return lines
}

/**
 * @param {object} o
 * @param {string} o.title     document title (PDF metadata)
 * @param {Array<[string,string]>} [o.meta]  header rows, e.g. [['From','Acadiacare Website'],...]
 * @param {Array<{heading:string, rows:Array<[string,string]>, note?:string}>} o.sections
 */
export async function applicationPdf({ title, subtitle, meta = [], sections }) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  doc.setTitle(safe(title)); doc.setAuthor('Acadia Care website'); doc.setCreator('acadiacare.co.uk'); doc.setSubject('Application Form Submission')
  const W = 595.28, H = 841.89, M = 50, CW = W - M * 2
  const LW = 168            // label column width
  const VX = M + LW + 14    // value column x
  const VW = W - M - VX     // value column width
  const SIZE = 9.6, LEAD = 12.6
  const pages = []
  let page, y

  const newPage = () => {
    page = doc.addPage([W, H])
    pages.push(page)
    page.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: PINK })
    page.drawText('Acadia Care', { x: M, y: H - 34, size: 13, font: bold, color: PINK })
    page.drawText('Acadia Support Services Ltd  |  Application Form Submission', { x: M + 84, y: H - 34, size: 8.5, font, color: MUTED })
    page.drawLine({ start: { x: M, y: H - 44 }, end: { x: W - M, y: H - 44 }, thickness: 0.6, color: RULE_SOFT })
    y = H - 66
  }
  const ensure = (h) => { if (y - h < M + 20) newPage() }

  newPage()
  // Title block
  page.drawText(safe(title), { x: M, y, size: 17, font: bold, color: DARK }); y -= 18
  if (subtitle) { page.drawText(safe(subtitle), { x: M, y, size: 9.5, font, color: MUTED }); y -= 18 }
  // Email-style header (From / To / Subject / Date), like the old form
  if (meta.length) {
    y -= 4
    for (const [k, v] of meta) {
      page.drawText(`${safe(k)}:`, { x: M, y, size: 8.6, font: bold, color: DARK })
      page.drawText(safe(v), { x: M + 64, y, size: 8.6, font, color: k === 'Subject' || k === 'Date' ? DARK : PINK })
      y -= 12
    }
    y -= 4
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 2.2, color: rgb(0.55, 0.55, 0.58) })
    y -= 4
  }

  for (const section of sections) {
    const rows = section.rows.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
    if (!rows.length) continue
    // Keep the heading on the same page as its first row.
    const [l0, v0] = rows[0]
    const first = Math.max(wrap(l0, bold, SIZE, LW).length, wrap(String(v0), font, SIZE, VW).length) * LEAD + 12
    ensure(44 + Math.min(first, H / 2))
    y -= 16
    page.drawRectangle({ x: M, y: y - 6, width: CW, height: 20, color: PINK_PALE })
    page.drawText(safe(section.heading).toUpperCase(), { x: M + 8, y, size: 9, font: bold, color: PINK })
    y -= 12
    if (section.note) {
      y -= 6
      page.drawText(safe(section.note), { x: M, y, size: 8.6, font, color: MUTED })
      y -= 4
    }
    for (const [label, value] of rows) {
      const lLines = wrap(label, bold, SIZE, LW)
      const vLines = wrap(String(value), font, SIZE, VW)
      const n = Math.max(lLines.length, vLines.length)
      const h = n * LEAD + 12
      if (h > H - 2 * M - 60) {
        // Extremely long answer: let it flow over pages, label first.
        ensure(LEAD * 3)
        y -= 9
        lLines.forEach((ln, i) => page.drawText(ln, { x: M, y: y - i * LEAD, size: SIZE, font: bold, color: LABEL }))
        for (const ln of vLines) {
          if (y < M + 24) { newPage(); y -= 9 }
          page.drawText(ln, { x: VX, y, size: SIZE, font, color: DARK }); y -= LEAD
        }
        y -= 4
      } else {
        ensure(h)
        y -= 9
        lLines.forEach((ln, i) => page.drawText(ln, { x: M, y: y - i * LEAD, size: SIZE, font: bold, color: LABEL }))
        vLines.forEach((ln, i) => page.drawText(ln, { x: VX, y: y - i * LEAD, size: SIZE, font, color: DARK }))
        y -= (n - 1) * LEAD + 7
      }
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: RULE })
    }
  }

  // Page numbers
  pages.forEach((p, i) => {
    const t = `Page ${i + 1} of ${pages.length}`
    p.drawText(t, { x: W - M - font.widthOfTextAtSize(t, 8), y: 26, size: 8, font, color: MUTED })
    p.drawText('Confidential: contains personal and health information. Handle under UK GDPR.', { x: M, y: 26, size: 8, font, color: MUTED })
  })
  return Buffer.from(await doc.save())
}
