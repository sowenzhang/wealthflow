/* global document, window, navigator */
const previews = Array.from(document.querySelectorAll('[data-preview]'));
const dialog = document.querySelector('[data-preview-dialog]');

if (dialog && typeof dialog.showModal === 'function' && previews.length) {
  const image = dialog.querySelector('[data-preview-image]');
  const title = dialog.querySelector('[data-preview-title]');
  const count = dialog.querySelector('[data-preview-count]');
  const area = dialog.querySelector('[data-preview-area]');
  const zoom = dialog.querySelector('[data-preview-zoom]');
  const previous = dialog.querySelector('[data-preview-prev]');
  const next = dialog.querySelector('[data-preview-next]');
  const close = dialog.querySelector('[data-preview-close]');
  let selected = 0;
  let opener;

  function setZoom(active) {
    area.classList.toggle('zoomed', active);
    zoom.setAttribute('aria-pressed', String(active));
    zoom.textContent = active ? 'Zoom out' : 'Zoom in';
    if (active) area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2;
    else { area.scrollLeft = 0; area.scrollTop = 0; }
  }

  function show(index) {
    selected = (index + previews.length) % previews.length;
    const preview = previews[selected];
    const source = preview.querySelector('img');
    image.src = preview.getAttribute('href');
    image.alt = source.alt;
    title.textContent = preview.closest('figure').querySelector('strong').textContent;
    count.textContent = `${selected + 1} / ${previews.length}`;
    setZoom(false);
  }

  previews.forEach((preview, index) => preview.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    opener = preview;
    show(index);
    dialog.showModal();
    document.body.classList.add('preview-open');
    close.focus();
  }));
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => {
    document.body.classList.remove('preview-open');
    opener?.focus();
  });
  previous.addEventListener('click', () => show(selected - 1));
  next.addEventListener('click', () => show(selected + 1));
  zoom.addEventListener('click', () => setZoom(zoom.getAttribute('aria-pressed') !== 'true'));
  dialog.addEventListener('keydown', (event) => {
    if (area.classList.contains('zoomed') && area.contains(event.target)) return;
    if (event.key === 'ArrowLeft') show(selected - 1);
    else if (event.key === 'ArrowRight') show(selected + 1);
    else return;
    event.preventDefault();
  });
}

const installLinks = document.querySelectorAll('[data-install-link]');
let installPrompt;

if (installLinks.length) {
  window.addEventListener('beforeinstallprompt', (event) => {
    if (typeof event.prompt !== 'function') return;
    event.preventDefault();
    installPrompt = event;
  });
  window.addEventListener('appinstalled', () => { installPrompt = undefined; });
  if (window.isSecureContext && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
      // The links still open the app's installation instructions when the browser blocks registration.
    });
  }
  installLinks.forEach((link) => link.addEventListener('click', async (event) => {
    if (!installPrompt) return;
    event.preventDefault();
    const prompt = installPrompt;
    installPrompt = undefined;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') window.location.assign(link.href);
    } catch {
      window.location.assign(link.href);
    }
  }));
}
