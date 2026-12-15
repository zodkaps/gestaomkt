// A foto da inspeção, reduzida no aparelho antes de guardar (15/12/2026): o lado maior até 1600 px, em JPEG. A
// câmera do tablet tira 3 a 8 MB; reduzida, a foto fica em 200 a 500 kB — sobe no 3G do pátio e cabe no relatório.
// Passar pelo canvas também tira os dados escondidos do arquivo (a posição do GPS, o modelo do aparelho).

export const LADO_MAXIMO = 1600;
const QUALIDADE = 0.82;

/** A imagem do arquivo, já de pé (a orientação da câmera aplicada). */
async function abrirImagem(arquivo) {
  if (typeof createImageBitmap === "function") {
    try { return await createImageBitmap(arquivo, { imageOrientation: "from-image" }); } catch (e) { /* tenta pelo <img> */ }
  }
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Reduz a foto: { blob (image/jpeg), largura, altura, bytes }. Recusa o que não é imagem. */
export async function reduzir(arquivo, { lado = LADO_MAXIMO, qualidade = QUALIDADE } = {}) {
  if (!arquivo || !/^image\//.test(arquivo.type || "image/")) throw new Error("Esse arquivo não é uma foto.");
  let img;
  try {
    img = await abrirImagem(arquivo);
  } catch (e) {
    throw new Error("Não deu para abrir essa foto neste aparelho. Tire de novo pela câmera ou escolha outra.");
  }
  const w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight;
  if (!w0 || !h0) throw new Error("A foto veio vazia. Tire de novo.");
  const esc = Math.min(1, lado / Math.max(w0, h0));
  const largura = Math.max(1, Math.round(w0 * esc)), altura = Math.max(1, Math.round(h0 * esc));
  const canvas = document.createElement("canvas");
  canvas.width = largura;
  canvas.height = altura;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";             // PNG com fundo transparente não fica preto no JPEG
  ctx.fillRect(0, 0, largura, altura);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, largura, altura);
  if (typeof img.close === "function") img.close();
  const blob = await new Promise(ok => canvas.toBlob(ok, "image/jpeg", qualidade));
  if (!blob) throw new Error("Não deu para preparar a foto neste aparelho.");
  return { blob, largura, altura, bytes: blob.size };
}
