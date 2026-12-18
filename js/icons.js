/* Minimal line icons (24px grid). */
(function () {
  'use strict';
  const P = {
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    pulse: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    steps: '<path d="M8.5 3C10 3 11 5 11 7.3S10 11.5 8.5 11.5 6 9.6 6 7.3 7 3 8.5 3z"/><path d="M6.5 14h4v1.8a2 2 0 0 1-4 0z"/><path d="M15.5 7.5c1.5 0 2.5 2 2.5 4.3s-1 4.2-2.5 4.2-2.5-1.9-2.5-4.2 1-4.3 2.5-4.3z"/><path d="M13.5 18.5h4v.5a2 2 0 0 1-4 0z"/>',
    bolt: '<path d="M13 3 5 13h6l-1 8 8-10h-6z"/>',
    watch: '<rect x="6" y="6" width="12" height="12" rx="3.5"/><path d="M9 6l.6-3h4.8l.6 3M9 18l.6 3h4.8l.6-3M12 9.5V12l1.6 1.2"/>',
    band: '<rect x="8.5" y="2.5" width="7" height="19" rx="3.5"/><rect x="10.5" y="9" width="3" height="6" rx="1.5"/>',
    wind: '<path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h6"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    upload: '<path d="M12 16V4m0 0-5 5m5-5 5 5M5 20h14"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
    compare: '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/>',
    flame: '<path d="M12 21a6 6 0 0 0 6-6c0-4-3-6-4-10-2 2-3 4-3 6-1-1-1.5-2-1.5-3C7 10 6 12.5 6 15a6 6 0 0 0 6 6z"/>',
  };
  const NS = 'http://www.w3.org/2000/svg';
  window.icon = (name) => {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('class', 'i');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = P[name] || '';
    return s;
  };
  // Static placeholders in the HTML: <i data-icon="name"></i>
  document.querySelectorAll('i[data-icon]').forEach((el) => el.replaceWith(window.icon(el.dataset.icon)));
})();
