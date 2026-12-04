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
  const expected = cents(data.agreed) * (visitBased ? Number(data.count) : 1);
  const flags = [];
  const billed = cents(data.billed);
  if (billed !== expected) {
    const difference = billed - expected;
    const comparison = difference > 0 ? ' above ' : ' below ';
    flags.push('Billed base is ' + dollars(Math.abs(difference)) + comparison +
      'the agreed amount of ' + dollars(expected) + '.');
  }
  if (Number(data.documented) < Number(data.planned)) {
    flags.push('Some scheduled visits are missing documentation. Confirm the visit history.');
  }
  if (visitBased && Number(data.count) > Number(data.documented)) {
    flags.push('More visits were billed than documented.');
  }
  if (cents(data.extras) > cents(data.approved)) {
    flags.push(dollars(cents(data.extras) - cents(data.approved)) +
      ' in billed extras exceeds the recorded approval total.');
  }
  return flags;
}
if (typeof module !== 'undefined') module.exports = {checkInvoice};
