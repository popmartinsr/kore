(() => {
  const incoming = new URLSearchParams(window.location.search);
  const source = incoming.get('utm_source');
  const organicChannels = ['facebook', 'instagram', 'linkedin', 'tiktok', 'youtube'];
  const organic = incoming.get('utm_campaign') === 'kore-beta' &&
    incoming.get('utm_medium') === 'organic_social' &&
    organicChannels.includes(source);

  const tags = new URLSearchParams();
  tags.set('utm_source', source);
  tags.set('utm_medium', 'organic_social');
  tags.set('utm_campaign', 'kore-beta');
  const variant = incoming.get('utm_content');
  const campaignVariants = ['contractor-invoice-check', 'property-manager-invoice-check'];
  if (campaignVariants.includes(variant)) tags.set('utm_content', variant);

  function tagLink(link) {
    const target = new URL(link.href);
    for (const [name, value] of tags) target.searchParams.set(name, value);
    if (link.id === 'comparison-signup') {
      // Only the approved tags above cross into the workspace. No report data.
      const workspaceTags = new URLSearchParams(tags);
      if (workspaceTags.has('utm_content')) {
        workspaceTags.set('utm_content', variant + '-comparison');
      }
      target.search = workspaceTags.toString();
      target.searchParams.set('returnTo', '/properties?' + workspaceTags.toString());
    }
    link.href = target.href;
  }

  // A streamed page can expose links before parsing finishes. Handle those
  // activations immediately, then prepare all links before deferred scripts.
  const early = event => {
    const link = event.target.closest?.('a[data-kore-campaign]');
    if (link) tagLink(link);
  };
  const events = ['click', 'auxclick', 'contextmenu'];
  function ready() {
    for (const type of events) document.removeEventListener(type, early, true);
    // A copied post may include the sentence-ending period in the fragment.
    // Keep the original query and never infer a campaign from punctuation.
    const checker = document.getElementById('invoice-check');
    if (checker) {
      const recoverInvoiceLink = () => {
        if (window.location.hash !== '#invoice-check.') return;
        window.history.replaceState(window.history.state, '', '#invoice-check');
        checker.focus({ preventScroll: true });
        checker.scrollIntoView();
      };
      recoverInvoiceLink();
      window.addEventListener('hashchange', recoverInvoiceLink);
    }

    if (!organic) return;
    // The contractor example is already first. Keep visual and tab order
    // together for manager links without changing any invoice entries.
    if (checker && variant === 'property-manager-invoice-check') {
      const manager = checker.querySelector('#manager-sample');
      if (manager) manager.parentElement.prepend(manager);
    }

    document.querySelectorAll('a[data-kore-campaign]').forEach(tagLink);
  }
  if (document.readyState === 'loading') {
    if (organic) for (const type of events) document.addEventListener(type, early, true);
    document.addEventListener('readystatechange', ready, { once: true });
  } else {
    ready();
  }
})();
