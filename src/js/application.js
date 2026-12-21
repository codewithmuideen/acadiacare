/**
 * 6-step job application (built from api/_lib/application-schema.js by scripts/gen-application-form.mjs).
 * Files go straight from the browser to a PRIVATE Supabase Storage bucket
 * (anonymous visitors can upload but never read), then /api/application emails
 * the office a PDF of the full application with the CV and documents attached.
 * Answers are kept in sessionStorage while the visitor fills the form (cleared on submit or tab close).
 */
import { CMS_ENABLED, APPLICATION_BUCKET } from './config.js'
import { showAlert, clearAlert, validateFields, setBusy, postJson, fallbackContact } from './forms.js'
import { getClient, safeFileName, uuid } from './supabase.js'

const MAX = 5 * 1024 * 1024
const CV_EXT = /\.(pdf|docx?)$/i
const DOC_EXT = /\.(pdf|docx?|jpe?g|png)$/i
const DRAFT = 'acadia-application-draft'
const DECLARATIONS = ['unspent_convictions', 'spent_convictions', 'pending_prosecutions']

export function initApplication() {
  const form = document.getElementById('appForm')
  if (!form) return
  const pages = [...form.querySelectorAll('[data-step-page]')]
  const tabs = [...document.querySelectorAll('#formProg .pt')]
  const bar = document.getElementById('pbar')
  const stepLabel = document.getElementById('pstep')
  const alertEl = document.getElementById('appAlert')
  let step = 0
  let furthest = 0

  const go = (s) => {
    pages.forEach((p, i) => p.classList.toggle('active', i === s))
    tabs.forEach((t, i) => { t.classList.toggle('active', i === s); t.classList.toggle('done', i < s); t.setAttribute('aria-selected', String(i === s)) })
    if (bar) bar.style.width = `${((s + 1) / pages.length) * 100}%`
    if (stepLabel) stepLabel.textContent = `Step ${s + 1} of ${pages.length}: ${tabs[s]?.textContent.replace(/^\s*\d+\.\s*/, '').trim() || ''}`
    step = s
    furthest = Math.max(furthest, s)
    clearAlert(alertEl)
    const box = form.closest('.form-box')
    if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  /* ---------- validation ---------- */
  const visible = (f) => !f.closest('[hidden]')
  const groupOk = (g) => [...g.querySelectorAll('input')].some((i) => i.checked)
  const anyYes = (names) => names.some((n) => form.querySelector(`input[name="${n}"][value="Yes"]`)?.checked)

  const validStep = (s) => {
    const page = pages[s]
    // Radio / checkbox groups first, so the first problem gets focus in page order.
    const groups = [...page.querySelectorAll('[data-req-group]')].filter(visible)
    let firstBadGroup = null
    groups.forEach((g) => { const ok = groupOk(g); g.classList.toggle('invalid', !ok); if (!ok && !firstBadGroup) firstBadGroup = g })
    const singles = [...page.querySelectorAll('input:not([type=radio]):not([type=checkbox]),select,textarea,input[type=checkbox][required]')].filter((f) => visible(f) && f.name !== 'company')
    const ok = validateFields(singles)
    if (firstBadGroup) {
      firstBadGroup.scrollIntoView({ behavior: 'smooth', block: 'center' })
      firstBadGroup.querySelector('input')?.focus({ preventScroll: true })
    }
    if (!ok || firstBadGroup) { showAlert(alertEl, 'Please answer all the questions marked <span class="req">*</span>. The ones still needed are highlighted.'); return false }
    // "Please give details" becomes required when any related answer is Yes.
    const needDetail = (names, field, msg) => {
      const el = page.querySelector(`[name="${field}"]`)
      if (!el || !anyYes(names) || el.value.trim()) return true
      el.classList.add('invalid'); el.focus()
      showAlert(alertEl, msg)
      return false
    }
    if (!needDetail(DECLARATIONS, 'convictions_detail', 'You answered Yes to a declaration question: please give brief details.')) return false
    if (!needDetail(healthYesNames(), 'health_detail', 'You answered Yes to a health question: please give brief details so we can support you.')) return false
    if (s === pages.length - 1) {
      const sig = form.querySelector('[name="signature"]')
      const full = `${form.first_name.value} ${form.last_name.value}`.trim()
      if (sig && sig.value.trim().length < 3) { sig.classList.add('invalid'); sig.focus(); showAlert(alertEl, `Please type your full name${full ? ` (${full})` : ''} as your signature.`); return false }
    }
    return true
  }
  const healthYesNames = () => [...form.querySelectorAll('[data-step-page="3"] .yn-row input[value="Yes"]')]
    .map((i) => i.name).filter((n) => !['medical_exam', 'inform_medical', 'night_check'].includes(n))

  form.addEventListener('click', (e) => {
    if (e.target.closest('[data-next]')) { if (validStep(step)) go(step + 1) }
    if (e.target.closest('[data-prev]')) go(step - 1)
  })
  tabs.forEach((t, i) => t.addEventListener('click', () => {
    if (i <= furthest) go(i)
    else if (i === step + 1 && validStep(step)) go(i)
  }))
  form.addEventListener('input', (e) => {
    const f = e.target
    f.classList.remove('invalid')
    f.closest('[data-req-group]')?.classList.remove('invalid')
    saveDraft()
  })
  form.addEventListener('change', saveDraft)

  /* ---------- employment blocks ---------- */
  const empWrap = form.querySelector('[data-emp-wrap]')
  const noEmp = form.querySelector('[name="no_employment"]')
  const empReq = ['emp1_company', 'emp1_title'].map((n) => form.querySelector(`[name="${n}"]`))
  const addBtn = form.querySelector('[data-add-block="emp"]')
  const syncAdd = () => { if (addBtn) addBtn.hidden = !form.querySelector('[data-block^="emp"][hidden]') }
  const syncNoEmp = () => {
    const none = !!noEmp?.checked
    if (empWrap) empWrap.hidden = none
    empReq.forEach((f) => { if (f) f.required = !none })
  }
  noEmp?.addEventListener('change', syncNoEmp)
  addBtn?.addEventListener('click', () => {
    const next = form.querySelector('[data-block^="emp"][hidden]')
    if (next) { next.hidden = false; next.querySelector('input')?.focus() }
    syncAdd(); saveDraft()
  })
  form.querySelectorAll('[data-remove-block]').forEach((b) => b.addEventListener('click', () => {
    const blk = form.querySelector(`[data-block="${b.dataset.removeBlock}"]`)
    blk.hidden = true
    blk.querySelectorAll('input,textarea,select').forEach((f) => { f.value = ''; f.classList.remove('invalid') })
    syncAdd(); saveDraft()
  }))

  /* ---------- file pickers ---------- */
  form.querySelectorAll('[data-drop]').forEach((zone) => {
    const input = zone.querySelector('input[type=file]')
    const label = zone.querySelector('[data-file-label]')
    const def = label.textContent
    input.addEventListener('change', () => {
      const names = [...input.files].map((f) => f.name)
      label.textContent = names.length ? names.join(', ') : def
      zone.classList.toggle('has-file', names.length > 0)
      zone.classList.remove('invalid')
    })
    ;['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, () => zone.classList.add('drag')))
    ;['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, () => zone.classList.remove('drag')))
  })

  /* ---------- vacancy list → preselect role ---------- */
  document.querySelectorAll('[data-role]').forEach((row) => row.addEventListener('click', (e) => {
    if (document.documentElement.classList.contains('cms-editing')) return
    e.preventDefault()
    const sel = form.querySelector('select[name="role"]')
    const opt = [...sel.options].find((o) => o.value === row.dataset.role || o.textContent === row.dataset.role)
    if (opt) { sel.value = opt.value; sel.classList.remove('invalid'); saveDraft() }
    go(0)
    document.getElementById('apply').scrollIntoView({ behavior: 'smooth', block: 'start' })
    history.replaceState(null, '', '#apply')
    setTimeout(() => form.querySelector('select[name="title"]')?.focus({ preventScroll: true }), 700)
  }))

  /* ---------- draft (sessionStorage) ---------- */
  function collect() {
    const out = {}
    for (const f of form.elements) {
      if (!f.name || f.type === 'file' || f.name === 'company') continue
      if (f.type === 'radio') { if (f.checked) out[f.name] = f.value; continue }
      if (f.type === 'checkbox') {
        const group = form.querySelectorAll(`input[type=checkbox][name="${f.name}"]`)
        if (group.length > 1) { if (!out[f.name]) out[f.name] = [...group].filter((c) => c.checked).map((c) => c.value) } else out[f.name] = f.checked ? (f.value || 'Yes') : ''
        continue
      }
      out[f.name] = f.value.trim()
    }
    return out
  }
  function saveDraft() {
    try {
      const d = collect(); delete d.consent
      d._open = [...form.querySelectorAll('[data-block^="emp"]')].filter((b) => !b.hidden).map((b) => b.dataset.block)
      sessionStorage.setItem(DRAFT, JSON.stringify(d))
    } catch { /* storage unavailable */ }
  }
  function loadDraft() {
    let d
    try { d = JSON.parse(sessionStorage.getItem(DRAFT) || 'null') } catch { d = null }
    if (!d) return
    for (const [k, v] of Object.entries(d)) {
      if (k === '_open') continue
      const els = form.querySelectorAll(`[name="${k}"]`)
      els.forEach((f) => {
        if (f.type === 'radio') f.checked = f.value === v
        else if (f.type === 'checkbox') f.checked = Array.isArray(v) ? v.includes(f.value) : !!v
        else f.value = v
      })
    }
    ;(d._open || []).forEach((id) => { const b = form.querySelector(`[data-block="${id}"]`); if (b) b.hidden = false })
  }
  loadDraft(); syncNoEmp(); syncAdd()

  /* ---------- submit ---------- */
  const success = document.getElementById('appSuccess')
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    clearAlert(alertEl)
    // Re-check every step, jumping to the first one with a problem.
    for (let s = 0; s < pages.length; s++) { if (s !== step) go(s); if (!validStep(s)) return }
    const consent = form.querySelector('#appC')
    if (!consent.checked) { consent.closest('.fcheck').classList.add('invalid'); return showAlert(alertEl, 'Please tick the GDPR consent box to submit your application.') }

    const cv = form.querySelector('#cvUp').files[0]
    const supporting = [...form.querySelector('#supUp').files]
    if (cv && !CV_EXT.test(cv.name)) return showAlert(alertEl, 'Please upload your CV as a PDF, DOC or DOCX file.')
    if (cv && cv.size > MAX) return showAlert(alertEl, 'Your CV is larger than 5MB. Please upload a smaller file.')
    if (supporting.length > 4) return showAlert(alertEl, 'Please upload no more than 4 supporting documents.')
    const bad = supporting.find((f) => f.size > MAX || !DOC_EXT.test(f.name))
    if (bad) return showAlert(alertEl, `"${bad.name}" must be a PDF, Word, JPG or PNG file under 5MB.`)

    const btn = document.getElementById('appBtn')
    const fields = collect()
    fields.consent = true
    fields.company = form.querySelector('[name="company"]').value
    const files = [...(cv ? [{ file: cv, kind: 'cv' }] : []), ...supporting.map((file) => ({ file, kind: 'supporting' }))]
    setBusy(btn, true, files.length ? 'Uploading documents...' : 'Submitting...')

    try {
      let uploaded = []
      if (files.length && CMS_ENABLED) {
        const sb = await getClient()
        const folder = `incoming/${uuid()}`
        uploaded = await Promise.all(files.map(async ({ file, kind }, i) => {
          const path = `${folder}/${i}-${safeFileName(file.name)}`
          const { error } = await sb.storage.from(APPLICATION_BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false })
          if (error) throw error
          return { path, name: file.name, type: file.type, size: file.size, kind }
        }))
      } else if (files.length) {
        // No storage configured: send files inline (small files only).
        const total = files.reduce((n, f) => n + f.file.size, 0)
        if (total > 3 * 1024 * 1024) throw new Error('Files too large for inline upload.')
        uploaded = await Promise.all(files.map(async ({ file, kind }) => ({ name: file.name, type: file.type, size: file.size, kind, base64: await toBase64(file) })))
      }
      setBusy(btn, false); setBusy(btn, true, 'Submitting...')
      await postJson('/api/application', { ...fields, files: uploaded, page: location.pathname })
      try { sessionStorage.removeItem(DRAFT) } catch { /* ignore */ }
      form.hidden = true
      document.getElementById('formProg').hidden = true
      document.querySelector('.pbar').hidden = true
      if (stepLabel) stepLabel.hidden = true
      success.classList.add('show')
      success.focus()
      success.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } catch (err) {
      console.error(err)
      const detail = err?.message && /^Please check/.test(err.message) ? `${err.message} ` : ''
      showAlert(alertEl, `${detail}Sorry, we could not submit your application just now. Your answers are still here: please try again in a moment, or ${fallbackContact().replace(/^Please /, '')}`)
    } finally {
      setBusy(btn, false)
    }
  })
  form.querySelector('#appC')?.addEventListener('change', (e) => e.target.closest('.fcheck').classList.remove('invalid'))
}

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1])
    r.onerror = reject
    r.readAsDataURL(file)
  })
}
