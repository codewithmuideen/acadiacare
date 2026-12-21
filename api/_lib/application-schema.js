/**
 * Single source of truth for the job application form.
 * Used by /api/application (validation, PDF, email) and by scripts/gen-application-form.mjs
 * (which writes the matching form HTML into careers/index.html).
 *
 * Field options:
 *   req   - required (server re-checks)        max   - max length
 *   type  - text | email | tel | textarea | select | yn | checks | month
 *   opts  - options for select / checks          half  - render in a two-column row
 *   ph    - placeholder                          ac    - autocomplete hint
 */
export const ROLES = ['Support Worker', 'Care Assistant', 'Senior Carer', 'Registered Nurse (RGN)', 'Registered Mental Health Nurse (RMN)', 'Team Leader', 'Other or Not Sure Yet']

export const HEALTH = [
  ['h_epilepsy', 'Epilepsy, blackouts, fits, migraines, severe headaches, fainting, etc.?'],
  ['h_sinusitis', 'Sinusitis?'],
  ['h_mental', 'Mental or nervous breakdowns?'],
  ['h_lung', 'Lung disease including asthma, bronchitis or tuberculosis?'],
  ['h_abdominal', 'Abdominal condition including hernia?'],
  ['h_refused', 'Have you ever been refused work on medical grounds?'],
  ['h_ear', 'Ear conditions including deafness?'],
  ['h_vision', 'Impaired vision not corrected by lenses?'],
  ['h_colour', 'Colour blindness?'],
  ['h_skin', 'Skin allergies including dermatitis and eczema?'],
  ['h_heart', 'Heart disease, high blood pressure, low blood pressure, or any other problems that affect your work efficiency?'],
  ['h_rheumatic', 'Rheumatic fever, rheumatism or arthritis?'],
  ['h_typhoid', 'Typhoid or paratyphoid?'],
  ['h_dysentery', 'Dysentery?'],
  ['h_jaundice', 'Jaundice, hepatitis or any other ailments of the stomach, bowels or digestion?'],
  ['h_nervous', 'Disease of the nervous system?'],
  ['h_back', 'Back strain, disc trouble, hernia or difficulty with bending or lifting?'],
  ['h_neck', 'Do you, or have you ever, suffered from neck or shoulder pain radiating towards your elbows?'],
  ['h_wrists', 'Have you ever suffered from pain in your wrists?'],
  ['h_vwf', 'Have you had a history of vibration white finger?'],
  ['h_back_off', 'Have you ever had time off work due to back pain, back injury or sciatica?'],
]

export const WORK_HEALTH = [
  ['medical_exam', 'Are you able to attend a medical examination if required?'],
  ['night_check', 'If you are to work a night shift, do you require a health check?'],
  ['inform_medical', 'Do you agree to inform Acadia Care if you develop any medical conditions during your assignment with us?'],
  ['long_absence', 'Have you had any long-term absences in the last 3 years?'],
  ['ssp_now', 'Are you sick, or claiming statutory sick pay, at the moment?'],
]

export const GDPR_TEXT = 'Some information provided in this form may be classed as sensitive data under the Data Protection Act 2018 and the UK General Data Protection Regulation (UK GDPR). For this we require your explicit consent to hold this information. By signing this declaration you are consenting to us holding and processing your data under these rules, and you confirm that we have your authorisation to disclose relevant details to a third party where necessary. I confirm that the information provided is true and that Acadia Care has my authorisation to seek references and to approach any government bodies to undertake any relevant checks on me, as required under the Conduct of Employment Agencies and Employment Businesses Regulations 2003.'

const emp = (n, label) => ({
  id: `emp${n}`, heading: label, optional: n > 1,
  fields: [
    [`emp${n}_company`, 'Company / employer name', { max: 120, half: 1 }],
    [`emp${n}_title`, 'Job title', { max: 100, half: 1 }],
    [`emp${n}_address`, 'Address', { max: 250, type: 'textarea', rows: 2 }],
    [`emp${n}_from`, 'From', { max: 20, type: 'month', half: 1 }],
    [`emp${n}_to`, 'To (leave empty if current)', { max: 20, type: 'month', half: 1 }],
    [`emp${n}_duties`, 'Duties', { max: 2000, type: 'textarea', rows: 3, ph: 'Main responsibilities, client groups, settings...' }],
  ],
})
const ref = (n) => ({
  id: `ref${n}`, heading: n === 1 ? 'Reference 1 (most recent employer)' : 'Reference 2', optional: n > 1,
  fields: [
    [`ref${n}_name`, 'Referee name', { max: 100, half: 1 }],
    [`ref${n}_position`, 'Position / relationship', { max: 100, half: 1 }],
    [`ref${n}_company`, 'Company', { max: 120, half: 1 }],
    [`ref${n}_phone`, 'Telephone', { max: 20, type: 'tel', half: 1 }],
    [`ref${n}_email`, 'Email', { max: 200, type: 'email' }],
  ],
})

