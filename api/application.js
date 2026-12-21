/**
 * POST /api/application — job applications.
 * 1. validates every answer against api/_lib/application-schema.js
 * 2. fetches the uploaded CV/documents from PRIVATE Supabase Storage
 * 3. builds the "Application Form Submission" PDF
 * 4. saves the application row (core columns + all answers in `details`)
 * 5. emails care@ with the PDF + CV + documents attached (reply-to = applicant)
 * 6. emails the applicant a confirmation with a copy of their application PDF.
 */
import { json, readJson, rateLimited, str, isEmail, isPhone, esc } from './_lib/http.js'
import { sendEmail, emailConfigured } from './_lib/resend.js'
import { insert, update, download, move, dbConfigured } from './_lib/supabase.js'
import { applicationPdf } from './_lib/pdf.js'
import { layout, p, fieldsTable, textVersion, button } from './_lib/templates.js'
import { SECTIONS, FIELDS, GDPR_TEXT } from './_lib/application-schema.js'

export const config = { maxDuration: 30 }

const BUCKET = 'applications'
const MAX_FILE = 5 * 1024 * 1024
const OK_EXT = /\.(pdf|docx?|jpe?g|png)$/i
const DECLARATIONS = ['unspent_convictions', 'spent_convictions', 'pending_prosecutions']
const NOT_HEALTH_PROBLEM = ['medical_exam', 'inform_medical', 'night_check']

