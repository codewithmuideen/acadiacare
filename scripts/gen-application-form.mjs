/**
 * Writes the job application form into careers/index.html from api/_lib/application-schema.js,
 * so the form and the server validation can never drift apart.
 *   node scripts/gen-application-form.mjs
 * Replaces everything between <!-- app-form:start --> and <!-- app-form:end -->.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SECTIONS, GDPR_TEXT } from '../api/_lib/application-schema.js'

const file = fileURLToPath(new URL('../careers/index.html', import.meta.url))
const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const sec = (id) => SECTIONS.find((s) => s.id === id)
const REQ = ' <span class="req">*</span>'

const STEPS = [
  { icon: 'user-round', tab: 'About You' },
  { icon: 'shield-check', tab: 'Declarations' },
  { icon: 'briefcase', tab: 'Work History' },
  { icon: 'heart-pulse', tab: 'Health' },
  { icon: 'calendar-days', tab: 'Availability' },
  { icon: 'file-check', tab: 'Consent' },
]

function control([key, label, o = {}]) {
  const id = `a-${key.replace(/_/g, '-')}`
  const req = o.req ? ' required' : ''
  const ml = o.max ? ` maxlength="${o.max}"` : ''
  const ph = o.ph ? ` placeholder="${esc(o.ph)}"` : ''
  const ac = o.ac ? ` autocomplete="${o.ac}"` : ''
  const lab = `${esc(label)}${o.req ? REQ : ''}`
  if (o.type === 'yn') {
    return `<div class="yn-row" role="radiogroup" aria-labelledby="${id}-q"${o.req ? ' data-req-group' : ''}><span class="yn-q" id="${id}-q">${lab}</span><div class="yn">${['Yes', 'No'].map((v, i) => `<label><input type="radio" name="${key}" value="${v}"${i === 0 ? req : ''}><span>${v}</span></label>`).join('')}</div></div>`
  }
  if (o.type === 'checks') {
    return `<fieldset class="fg chips"${o.req ? ' data-req-group' : ''}><legend>${lab}</legend><div class="chip-row">${o.opts.map((v) => `<label class="chip"><input type="checkbox" name="${key}" value="${esc(v)}"><span>${esc(v)}</span></label>`).join('')}</div></fieldset>`
  }
  let input
  if (o.type === 'select') input = `<select id="${id}" name="${key}"${req}><option value="">Please select...</option>${o.opts.map((v) => `<option>${esc(v)}</option>`).join('')}</select>`
  else if (o.type === 'textarea') input = `<textarea id="${id}" name="${key}" rows="${o.rows || 3}"${ml}${ph}${req}></textarea>`
  else if (o.type === 'month') input = `<input id="${id}" type="month" name="${key}"${req}>`
  else input = `<input id="${id}" type="${o.type || 'text'}" name="${key}"${req}${ac}${ml}${ph}${o.value ? ` value="${esc(o.value)}"` : ''}>`
  return `<div class="fg"><label for="${id}">${lab}</label>${input}</div>`
}

/** Lays fields out, pairing consecutive `half` fields into two-column rows. */
function fields(list) {
  const out = []
  for (let i = 0; i < list.length; i++) {
    const o = list[i][2] || {}
    const next = list[i + 1]
    if (o.half && next && next[2]?.half) { out.push(`<div class="fr">${control(list[i])}${control(next)}</div>`); i++ } else out.push(control(list[i]))
  }
  return out.join('\n            ')
}

const heading = (icon, text) => `<div class="fsec"><i data-lucide="${icon}"></i> ${esc(text)}</div>`
const sub = (text, note) => `<div class="fsub">${esc(text)}${note ? `<span>${esc(note)}</span>` : ''}</div>`
const nav = (first, last) => `<div class="fnav">${first ? '<span></span>' : '<button type="button" class="btn btn-outline" data-prev><i data-lucide="arrow-left"></i><span>Back</span></button>'}${last ? '<button type="submit" class="btn btn-pink btn-lg" id="appBtn"><span>Submit Application</span> <i data-lucide="send"></i></button>' : '<button type="button" class="btn btn-pink" data-next><span>Next</span> <i data-lucide="arrow-right"></i></button>'}</div>`
const page = (i, body) => `          <div class="fpage${i === 0 ? ' active' : ''}" data-step-page="${i}">
            ${body}
            ${nav(i === 0, i === STEPS.length - 1)}
          </div>`

function block(id, { removable } = {}) {
  const s = sec(id)
  const req = id === 'emp1' ? ['emp1_company', 'emp1_title'] : id === 'ref1' ? ['ref1_name', 'ref1_phone'] : []
  const list = s.fields.map(([k, l, o = {}]) => [k, l, { ...o, req: req.includes(k) ? 1 : o.req }])
  return `<div class="fblock" data-block="${id}"${removable ? ' hidden' : ''}>
            ${sub(s.heading, s.optional ? 'Optional' : '')}${removable ? `<button type="button" class="fblock-x" data-remove-block="${id}" aria-label="Remove ${esc(s.heading)}"><i data-lucide="x"></i></button>` : ''}
            ${fields(list)}
            </div>`
}