/** Sections in PDF order. `step` = form step index. */
export const SECTIONS = [
  { id: 'personal', step: 0, heading: 'Personal details', fields: [
    ['title', 'Title', { req: 1, max: 10, type: 'select', opts: ['Mr', 'Mrs', 'Miss', 'Ms', 'Mx', 'Dr'], half: 1 }],
    ['role', 'Role applying for', { req: 1, max: 80, type: 'select', opts: ROLES, half: 1 }],
    ['first_name', 'Forename', { req: 1, max: 60, ac: 'given-name', half: 1 }],
    ['last_name', 'Surname', { req: 1, max: 60, ac: 'family-name', half: 1 }],
    ['email', 'Email', { req: 1, max: 200, type: 'email', ac: 'email', ph: 'you@example.com', half: 1 }],
    ['phone', 'Phone', { req: 1, max: 20, type: 'tel', ac: 'tel', ph: '07xxx xxxxxx', half: 1 }],
    ['address', 'Address line 1', { req: 1, max: 200, ac: 'address-line1', ph: 'House number and street' }],
    ['address2', 'Address line 2', { max: 200, ac: 'address-line2' }],
    ['city', 'Town / City', { req: 1, max: 80, ac: 'address-level2', half: 1 }],
    ['county', 'County', { max: 80, ac: 'address-level1', half: 1 }],
    ['postcode', 'Postcode', { req: 1, max: 10, ac: 'postal-code', half: 1 }],
    ['country', 'Country', { req: 1, max: 60, ac: 'country-name', half: 1, value: 'United Kingdom' }],
  ] },
  { id: 'emergency', step: 0, heading: 'Emergency contact', fields: [
    ['emergency_name', 'Emergency contact name', { req: 1, max: 100, half: 1 }],
    ['emergency_relationship', 'Relationship to you', { max: 60, half: 1, ph: 'e.g. Spouse, parent, friend' }],
    ['emergency_phone', 'Emergency contact telephone', { req: 1, max: 20, type: 'tel', half: 1 }],
  ] },
  { id: 'declarations', step: 1, heading: 'Right to work, DBS and declarations', fields: [
    ['right_to_work', 'Do you have the right to work in the UK?', { req: 1, max: 80, type: 'select', opts: ['Yes, British or Irish citizen', 'Yes, EU Settled or Pre-Settled Status', 'Yes, UK visa', 'No'] }],
    ['dbs', 'Do you hold a current DBS check?', { req: 1, max: 80, type: 'select', opts: ['Yes, enhanced (on the Update Service)', 'Yes, enhanced', 'Yes, basic', 'No, but willing to obtain one', 'No'] }],
    ['unspent_convictions', 'Do you have any unspent convictions under the Rehabilitation of Offenders Act 1974?', { req: 1, type: 'yn' }],
    ['spent_convictions', 'Do you have any spent convictions under the Rehabilitation of Offenders Act 1974?', { req: 1, type: 'yn' }],
    ['pending_prosecutions', 'Do you have any pending prosecutions?', { req: 1, type: 'yn' }],
    ['convictions_detail', 'If you answered Yes to any of the above, please give details', { max: 2000, type: 'textarea', rows: 3 }],
    ['driving_licence', 'Do you hold a UK driving licence?', { req: 1, max: 80, type: 'select', opts: ['Yes, full UK licence', 'Yes, provisional', 'No'], half: 1 }],
    ['transport', 'Transport to work', { req: 1, max: 60, type: 'select', opts: ['Own car', 'Public transport', 'Bicycle', 'On foot', 'Lift from family or friends'], half: 1 }],
  ] },
  { id: 'experience', step: 2, heading: 'Experience and qualifications', fields: [
    ['experience_level', 'How much care experience do you have?', { req: 1, max: 80, type: 'select', opts: ['Over 3 years', '1 to 3 years', 'Under 1 year', 'No experience but keen to start'] }],
    ['qualifications', 'Qualifications and training', { max: 3000, type: 'textarea', rows: 3, ph: 'NVQ / QCF Level 2 or 3, Care Certificate, Moving and Handling, First Aid, Medication...' }],
  ] },
  emp(1, 'Current or most recent employer'),
  emp(2, 'Previous employer'),
  emp(3, 'Previous employer'),
  ref(1),
  ref(2),
  { id: 'health', step: 3, heading: 'Health questionnaire', note: 'Have you ever suffered from any of the following?', fields: HEALTH.map(([k, l]) => [k, l, { req: 1, type: 'yn' }]) },
  { id: 'workhealth', step: 3, heading: 'Fitness for work', fields: [
    ...WORK_HEALTH.map(([k, l]) => [k, l, { req: 1, type: 'yn' }]),
    ['sick_absences', 'Please note the number of sick absences in the past 12 months', { req: 1, max: 60, half: 1, ph: 'e.g. None, or 2' }],
    ['sick_note_period', 'If you are on a sick note, what is the period?', { max: 100, half: 1, ph: 'Leave empty if not applicable' }],
    ['health_detail', 'If you answered Yes to any health question, please give details', { max: 3000, type: 'textarea', rows: 3 }],
  ] },
  { id: 'availability', step: 4, heading: 'Availability and preferences', fields: [
    ['looking_for', 'Are you looking for?', { req: 1, max: 60, type: 'select', opts: ['A permanent full-time job', 'A permanent part-time job', 'Temporary or bank work', 'Any of the above'], half: 1 }],
    ['start_date', 'When can you start?', { req: 1, max: 60, type: 'select', opts: ['Immediately', 'Within 1 to 2 weeks', 'Within 1 month', 'More than 1 month'], half: 1 }],
    ['days', 'Preferred working days', { req: 1, max: 80, type: 'checks', opts: ['Mon', 'Tues', 'Wed', 'Thur', 'Fri', 'Sat', 'Sun'] }],
    ['times', 'Preferred working times', { req: 1, max: 80, type: 'checks', opts: ['Days', 'Nights', 'Mornings', 'Evenings', 'Waking nights', 'Sleep-ins'] }],
    ['cover_note', 'Anything else you would like us to know?', { max: 4000, type: 'textarea', rows: 4, ph: 'Why Acadia Care, what drives you, anything you are proud of in your work...' }],
  ] },
  { id: 'consent', step: 5, heading: 'GDPR consent and declaration', fields: [
    ['signature', 'Full name (your electronic signature)', { req: 1, max: 120, ac: 'name' }],
  ] },
]

export const FIELDS = SECTIONS.flatMap((s) => s.fields.map(([key, label, o = {}]) => ({ key, label, section: s.id, ...o })))
