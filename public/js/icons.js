// icons.js — 유니코드 이모지 대신 직접 그린 깔끔한 SVG 아이콘 (currentColor)
const P = {
  logo: '<path d="M12 3c-2 0-3.5 1.3-3.5 3H6.2C4.4 6 3 7.4 3 9.2v3.1c0 .9.7 1.6 1.6 1.6h1.1V19c0 1.1.9 2 2 2h8.6c1.1 0 2-.9 2-2v-5.1h1.1c.9 0 1.6-.7 1.6-1.6V9.2C21 7.4 19.6 6 17.8 6h-2.3c0-1.7-1.5-3-3.5-3z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 6v15M8.5 6.2 12 8l3.5-1.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  users: '<circle cx="9" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 19c.5-3.2 3-5 6-5s5.5 1.8 6 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="17" cy="9" r="2.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16.5 14.2c2.2.3 3.9 1.8 4.4 4.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  padding: '<path d="M12 4 4 8v3l8 4 8-4V8l-8-4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M4 11v3.5l8 4 8-4V11M12 15v5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  jail: '<rect x="4" y="4" width="16" height="16" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8.5 4v16M12 4v16M15.5 4v16M4 9h16M4 15h16" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l.9 12.2c.1.9.8 1.3 1.6 1.3h6c.8 0 1.5-.4 1.6-1.3L18.5 7M10 11v6M14 11v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  rotate: '<path d="M20 12a8 8 0 1 1-2.6-5.9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M20 4v4.2h-4.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  send: '<path d="M4 12l16-8-5.5 16-2.8-6.2L4 12z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M11.7 13.8 20 4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  chat: '<path d="M4 5.5h16v11H9.5L4 20V5.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8 10h8M8 13h5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  close: '<path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  pointer: '<path d="M6 3l12 8-5.2 1.2L15.5 19 13 20l-2.7-6.7L6 17V3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  target: '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>',
  alert: '<path d="M12 3.5 21.5 20h-19L12 3.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 9.5v5M12 17.2v.4" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>',
  crown: '<path d="M3.5 8l4.2 4L12 5l4.3 7 4.2-4-1.4 11h-14L3.5 8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  chatBubble: '<path d="M4 5.5h16v11H9.5L4 20V5.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  jump: '<path d="M12 20V6M12 6l-5 5M12 6l5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 21h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  bed: '<path d="M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 15h18M6 9V6.5h5V9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="11.5" r="1.4" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  sofa: '<path d="M4 12V9a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3M3 12h18v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4zM6 17v2M18 17v2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
};
export function icon(name, size = 18, cls = '') {
  const body = P[name] || P.logo;
  return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}
export function mountIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    const name = el.getAttribute('data-icon');
    const size = Number(el.getAttribute('data-size') || 18);
    el.innerHTML = icon(name, size);
  });
}
