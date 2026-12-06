/* رسم شنطة SVG باللون — بيظهر لحد ما ترفعي صور حقيقية للمنتج من لوحة التحكم */
(function () {
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) + amt, g = ((n >> 8) & 255) + amt, b = (n & 255) + amt;
    r = Math.max(0, Math.min(255, r)); g = Math.max(0, Math.min(255, g)); b = Math.max(0, Math.min(255, b));
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }
  const gold = '#C9A45C';
  const shapes = {
    cross: (c, d, l) => `
      <path d="M50 70 C50 18 150 18 150 70" fill="none" stroke="${d}" stroke-width="6" stroke-linecap="round"/>
      <rect x="34" y="66" width="132" height="94" rx="22" fill="${c}"/>
      <path d="M34 92 Q34 66 58 66 H142 Q166 66 166 92 V112 Q100 134 34 112 Z" fill="${d}"/>
      <rect x="90" y="108" width="20" height="14" rx="4" fill="${gold}"/>
      <rect x="44" y="140" width="112" height="6" rx="3" fill="${l}" opacity=".5"/>`,
    shoulder: (c, d, l) => `
      <path d="M44 92 C44 20 156 20 156 92" fill="none" stroke="${d}" stroke-width="7" stroke-linecap="round"/>
      <path d="M26 92 Q100 70 174 92 Q168 160 100 162 Q32 160 26 92 Z" fill="${c}"/>
      <path d="M40 104 Q100 88 160 104" fill="none" stroke="${d}" stroke-width="3" stroke-dasharray="5 5"/>
      <circle cx="100" cy="98" r="7" fill="${gold}"/>
      <path d="M50 140 Q100 152 150 140" fill="none" stroke="${l}" stroke-width="4" opacity=".5" stroke-linecap="round"/>`,
    hand: (c, d, l) => `
      <path d="M72 76 C72 34 128 34 128 76" fill="none" stroke="${d}" stroke-width="8" stroke-linecap="round"/>
      <path d="M40 76 H160 L172 164 Q172 170 166 170 H34 Q28 170 28 164 Z" fill="${c}"/>
      <path d="M40 76 H160 L162 96 H38 Z" fill="${d}"/>
      <rect x="92" y="90" width="16" height="16" rx="3" fill="${gold}"/>
      <rect x="44" y="150" width="112" height="6" rx="3" fill="${l}" opacity=".45"/>`,
    clutch: (c, d, l) => `
      ${[0,1,2,3,4,5,6,7,8].map((i) => `<circle cx="${62 + i * 9.5}" cy="${62 - Math.sin(i / 8 * Math.PI) * 26}" r="5.5" fill="#F7F1E6" stroke="#E2D5C0"/>`).join('')}
      <rect x="30" y="70" width="140" height="84" rx="16" fill="${c}"/>
      <path d="M30 86 Q30 70 46 70 H154 Q170 70 170 86 V104 L100 128 L30 104 Z" fill="${d}"/>
      <circle cx="100" cy="122" r="7" fill="${gold}"/>`,
    mini: (c, d, l) => `
      <path d="M62 76 C62 36 138 36 138 76" fill="none" stroke="${d}" stroke-width="6" stroke-linecap="round"/>
      <rect x="42" y="72" width="116" height="90" rx="34" fill="${c}"/>
      <path d="M62 72 V162 M100 72 V162 M138 72 V162" stroke="${d}" stroke-width="3" opacity=".6"/>
      <path d="M42 117 H158" stroke="${d}" stroke-width="3" opacity=".6"/>
      <rect x="90" y="66" width="20" height="12" rx="5" fill="${gold}"/>`,
  };
  window.bagSVG = function (hex, type, label) {
    hex = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#F4A7B9';
    const dark = shade(hex, -38), light = shade(hex, 60);
    const fn = shapes[type] || shapes.cross;
    return `<svg viewBox="0 0 200 190" role="img" aria-label="${label ? String(label).replace(/"/g, '') : 'شنطة'}" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="100" cy="178" rx="70" ry="7" fill="#4A1D3F" opacity=".08"/>${fn(hex, dark, light)}</svg>`;
  };
})();
