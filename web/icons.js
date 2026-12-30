const paths = {
 history:'M3 12a9 9 0 1 0 2.8-6.5L3 8m0-5v5h5m4-1v5l3 2',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.6 2.5Q12 12.5 12 14m0 3h.01',
 moon:'M21.3 13.3A9.5 9.5 0 0 1 10.7 2.7a9.5 9.5 0 1 0 10.6 10.6Z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
 upload:'M12 16V3m-5 5 5-5 5 5M3 15v4q0 2 2 2h14q2 0 2-2v-4',
 mic:'M8.5 6a3.5 3.5 0 1 1 7 0v5a3.5 3.5 0 1 1-7 0ZM5 11a7 7 0 1 0 14 0m-7 7v4m-3 0h6',
 language:'M2 5h12M8 2v3m3 0Q10 14 3 17m2-9q1.5 4 6 7m1 6 5-12 5 12m-8-4h6',
 chevron:'m6 9 6 6 6-6',
 playCircle:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M10 8l6 4-6 4Z',
 shield:'m12 2 8.5 3v6Q20.5 18 12 22 3.5 18 3.5 11V5ZM8 12l2.6 2.5L16 9',
 bolt:'M14 2 3 14h8l-1 8 11-12h-8Z',
 captions:'M5 4h14q3 0 3 3v10q0 3-3 3H5q-3 0-3-3V7q0-3 3-3ZM6 11h2m4 0h6M6 15h7m4 0h1',
 wave:'M2 10v4m5-9v14m5-17v20m5-15v10m5-7v4',
 back:'M20 12H4m7-7-7 7 7 7',
 copy:'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2Zm5-4q0-1-2-1H5q-2 0-2 2v8q0 2 1 2',
 download:'M12 3v12m-5-5 5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4',
 close:'M6 6l12 12M6 18 18 6',plus:'M5 12h14M12 5v14',
 trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
 play:'M6 4v16l13-8Z'
};
export function icon(name) {
  const el = document.createElementNS('http://www.w3.org/2000/svg','svg');
  el.setAttribute('viewBox','0 0 24 24');
  el.setAttribute('aria-hidden','true');
  el.innerHTML = '<path d="' + paths[name] + '" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" stroke-linecap="round" fill="none"/>';
  return el;
}
document.querySelectorAll('[data-icon]').forEach(el => el.replaceWith(icon(el.dataset.icon)));
