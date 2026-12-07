function checkInvoice(data) {
  const cents = value => {
    const [whole, fraction = ''] = String(value).replace(/^\$/, '').replaceAll(',', '').split('.');
    return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  };
  const dollars = value => new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD'
  }).format(value / 100);
  const visitBased = data.basis === 'visit';
  if (visitBased && data.count === '') return ['Enter the number of billed visits.'];
  const scheduledVisits = Number(data.planned);
  const documentedVisits = Number(data.documented);
  const billedVisits = visitBased ? Number(data.count) : 0;
  const expected = cents(data.agreed) * (visitBased ? billedVisits : 1);
  const flags = [];
  const billed = cents(data.billed);
  if (billed !== expected) {
    const difference = billed - expected;
    const comparison = difference > 0 ? ' above ' : ' below ';
    flags.push('Billed base is ' + dollars(Math.abs(difference)) + comparison +
      'the agreed amount of ' + dollars(expected) + '.');
  }
  if (documentedVisits < scheduledVisits) {
    flags.push(`Scheduled visits missing documentation: ${scheduledVisits - documentedVisits} (${scheduledVisits} scheduled, ${documentedVisits} documented). Confirm the visit history.`);
  }
  if (visitBased && billedVisits > documentedVisits) {
    flags.push(`More visits were billed than documented. Difference: ${billedVisits - documentedVisits} (${billedVisits} billed, ${documentedVisits} documented).`);
  }
  if (visitBased && billedVisits < documentedVisits) {
    flags.push(`More visits were documented than billed. Difference: ${documentedVisits - billedVisits} (${documentedVisits} documented, ${billedVisits} billed). Check whether the remaining visits should appear on this invoice.`);
  }
  if (visitBased && billedVisits > scheduledVisits) {
    flags.push(`Billed visits exceed the schedule by ${billedVisits - scheduledVisits} (${billedVisits} billed, ${scheduledVisits} scheduled). ` +
      'Check whether the additional visits were approved.');
  }
  if (cents(data.extras) > cents(data.approved)) {
    flags.push(dollars(cents(data.extras) - cents(data.approved)) +
      ' in billed extras exceeds the recorded approval total.');
  }
  return flags;
}
if (typeof module !== 'undefined') module.exports = {checkInvoice};