const steps = [
  // 0 About you
  `${heading('user-round', 'Tell us about yourself')}
            ${fields(sec('personal').fields)}
            ${sub('Emergency contact')}
            ${fields(sec('emergency').fields)}`,
  // 1 Declarations
  `${heading('shield-check', 'Right to work, DBS and declarations')}
            <p class="fhelp">Having a conviction will not necessarily stop you working with us. Please answer honestly: every answer is treated in confidence.</p>
            ${fields(sec('declarations').fields)}`,
  // 2 Work history
  `${heading('briefcase', 'Experience and employment history')}
            ${fields(sec('experience').fields)}
            <div class="fg fcheck fcheck-soft"><input type="checkbox" id="a-noemp" name="no_employment" value="Yes"><label for="a-noemp">I have no previous employment history</label></div>
            <div data-emp-wrap>
            ${block('emp1')}
            ${block('emp2', { removable: true })}
            ${block('emp3', { removable: true })}
            <button type="button" class="btn btn-outline btn-sm" data-add-block="emp"><i data-lucide="plus"></i><span>Add another employer</span></button>
            </div>
            ${heading('users-round', 'References')}
            <p class="fhelp">Please give two referees, ideally your most recent employers. If you have not worked before, a teacher or character referee is fine. We will not contact anyone without letting you know first.</p>
            ${block('ref1')}
            ${block('ref2')}`,
  // 3 Health
  `${heading('heart-pulse', 'Health questionnaire')}
            <p class="fhelp">${esc(sec('health').note)} Answering Yes does not mean you cannot work with us: it helps us support you and keep you and the people we care for safe.</p>
            <div class="yn-list">
            ${fields(sec('health').fields)}
            </div>
            ${sub('Fitness for work')}
            <div class="yn-list">
            ${fields(sec('workhealth').fields.filter(([, , o]) => o.type === 'yn'))}
            </div>
            ${fields(sec('workhealth').fields.filter(([, , o]) => o.type !== 'yn'))}`,
  // 4 Availability
  `${heading('calendar-days', 'Availability and preferences')}
            ${fields(sec('availability').fields)}`,
  // 5 Consent + documents
  `${heading('file-check', 'Documents, GDPR consent and declaration')}
            <div class="fr">
              <div class="fg"><label for="cvUp">Upload your CV <span class="fopt">(recommended)</span></label>
                <div class="file-up" data-drop><input type="file" id="cvUp" name="cv" accept=".pdf,.doc,.docx"><i data-lucide="file-text"></i><strong data-file-label>Click or drop your CV here</strong><p>PDF, DOC or DOCX up to 5MB</p></div>
              </div>
              <div class="fg"><label for="supUp">Supporting documents <span class="fopt">(optional, up to 4)</span></label>
                <div class="file-up" data-drop><input type="file" id="supUp" name="supporting" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" multiple><i data-lucide="paperclip"></i><strong data-file-label>Certificates, DBS, ID and so on</strong><p>PDF, Word, JPG or PNG, up to 5MB each</p></div>
              </div>
            </div>
            <div class="gdpr-box" id="gdprText"><div class="gdpr-h"><i data-lucide="lock-keyhole"></i> GDPR consent</div><p>${esc(GDPR_TEXT)}</p></div>
            ${fields(sec('consent').fields)}
            <div class="hp" aria-hidden="true"><label for="a-company">Company</label><input id="a-company" type="text" name="company" tabindex="-1" autocomplete="off"></div>
            <div class="fg fcheck gdpr-check">
              <input type="checkbox" id="appC" name="consent" value="Yes" required aria-describedby="gdprText">
              <label for="appC"><b>I have read and agree to the GDPR consent above</b>, I confirm the information in this application is true and complete, and I am happy for Acadia Care to process my details for recruitment as described in the <a href="/privacy-policy" target="_blank">Privacy Policy</a>. <span class="req">*</span></label>
            </div>`,
]

const html = `<!-- app-form:start -->
      <div class="form-box" data-reveal="zoom" data-noedit-zone>
        <div class="progress" id="formProg" role="tablist" aria-label="Application steps">
${STEPS.map((s, i) => `          <button type="button" class="pt${i === 0 ? ' active' : ''}" data-step="${i}" aria-label="Step ${i + 1}: ${s.tab}"><i data-lucide="${s.icon}"></i><span>${i + 1}. ${s.tab}</span></button>`).join('\n')}
        </div>
        <div class="pbar" aria-hidden="true"><span id="pbar"></span></div>
        <p class="pstep" id="pstep" aria-live="polite">Step 1 of ${STEPS.length}</p>
        <form id="appForm" novalidate>
${steps.map((b, i) => page(i, b)).join('\n')}
          <div class="form-alert" id="appAlert" role="status" aria-live="polite"></div>
        </form>
        <div class="success" id="appSuccess" tabindex="-1">
          <div class="suc-ic"><i data-lucide="check"></i></div>
          <h2>Application Received!</h2>
          <p>Thank you for applying to Acadia Care. We have emailed you a confirmation with a copy of your application, and someone from our team will be in touch within 2 working days. In the meantime feel free to call <a href="tel:+447949720932" data-link="tel" data-set="phone" data-noedit style="color:var(--pink)">07949 720 932</a>.</p>
          <div style="display:flex;gap:14px;justify-content:center;flex-wrap:wrap;margin-top:28px">
            <a href="/" class="btn btn-pink"><span>Back to Home</span> <i data-lucide="arrow-right"></i></a>
          </div>
        </div>
      </div>
      <!-- app-form:end -->`

const src = readFileSync(file, 'utf8')
const re = /<!-- app-form:start -->[\s\S]*?<!-- app-form:end -->/
if (!re.test(src)) throw new Error('careers/index.html is missing the app-form markers')
writeFileSync(file, src.replace(re, html))
console.log('careers/index.html: application form regenerated')
