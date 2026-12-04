(() => {
  const incoming = new URLSearchParams(window.location.search);
  const source = incoming.get('utm_source');
  const organicChannels = ['facebook', 'instagram', 'linkedin', 'tiktok', 'youtube'];
  if (incoming.get('utm_campaign') !== 'kore-beta' ||
      incoming.get('utm_medium') !== 'organic_social' ||
      !organicChannels.includes(source)) return;

  const tags = new URLSearchParams();
  tags.set('utm_source', source);
  tags.set('utm_medium', 'organic_social');
  tags.set('utm_campaign', 'kore-beta');
  const variant = incoming.get('utm_content');
  const campaignVariants = ['contractor-invoice-check', 'property-manager-invoice-check'];
  if (campaignVariants.includes(variant)) tags.set('utm_content', variant);

  for (const link of document.querySelectorAll('a[data-kore-campaign]')) {
    const target = new URL(link.href);
    for (const [name, value] of tags) target.searchParams.set(name, value);
    link.href = target.href;
  }
})();
