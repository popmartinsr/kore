const key = 'delivery-check-commitments-v1';
const summary = document.querySelector('#summary');
const commitmentList = document.querySelector('#records');
let records = [];
let storageAvailable = true;
let savedRecordsIncomplete = false;
try {
  const savedRecords = JSON.parse(localStorage.getItem(key) || '[]');
  if (!Array.isArray(savedRecords)) throw new Error('Invalid records');
  records = savedRecords.filter(record => record &&
    typeof record.id === 'string' && typeof record.title === 'string' && typeof record.due === 'string' &&
    (record.evidence == null || typeof record.evidence === 'string'));
  savedRecordsIncomplete = records.length !== savedRecords.length;
  if (savedRecordsIncomplete) throw new Error('Some saved commitments are unreadable');
  localStorage.setItem(key, JSON.stringify(records));
} catch {
  storageAvailable = false;
}
const examples = {
  Entrepreneur: 'Deliver a client milestone',
  'Business leader': 'Complete the weekly operations review',
  Contractor: 'Document the HVAC service visit',
  'Property manager': 'Confirm the monthly vendor inspection'
};
function element(tag, value) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}
function save(next) {
  if (storageAvailable) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      storageAvailable = false;
    }
  }
  records = next;
}
function filenameSuffix(value) {
  return value.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 60).replace(/^[-_]+|[-_]+$/g, '');
}
function download(filename, content) {
  const url = URL.createObjectURL(new Blob([content], {type:'text/plain;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function localDateKey() {
  const today = new Date();
  return [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map(value => String(value).padStart(2, '0')).join('-');
}
function isPastDue(record, today) {
  return record.due < today && record.status !== 'Completed';
}
const pastDueJump = document.querySelector('#jump-past-due');
pastDueJump.addEventListener('click', () => {
  const today = localDateKey();
  const [earliest] = records.filter(record => isPastDue(record, today))
    .sort((a, b) => a.due.localeCompare(b.due));
  if (earliest) document.getElementById('commitment-title-' + earliest.id)?.focus();
});
function renderSummary(message = '') {
  const today = localDateKey();
  const pastDue = records.filter(record => isPastDue(record, today)).length;
  pastDueJump.hidden = pastDue === 0;
  const pastDueNote = pastDue ? ' · ' + pastDue + ' past due' : '';
  const count = records.length
    ? records.filter(record => record.status === 'Completed').length + ' completed of ' + records.length
    : 'Add your first commitment above.';
  const missingRecordsNote = savedRecordsIncomplete ? ' Some saved commitments could not be loaded.' : '';
  const storageNote = storageAvailable ? '' : ' Changes will last for this session only. Export records before closing.';
  summary.textContent = message + count + pastDueNote + missingRecordsNote + storageNote;
}
function createCommitmentCard(initialRecord) {
  let record = initialRecord;
  const card = element('article','');
  const meta = element('p','');
  function renderMetadata() {
    const overdue = isPastDue(record, localDateKey());
    meta.textContent = [record.role, record.owner, record.due,
      overdue ? record.status + ' · Past due' : record.status].join(' · ');
    meta.className = overdue ? 'flag' : '';
  }
  renderMetadata();
  const evidence = element('textarea', '');
  evidence.value = record.evidence ?? '';
  evidence.maxLength = 2400;
  const label = element('label', 'Evidence note or link');
  label.append(evidence);
  const status = document.createElement('select');
  for (const state of ['Open','Awaiting acknowledgment','Completed']) status.add(new Option(state,state));
  status.value = record.status;
  const statusLabel = element('label','Status');
  statusLabel.append(status);
  const controls = element('div','');
  controls.className = 'grid';
  controls.append(label,statusLabel);
  const actions = element('div','');
  actions.className = 'actions';
  const draftStatus = element('span','');
  draftStatus.setAttribute('role', 'status');
  const saveAndExport = element('button', 'Save and export update');
  saveAndExport.setAttribute('aria-label', saveAndExport.textContent + ' for ' + record.title);
  saveAndExport.className = 'secondary';
  saveAndExport.hidden = true;
  function updateDraftStatus(savedMessage = '') {
    const hasEdits = evidence.value.trim() !== (record.evidence ?? '').trim() || status.value !== record.status;
    saveAndExport.hidden = !hasEdits;
    const message = hasEdits ? 'Unsaved changes' : savedMessage;
    if (draftStatus.textContent !== message) draftStatus.textContent = message;
  }
  evidence.addEventListener('input', () => updateDraftStatus());
  status.addEventListener('change', () => updateDraftStatus());
  const update = element('button','Save update');
  update.setAttribute('aria-label', update.textContent + ' for ' + record.title);
  function saveUpdate() {
    const updated = { ...record, evidence: evidence.value.trim(), status: status.value };
    save(records.map(item => item.id === updated.id ? updated : item));
    record = updated;
    evidence.value = updated.evidence;
    updateDraftStatus(storageAvailable ? 'Update saved.' : 'Update saved for this session.');
    renderMetadata();
    renderSummary();
  }
  update.onclick = saveUpdate;
  const exportButton = element('button','Export saved record');
  exportButton.setAttribute('aria-label', exportButton.textContent + ' for ' + record.title);
  exportButton.className = 'secondary';
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(record.due) ? record.due : '';
  const exportName = ['kore-commitment', dueDate, filenameSuffix(record.title)].filter(Boolean).join('-') + '.txt';
  const exportRecord = () => download(exportName,
    [record.title, 'Responsible: '+record.owner, 'Due: '+record.due, 'Status: '+record.status,
    'Definition of done: '+record.criteria, 'Evidence: '+(record.evidence ?? '')].join('\n'));
  exportButton.onclick = exportRecord;
  saveAndExport.onclick = () => {
    saveUpdate();
    exportRecord();
    exportButton.focus();
  };
  actions.append(update, exportButton, saveAndExport, draftStatus);
  const heading = element('h3', record.title);
  heading.id = 'commitment-title-' + record.id;
  heading.tabIndex = -1;
  card.append(heading, meta, element('p', record.criteria), controls, actions);
  return card;
}
document.querySelector('#role').addEventListener('change', event => {
  document.querySelector('[name=title]').placeholder = examples[event.target.value];
});
const commitmentForm = document.querySelector('#commit');
const commitmentRequiredFields = [
  ['title', 'Enter a commitment.'],
  ['owner', 'Enter the responsible person.'],
  ['criteria', 'Describe what counts as done.']
];
commitmentForm.addEventListener('input', ({ target }) => {
  if (target.validity?.customError) target.setCustomValidity('');
});
commitmentForm.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  const fields = Object.fromEntries(new FormData(form));
  const missing = commitmentRequiredFields.find(([name]) => !fields[name].trim());
  if (missing) {
    const [name, message] = missing;
    const input = form.elements.namedItem(name);
    input.setCustomValidity(message);
    input.reportValidity();
    return;
  }
  const record = { ...fields, id: crypto.randomUUID(), status: 'Open' };
  const index = records.filter(item => item.due.localeCompare(record.due) <= 0).length;
  save([...records, record]);
  commitmentList.insertBefore(createCommitmentCard(record), commitmentList.children[index] ?? null);
  renderSummary(storageAvailable ? 'Commitment added. ' : 'Commitment added for this session. ');
  const role = fields.role;
  form.reset();
  form.elements.role.value = role;
  document.getElementById('commitment-title-' + record.id)?.focus();
});
const betaSignupLink = document.querySelector('#beta-signup');
const invoiceGuideLink = document.querySelector('#invoice-guide-link');
const invoiceForm = document.querySelector('#invoice');
const result = document.querySelector('#result');
const billingBasis = invoiceForm.elements.namedItem('basis');
const agreedPriceLabel = document.querySelector('#agreed-price-label');
const billedVisits = invoiceForm.elements.namedItem('count');
const billedVisitsField = document.querySelector('#billed-visits-field');
const invoiceExample = document.querySelector('#invoice-example');

function syncBilledVisits() {
  const perVisit = billingBasis.value === 'visit';
  agreedPriceLabel.textContent = perVisit ? 'Agreed price per visit ($)' : 'Agreed monthly price ($)';
  billedVisits.required = perVisit;
  billedVisits.disabled = !perVisit;
  billedVisitsField.hidden = !perVisit;
  invoiceExample.textContent = perVisit ? 'Try a per-visit sample' : 'Try a flat monthly sample';
}
billingBasis.addEventListener('change', syncBilledVisits);
syncBilledVisits();
invoiceForm.addEventListener('invalid', ({ target }) => {
  if (target.inputMode === 'decimal' && target.validity.patternMismatch) {
    target.setCustomValidity('Enter a USD amount from $0 to $99,999,999.99, with up to two decimal places. For example, $1,250.50.');
  }
}, true);
invoiceForm.addEventListener('input', ({ target }) => {
  if (target.validity?.customError) target.setCustomValidity('');
  clearInvoiceResult();
});
function clearInvoiceResult() {
  result.hidden = true;
  result.replaceChildren();
}
let lastSample = null;
// Only classify the result link, using the already filtered campaign URL.
// A visit to registration doesn't establish a signup or a saved workspace check.
function resultSignupUrl(isSample) {
  const url = new URL(betaSignupLink.href);
  // A workspace check needs a property. Keep the destination fixed and
  // leave invoice details in this tab, including after email verification.
  const tags = new URLSearchParams();
  if (url.searchParams.get('utm_campaign') === 'kore-beta') {
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
      if (url.searchParams.has(key)) tags.set(key, url.searchParams.get(key));
    }
    const audience = tags.get('utm_content');
    if (['contractor-invoice-check', 'property-manager-invoice-check'].includes(audience)) {
      // Keep edits to a loaded example separate until the user starts fresh.
      const path = isSample ? 'sample' : lastSample ? 'edited-sample' : 'manual';
      tags.set('utm_content', audience + '-' + path);
    }
  }
  url.search = tags.toString();
  url.searchParams.set('returnTo', '/properties' + url.search);
  return url.href;
}

function matchesInvoiceSample(details) {
  return lastSample?.basis === details.basis &&
    Object.entries(lastSample.fields).every(([name, value]) => (details[name] ?? '') === value);
}
function clearInvoiceEntries() {
  const fields = Array.from(invoiceForm.elements).filter(field => field instanceof HTMLInputElement);
  const details = Object.fromEntries(new FormData(invoiceForm));
  const canClearSample = matchesInvoiceSample(details) && fields.every(field => !field.validity.badInput);
  if (!canClearSample && fields.some(field => field.value !== field.defaultValue || field.validity.badInput) &&
      !window.confirm('Clear the current invoice entries and result?')) return;

  const basis = billingBasis.value;
  invoiceForm.reset();
  billingBasis.value = basis;
  for (const field of fields) field.setCustomValidity('');
  lastSample = null;
  syncBilledVisits();
  clearInvoiceResult();
  invoiceForm.elements.namedItem('agreed').focus();
}
document.querySelector('#clear-invoice').addEventListener('click', clearInvoiceEntries);
const contractorSample = document.querySelector('#contractor-sample');
const managerSample = document.querySelector('#manager-sample');
contractorSample.addEventListener('click', () => runInvoiceSample('visit', {
  reference: '', agreed: '125', billed: '375', planned: '4', documented: '4', count: '3', extras: '0', approved: '0'
}, 'Match the four service records to this and earlier invoices. Check the agreement before billing for any unmatched visit.'));
managerSample.addEventListener('click', () => runInvoiceSample('flat', {
  reference: '', agreed: '500', billed: '550', planned: '4', documented: '4', count: '', extras: '75', approved: '25'
}, 'Before approving payment, check the monthly rate against the agreement and the extras against signed change orders.'));
invoiceExample.addEventListener('click', () => {
  const example = { reference: '', planned: '4', documented: '3', extras: '75', approved: '25' };
  const amounts = billingBasis.value === 'flat'
    ? { agreed: '500', billed: '550', count: '' }
    : { agreed: '125', billed: '500', count: '4' };
  runInvoiceSample(billingBasis.value, { ...example, ...amounts });
});

function runInvoiceSample(basis, sample, guidance = '') {
  const hasEdits = Object.keys(sample).some(name => {
    const field = invoiceForm.elements.namedItem(name);
    return field.validity.badInput || field.value !== (lastSample?.fields[name] ?? field.defaultValue);
  });
  if (hasEdits && !window.confirm('Replace your current invoice entries with the sample?')) return;

  billingBasis.value = basis;
  for (const [name, value] of Object.entries(sample)) {
    const field = invoiceForm.elements.namedItem(name);
    field.value = value;
    if (field.validity?.customError) field.setCustomValidity('');
  }
  lastSample = { basis, fields: sample, guidance };
  syncBilledVisits();
  invoiceForm.requestSubmit();
}
invoiceForm.addEventListener('submit', event => {
  event.preventDefault();
  const details = Object.fromEntries(new FormData(event.currentTarget));
  const flags = checkInvoice(details);
  const reference = (details.reference ?? '').trim();
  const isSample = matchesInvoiceSample(details);
  const summaryText = flags.length ? 'Review these items' : 'No discrepancies in the entries provided';
  const heading = element('h3', isSample ? 'Sample invoice: ' + summaryText : summaryText);
  heading.tabIndex = -1;
  result.replaceChildren(heading);
  if (isSample && lastSample.guidance) result.append(element('p', lastSample.guidance));
  if (flags.length) {
    const items = element('ul','');
    items.append(...flags.map(flag => element('li',flag)));
    const helpLink = element('a', invoiceGuideLink.textContent);
    helpLink.href = invoiceGuideLink.href;
    helpLink.target = invoiceGuideLink.target;
    helpLink.rel = invoiceGuideLink.rel;
    const helpAction = element('p', '');
    helpAction.append(helpLink);
    result.append(items, helpAction);
  }
  if (reference) result.append(element('p', 'Invoice reference: ' + reference));
  const editButton = element('button', 'Edit invoice entries');
  editButton.type = 'button';
  editButton.className = 'secondary';
  editButton.onclick = () => billingBasis.focus();
  const editAction = element('p', '');
  editAction.append(editButton);
  if (isSample) {
    const startButton = element('button', 'Start your own invoice check');
    startButton.type = 'button';
    startButton.className = 'secondary';
    startButton.onclick = clearInvoiceEntries;
    editAction.className = 'actions';
    editAction.append(startButton);
  }
  result.append(editAction);
  if (details.basis === 'flat' || details.count !== '') {
    const { expected, billed } = invoiceBaseAmounts(details);
    const scheduledVisits = Number(details.planned);
    const documentedVisits = Number(details.documented);
    const billedVisitCount = Number(details.count ?? 0);
    const expectedBase = 'Expected base: ' + invoiceDollars(expected);
    const billedBase = 'Billed base: ' + invoiceDollars(billed);
    const expectedBaseBasis = details.basis === 'flat'
      ? 'agreed monthly price'
      : invoiceDollars(invoiceCents(details.agreed)) + ' per visit × ' + billedVisitCount +
        (billedVisitCount === 1 ? ' billed visit' : ' billed visits');
    const expectedBaseWithBasis = expectedBase + ' (' + expectedBaseBasis + ')';
    const comparison = element('p', expectedBaseWithBasis + ' · ' + billedBase + ' (before extras)');
    result.insertBefore(comparison, editAction);
    const visitCounts = [scheduledVisits + ' scheduled', documentedVisits + ' documented'];
    if (details.basis === 'visit') visitCounts.push(billedVisitCount + ' billed');
    result.insertBefore(element('p', 'Visits: ' + visitCounts.join(' · ')), editAction);
    const billedExtras = invoiceCents(details.extras);
    const approvedExtras = invoiceCents(details.approved);
    if (billedExtras || approvedExtras) {
      const extrasComparison = 'Billed extras: ' + invoiceDollars(billedExtras) +
        ' · Approved extras: ' + invoiceDollars(approvedExtras);
      result.insertBefore(element('p', extrasComparison), editAction);
    }
    const exportButton = element('button', 'Export invoice check');
    exportButton.className = 'secondary';
    exportButton.type = 'button';
    const filenameReference = filenameSuffix(reference);
    const filenameBase = isSample ? 'kore-sample-invoice-check' : 'kore-invoice-check';
    const exportName = filenameBase + (filenameReference ? '-' + filenameReference : '') + '.txt';
    const report = [
      isSample ? 'KORe sample invoice check (example data)' : 'KORe invoice check',
      ...(reference ? ['Invoice reference: ' + reference] : []),
      'Billing basis: ' + (details.basis === 'flat' ? 'Flat monthly' : 'Per visit'),
      'Agreed rate ($): ' + details.agreed, 'Billed base ($): ' + details.billed, expectedBaseWithBasis,
      'Scheduled visits: ' + scheduledVisits, 'Documented visits: ' + documentedVisits,
      ...(details.basis === 'visit' ? ['Billed visits: ' + billedVisitCount] : []),
      'Billed extras ($): ' + details.extras, 'Approved extras ($): ' + details.approved,
      '', ...(flags.length ? flags : ['No discrepancies in the entries provided.'])
    ].join('\n');
    exportButton.onclick = () => download(exportName, report);
    result.append(exportButton);

    if (navigator.clipboard?.writeText) {
      const copyButton = element('button', 'Copy invoice check');
      copyButton.type = 'button';
      copyButton.className = 'secondary';
      const copyStatus = element('span', '');
      copyStatus.setAttribute('role', 'status');
      copyButton.onclick = async () => {
        try {
          await navigator.clipboard.writeText(report);
          copyStatus.textContent = 'Invoice check copied.';
        } catch {
          copyStatus.textContent = 'Could not copy. Use Export invoice check to download a copy.';
        }
      };
      const copyAction = element('p', '');
      copyAction.className = 'actions';
      copyAction.append(copyButton, copyStatus);
      result.append(copyAction);
    }

    const accountLink = element('a', 'Join the free beta (opens in a new tab)');
    accountLink.href = resultSignupUrl(isSample);
    accountLink.target = '_blank';
    accountLink.rel = 'noopener noreferrer';
    const nextStep = element('p', 'Export this check to keep a copy. Pilot results stay in this tab. ');
    nextStep.append(accountLink, ' After sign-in, add or select a property to run your first saved check.');
    result.append(nextStep);
  }
  result.hidden = false;
  heading.focus();
  if (isSample && lastSample.guidance) result.scrollIntoView({ block: "start" });
});
const sortedCommitments = [...records].sort((a,b) => a.due.localeCompare(b.due));
commitmentList.replaceChildren(...sortedCommitments.map(createCommitmentCard));
renderSummary();
commitmentForm.querySelector('button[type=submit]').disabled = false;
document.querySelector('#commit-unavailable').hidden = true;
if (typeof checkInvoice === 'function') {
  document.querySelector('#invoice-controls').disabled = false;
  document.querySelector('#invoice-unavailable').hidden = true;
  invoiceExample.disabled = false;
  contractorSample.disabled = false;
  managerSample.disabled = false;
}