export default async function handler(req, res) {
  const body = await readJson(req, res, 5_000_000)
  if (!body) return
  if (body.company) return json(res, 200, { ok: true }) // honeypot
  if (rateLimited(req, 5)) return json(res, 429, { ok: false, error: 'Too many submissions. Please try again later or call us.' })

  // ---- read + validate every field from the schema ----
  const f = {}
  const missing = []
  const noEmployment = body.no_employment === 'Yes' || body.no_employment === true
  for (const fd of FIELDS) {
    let v = body[fd.key]
    if (fd.type === 'checks') {
      const list = (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => str(x, 30)).filter((x) => fd.opts.includes(x))
      v = list.join(', ')
    } else v = str(v, fd.max || 500)
    if (fd.type === 'yn' && v && v !== 'Yes' && v !== 'No') v = ''
    if (fd.type === 'select' && v && !fd.opts.includes(v)) v = ''
    f[fd.key] = v
    const req = fd.req || (!noEmployment && ['emp1_company', 'emp1_title'].includes(fd.key)) || ['ref1_name', 'ref1_phone'].includes(fd.key)
    if (req && !v) missing.push(fd.label)
  }
  f.email = f.email.toLowerCase()
  f.postcode = f.postcode.toUpperCase()
  if (f.email && !isEmail(f.email)) missing.push('Email (not a valid address)')
  if (f.phone && !isPhone(f.phone)) missing.push('Phone (not a valid number)')
  if (f.emergency_phone && !isPhone(f.emergency_phone)) missing.push('Emergency contact telephone (not a valid number)')
  if (DECLARATIONS.some((k) => f[k] === 'Yes') && !f.convictions_detail) missing.push('Details of convictions or prosecutions')
  const healthYes = FIELDS.filter((x) => (x.section === 'health' || x.section === 'workhealth') && x.type === 'yn' && !NOT_HEALTH_PROBLEM.includes(x.key) && f[x.key] === 'Yes')
  if (healthYes.length && !f.health_detail) missing.push('Details of health answers')
  if (body.consent !== true && body.consent !== 'Yes') missing.push('GDPR consent')
  if (missing.length) return json(res, 400, { ok: false, error: `Please check: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ' and more' : ''}.` })

  // ---- attachments (from storage, or inline base64 fallback) ----
  const files = Array.isArray(body.files) ? body.files.slice(0, 5) : []
  const attachments = []
  const stored = []
  try {
    for (const file of files) {
      const name = str(file.name, 120).replace(/[\\/]/g, '_') || 'document'
      if (!OK_EXT.test(name)) throw new Error(`Unsupported file type: ${name}`)
      let buf
      if (file.path) {
        const path = str(file.path, 300)
        if (!/^incoming\/[\w-]+\/[\w.-]+$/.test(path)) throw new Error('Invalid file path')
        buf = await download(BUCKET, path)
        stored.push({ path, name, type: str(file.type, 100), size: buf.length, kind: file.kind === 'cv' ? 'cv' : 'supporting' })
      } else if (file.base64) {
        buf = Buffer.from(String(file.base64), 'base64')
      } else continue
      if (buf.length > MAX_FILE) throw new Error(`${name} is larger than 5MB`)
      attachments.push({ filename: `${file.kind === 'cv' ? 'CV' : 'Document'} - ${name}`, content: buf.toString('base64') })
    }
  } catch (err) {
    console.error('[application] files', err.message)
    return json(res, 400, { ok: false, error: 'We could not read your uploaded documents. Please try again.' })
  }

  // ---- PDF ----
  const full = `${f.first_name} ${f.last_name}`
  const now = new Date()
  const received = now.toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'long', timeStyle: 'short' })
  const address = [f.address, f.address2, [f.city, f.county].filter(Boolean).join(', '), f.postcode, f.country].filter(Boolean).join('\n')
  const rowsFor = (id) => SECTIONS.find((s) => s.id === id).fields.map(([k, label]) => [label, f[k]])
  const sections = [
    { heading: 'Personal details', rows: [['Title', f.title], ['Surname', f.last_name], ['Forename', f.first_name], ['Address', address], ['Email', f.email], ['Phone', f.phone], ['Role applying for', f.role]] },
    { heading: 'Emergency contact', rows: rowsFor('emergency') },
    { heading: 'Right to work, DBS and declarations', rows: rowsFor('declarations') },
    { heading: 'Experience and qualifications', rows: rowsFor('experience') },
    ...(noEmployment ? [{ heading: 'Employment history', rows: [['Employment history', 'No previous employment history']] }] : ['emp1', 'emp2', 'emp3'].map((id) => ({ heading: SECTIONS.find((s) => s.id === id).heading, rows: rowsFor(id) }))),
    { heading: 'Reference 1', rows: rowsFor('ref1') },
    { heading: 'Reference 2', rows: rowsFor('ref2') },
    { heading: 'Health questionnaire', note: 'Have you ever suffered from any of the following?', rows: rowsFor('health') },
    { heading: 'Fitness for work', rows: rowsFor('workhealth') },
    { heading: 'Availability and preferences', rows: rowsFor('availability') },
    { heading: 'Documents', rows: files.length ? files.map((x, i) => [x.kind === 'cv' ? 'CV' : `Document ${i}`, str(x.name, 120)]) : [['Documents', 'None uploaded']] },
    { heading: 'GDPR consent and declaration', rows: [['GDPR consent', GDPR_TEXT], ['Consent given', 'Yes, ticked by the applicant'], ['Signed (typed name)', f.signature], ['Date', received]] },
  ]
  const pdf = await applicationPdf({
    title: `Job application: ${full}`,
    subtitle: `${f.role}  |  received ${received}`,
    meta: [['From', 'Acadiacare Website'], ['To', 'Acadia Support Services'], ['Subject', 'Application Form Submission'], ['Date', received]],
    sections,
  })
  const pdfName = `Application Form Submission - ${full.replace(/[^\w\s-]/g, '')} - ${now.toISOString().slice(0, 10)}.pdf`

  // ---- save to Supabase (files grouped under the application id) ----
  let appId = null
  if (dbConfigured()) {
    const core = {
      first_name: f.first_name, last_name: f.last_name, email: f.email, phone: f.phone,
      address: [f.address, f.address2].filter(Boolean).join(', '), city: f.city, postcode: f.postcode, role: f.role,
      right_to_work: f.right_to_work, driving_licence: f.driving_licence, vehicle: f.transport === 'Own car' ? 'Yes' : 'No', dbs: f.dbs,
      experience_level: f.experience_level, qualifications: f.qualifications,
      start_date: f.start_date, work_pattern: f.looking_for, employment_type: f.looking_for, cover_note: f.cover_note,
      files: stored, status: 'new',
    }
    const details = { ...f, no_employment: noEmployment ? 'Yes' : '', consent: 'Yes', consent_at: now.toISOString() }
    try {
      let row
      try { row = await insert('applications', { ...core, details }) } catch (err) {
        // Database not migrated yet (no `details` column): save the core fields so nothing is lost.
        if (!/details/.test(err.message)) throw err
        console.warn('[application] run supabase/schema.sql to add applications.details')
        row = await insert('applications', { ...core, experience_detail: JSON.stringify(details).slice(0, 60000) })
      }
      appId = row?.id
      if (appId && stored.length) {
        const moved = []
        for (const s of stored) {
          const dest = `${appId}/${s.path.split('/').pop()}`
          try { await move(BUCKET, s.path, dest); moved.push({ ...s, path: dest }) } catch { moved.push(s) }
        }
        await update('applications', { id: appId }, { files: moved })
      }
    } catch (err) { console.error('[application] db', err.message) }
  }

  // ---- emails ----
  const admin = process.env.ADMIN_EMAIL || 'care@acadiacare.co.uk'
  const summary = [
    ['Name', `${f.title} ${full}`], ['Role applied for', f.role], ['Email', f.email], ['Phone', f.phone],
    ['Town / Postcode', `${f.city}, ${f.postcode}`], ['Right to work', f.right_to_work], ['DBS', f.dbs],
    ['Experience', f.experience_level], ['Looking for', f.looking_for], ['Can start', f.start_date],
    ['Declarations', DECLARATIONS.some((k) => f[k] === 'Yes') ? 'Yes answer given: see PDF' : 'All No'],
    ['Health', healthYes.length ? `${healthYes.length} Yes answer(s): see PDF` : 'No health issues declared'],
    ['Documents', files.length ? `${files.length} attached` : 'None uploaded'],
  ]
  let adminSent = false
  if (emailConfigured()) {
    try {
      await sendEmail({
        to: admin,
        replyTo: f.email,
        subject: `Application Form Submission: ${full} (${f.role})`,
        html: layout({ title: 'New job application', preheader: `${full} applied for ${f.role}`, body: `${p(`<b>${esc(full)}</b> has applied for <b>${esc(f.role)}</b>.`)}${p('<b>The full application form is attached as a PDF</b>, together with their CV and any documents. Reply to this email to contact the applicant directly.')}${fieldsTable(summary)}${appId ? button(`${process.env.SITE_URL || 'https://acadiacare.co.uk'}/admin#applications`, 'Open in admin dashboard') : ''}` }),
        text: textVersion(`New job application: ${full}. The full application form is attached as a PDF.`, summary),
        attachments: [{ filename: pdfName, content: pdf.toString('base64') }, ...attachments],
      })
      adminSent = true
    } catch (err) { console.error('[application] admin email', err.message) }

    try {
      await sendEmail({
        to: f.email,
        replyTo: admin,
        subject: 'Your application to Acadia Care',
        html: layout({ title: `Thank you for applying, ${f.first_name}`, preheader: 'We have received your application.', body: `${p(`We have received your application for <b>${esc(f.role)}</b>. Thank you for your interest in joining Acadia Care.`)}${p('<b>What happens next?</b> A member of our recruitment team will review your application and contact you within 2 working days. A copy of your application is attached for your records.')}${p('Questions in the meantime? Call <b>07949 720 932</b> or message us on WhatsApp.')}${button('https://wa.me/447949720932', 'Chat on WhatsApp')}${p('Warm regards,<br>The Acadia Care Recruitment Team')}` }),
        text: `Thank you for applying, ${f.first_name}.\n\nWe have received your application for ${f.role} and will contact you within 2 working days. A copy is attached.\n\nAcadia Care | 07949 720 932`,
        attachments: [{ filename: pdfName, content: pdf.toString('base64') }],
      })
    } catch (err) { console.error('[application] applicant email', err.message) }
  }

  if (!appId && !adminSent) return json(res, 503, { ok: false, error: 'Our application service is temporarily unavailable.' })
  return json(res, 200, { ok: true, id: appId, emailed: adminSent })
}
