function invoiceCents(value) {
  const [whole, fraction = ''] = String(value).trim().replace(/^\$/, '').replaceAll(',', '').split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}
function invoiceDollars(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD'
  }).format(value / 100);
}
function invoiceBaseAmounts(data) {
  const units = data.basis === 'visit' ? Number(data.count) : 1;
  return { expected: invoiceCents(data.agreed) * units, billed: invoiceCents(data.billed) };
}
function checkInvoice(data) {
  const visitBased = data.basis === 'visit';
  if (visitBased && data.count === '') return ['Enter the number of billed visits.'];
  const scheduledVisits = Number(data.planned);
  const documentedVisits = Number(data.documented);
  const billedVisits = visitBased ? Number(data.count) : 0;
  const { expected, billed } = invoiceBaseAmounts(data);
  const flags = [];
  if (billed !== expected) {
    const difference = billed - expected;
    const comparison = difference > 0 ? ' above ' : ' below ';
    flags.push('Billed base is ' + invoiceDollars(Math.abs(difference)) + comparison +
      'the agreed amount of ' + invoiceDollars(expected) + '.');
  }
  if (documentedVisits < scheduledVisits) {
    flags.push(`Scheduled visits missing documentation: ${scheduledVisits - documentedVisits} (${scheduledVisits} scheduled, ${documentedVisits} documented). Confirm the visit history.`);
  }
  if (visitBased && billedVisits > documentedVisits) {
    flags.push(`More visits were billed than documented. Difference: ${billedVisits - documentedVisits} (${billedVisits} billed, ${documentedVisits} documented). ` +
      'Compare the invoice with the visit records and request any missing work orders or service tickets.');
  }
  if (visitBased && billedVisits < documentedVisits) {
    flags.push(`More visits were documented than billed. Difference: ${documentedVisits - billedVisits} (${documentedVisits} documented, ${billedVisits} billed). Check whether the remaining visits should appear on this invoice.`);
  }
  if (visitBased && billedVisits > scheduledVisits) {
    flags.push(`Billed visits exceed the schedule by ${billedVisits - scheduledVisits} (${billedVisits} billed, ${scheduledVisits} scheduled). ` +
      'Check whether the additional visits were approved.');
  }
  if (invoiceCents(data.extras) > invoiceCents(data.approved)) {
    flags.push(invoiceDollars(invoiceCents(data.extras) - invoiceCents(data.approved)) +
      ' in billed extras exceeds the recorded approval total. ' +
      'Compare the extra charges with approved change orders or other written approvals.');
  }
  return flags;
}
if (typeof module !== 'undefined') module.exports = {checkInvoice};
