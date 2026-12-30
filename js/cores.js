// As contas de cor (30/12/2026, a etapa 12): o contraste do WCAG entre duas cores e a tinta do número dentro de uma
// barra. Puro, sem tela: o testes/rodar.js mede com ele as cores dos dois temas (o texto das situações do site passa de
// 4,5:1 em toda superfície; o ponto, de 3:1; cada cor de barra do painel tem a tinta de número, --<cor>-n no
// css/os.css, que mais contrasta com ela, e passa de 4,5:1).

/** A luminância relativa de uma cor (#rgb, #rrggbb ou rgb(r, g, b)); null se não souber ler. */
export function luminancia(cor) {
  const s = String(cor || "").trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s), rgb = null;
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
    rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else if ((m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(s))) rgb = m.slice(1, 4).map(Number);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** O contraste entre duas cores, de 1 a 21; null se não souber ler uma delas. */
export function contraste(a, b) {
  const x = luminancia(a), y = luminancia(b);
  if (x == null || y == null) return null;
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** As duas tintas do número dentro de uma barra: a branca e a escura (a do texto escuro do painel). */
export const TINTA_CLARA = "#ffffff";
export const TINTA_ESCURA = "#0e1117";

/** A tinta do número dentro de uma barra da cor `fundo`: das duas, a que mais contrasta, com o contraste dela. */
export function tintaDe(fundo) {
  const c = contraste(TINTA_CLARA, fundo), e = contraste(TINTA_ESCURA, fundo);
  if (c == null) return { tinta: TINTA_CLARA, contraste: null };
  return c >= e ? { tinta: TINTA_CLARA, contraste: c } : { tinta: TINTA_ESCURA, contraste: e };
}
