import { Injectable } from '@angular/core';

// Redução antes do envio (briefing, seção 6.5): lado maior de até 1600 px, JPEG com qualidade 0,85.
// Deixa o upload leve no 4G; o `sharp` do back-end continua sendo a validação final.
export const MAX_IMAGE_SIDE = 1600;
export const JPEG_QUALITY = 0.85;

// Tamanho final, mantendo a proporção e sem ampliar
export function fitWithin(width: number, height: number, max = MAX_IMAGE_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

@Injectable({ providedIn: 'root' })
export class ImageResizer {
  // Devolve a foto reduzida em JPEG. Se o navegador não conseguir decodificar o arquivo
  // (formato que ele não conhece, ou nem é imagem), devolve o original e o back-end decide.
  async resize(file: Blob): Promise<Blob> {
    let bitmap: ImageBitmap;
    try {
      // `from-image` aplica a orientação do EXIF (foto de celular tirada "deitada")
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      return file;
    }
    try {
      const { width, height } = fitWithin(bitmap.width, bitmap.height);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) return file;
      // O JPEG não tem transparência: sem um fundo, as partes transparentes de um PNG ficariam pretas
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);
      const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
      return jpeg ?? file;
    } finally {
      bitmap.close();
    }
  }
}
