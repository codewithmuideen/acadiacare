/**
 * Reviews section (home page).
 * - Reviews come from the Supabase `reviews` table (admins add them in Dashboard → Reviews).
 * - Optionally, the official homecare.co.uk review widget (Site settings → "homecare.co.uk widget code")
 *   is embedded underneath. Only scripts / iframes served from homecare.co.uk or carehome.co.uk are allowed.
 * If neither is available the section simply shows the score band and the links to homecare.co.uk.
 */
import { CMS_ENABLED } from './config.js'
import { restSelect, settings } from './cms.js'
import { escapeHtml } from './sanitize.js'

const STAR = '<svg class="ic ic-fill" viewBox="0 0 24 24" aria-hidden="true"><path d="M11.5 2.3a.6.6 0 0 1 1 0l2.7 5.5 6 .9a.6.6 0 0 1 .3 1l-4.4 4.3 1 6a.6.6 0 0 1-.8.6L12 17.8l-5.4 2.8a.6.6 0 0 1-.8-.6l1-6L2.4 9.7a.6.6 0 0 1 .3-1l6-.9z"/></svg>'
const QUOTE = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/></svg>'
const SHOW = 6
const CLAMP = 260

const initials = (name = '') => name.replace(/[^\p{L}\s-]/gu, '').split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '★'
const fmtDate = (d) => { try { return new Date(d).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) } catch { return '' } }

function card(r) {
  const stars = Math.max(1, Math.min(5, Number(r.stars) || 5))
  const body = String(r.body || '').trim()
  const long = body.length > CLAMP
  const short = long ? `${body.slice(0, body.lastIndexOf(' ', CLAMP) > 120 ? body.lastIndexOf(' ', CLAMP) : CLAMP).trim()}…` : body
  const who = [r.relation, r.location].filter(Boolean).join(', ')
  const meta = [r.review_date ? fmtDate(r.review_date) : '', r.source || ''].filter(Boolean).join(' · ')
  return `<figure class="tc-card${r.featured ? ' is-featured' : ''}">
    <div class="tc-q">${QUOTE}</div>
    <div class="tc-top"><div class="tc-stars" role="img" aria-label="${stars} out of 5 stars">${STAR.repeat(stars)}</div>${r.score != null && r.score !== '' ? `<span class="tc-score">${escapeHtml(Number(r.score).toFixed(1).replace(/\.0$/, ''))}<small>/10</small></span>` : ''}</div>
    ${r.title ? `<h4 class="tc-title">${escapeHtml(r.title)}</h4>` : ''}
    <blockquote class="tc-text" data-full="${escapeHtml(body)}">“${escapeHtml(short)}”</blockquote>
    ${long ? '<button type="button" class="tc-more" aria-expanded="false">Read full review</button>' : ''}
    <figcaption class="tc-auth"><div class="tc-av" aria-hidden="true">${escapeHtml(initials(r.author))}</div><div><div class="tc-name">${escapeHtml(r.author)}</div>${who ? `<div class="tc-role">${escapeHtml(who)}</div>` : ''}${meta ? `<div class="tc-meta">${escapeHtml(meta)}</div>` : ''}</div></figcaption>
  </figure>`
}

async function renderReviews(grid) {
  if (!CMS_ENABLED) return
  let rows = []
  try {
    rows = await restSelect('reviews', 'select=id,author,relation,location,title,body,score,stars,review_date,source,featured&published=eq.true&order=featured.desc,sort.asc,review_date.desc.nullslast,created_at.desc&limit=60')
  } catch (err) {
    console.warn('[reviews] not available yet (run supabase/migration-2026-12-reviews-application.sql)', err.message)
    return
  }
  if (!rows.length) return
  grid.innerHTML = rows.map(card).join('')
  grid.hidden = false
  const cards = [...grid.children]
  if (cards.length > SHOW) {
    cards.slice(SHOW).forEach((c) => { c.hidden = true })
    const more = document.createElement('div')
    more.className = 'tc tgrid-more'
    more.innerHTML = `<button type="button" class="btn btn-outline btn-sm"><span>Show ${cards.length - SHOW} more review${cards.length - SHOW === 1 ? '' : 's'}</span></button>`
    more.querySelector('button').addEventListener('click', () => { cards.forEach((c) => { c.hidden = false }); more.remove() })
    grid.after(more)
  }
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('.tc-more')
    if (!b) return
    const q = b.previousElementSibling
    const open = b.getAttribute('aria-expanded') !== 'true'
    if (!q.dataset.short) q.dataset.short = q.textContent
    q.textContent = open ? `“${q.dataset.full}”` : q.dataset.short
    b.setAttribute('aria-expanded', String(open))
    b.textContent = open ? 'Show less' : 'Read full review'
  })
}

/* ---------- official homecare.co.uk widget (optional) ---------- */
const WIDGET_HOST = /^https:\/\/([a-z0-9-]+\.)*(homecare\.co\.uk|carehome\.co\.uk)\//i
let widgetDone = false
function renderWidget(box) {
  const code = String(settings().reviewWidget || '').trim()
  if (widgetDone || !code) return
  const doc = new DOMParser().parseFromString(code, 'text/html')
  const nodes = [...doc.querySelectorAll('script[src], iframe[src], a[href], div[id], div[class]')]
  const safe = []
  for (const n of nodes) {
    const tag = n.tagName
    if (tag === 'SCRIPT' || tag === 'IFRAME') {
      if (!WIDGET_HOST.test(n.getAttribute('src'))) continue
      const el = document.createElement(tag.toLowerCase())
      el.src = n.getAttribute('src')
      if (tag === 'SCRIPT') { el.async = true; if (n.id) el.id = n.id } else {
        el.title = 'homecare.co.uk reviews'; el.loading = 'lazy'
        el.width = n.getAttribute('width') || '100%'; el.height = n.getAttribute('height') || '420'
        el.style.border = '0'; el.style.width = '100%'
      }
      safe.push(el)
    } else if (tag === 'A') {
      if (!WIDGET_HOST.test(n.getAttribute('href'))) continue
      const a = document.createElement('a'); a.href = n.getAttribute('href'); a.target = '_blank'; a.rel = 'noopener'; a.textContent = n.textContent
      safe.push(a)
    } else if (!n.closest('a')) {
      // placeholder container a widget script renders into
      const d = document.createElement('div'); if (n.id) d.id = n.id; if (n.className) d.className = n.className
      safe.push(d)
    }
  }
  if (!safe.some((n) => n.tagName === 'SCRIPT' || n.tagName === 'IFRAME')) { console.warn('[reviews] widget code ignored: only homecare.co.uk scripts or iframes are allowed'); return }
  widgetDone = true
  // Containers first, then scripts, so the script finds its placeholder.
  safe.sort((a, b) => (a.tagName === 'SCRIPT') - (b.tagName === 'SCRIPT')).forEach((n) => box.appendChild(n))
  box.hidden = false
}

export function initReviews() {
  const grid = document.querySelector('[data-reviews]')
  if (grid) renderReviews(grid)
  const box = document.querySelector('[data-hc-widget]')
  if (box) {
    const go = () => renderWidget(box)
    document.addEventListener('cms:applied', go)
    go()
  }
}
