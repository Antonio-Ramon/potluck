import type { Request, Response } from 'express';
import multer from 'multer';
import sharp from 'sharp';

// Nome do campo do multipart que traz o arquivo
export const IMAGE_FIELD = 'image';
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
// Largura máxima da imagem gravada (a altura acompanha a proporção)
export const MAX_IMAGE_WIDTH = 1200;

const NOT_AN_IMAGE = { error: 'O arquivo precisa ser uma imagem.' };
const MISSING_IMAGE = { error: `Envie a imagem no campo "${IMAGE_FIELD}".` };
const TOO_LARGE = { error: 'A imagem pode ter até 10 MB.' };

class NotAnImageError extends Error {}

// Arquivo em memória (nada vai ao disco), um só, até 10 MB e só `image/*`
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new NotAnImageError());
  },
}).single(IMAGE_FIELD);

// Reencoda para WebP: `rotate()` aplica a orientação do EXIF, a largura cai para no máximo 1200 px
// (sem ampliar) e os metadados (EXIF, GPS, ICC, XMP) ficam para trás, porque o sharp só os copia se pedido.
// O `sharp` é a validação final: o tipo declarado no upload não prova que o conteúdo é uma imagem.
export async function toWebp(input: Buffer): Promise<Buffer> {
  return sharp(input)
    .rotate()
    .resize({ width: MAX_IMAGE_WIDTH, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
}

function runUpload(req: Request, res: Response): Promise<unknown> {
  return new Promise((resolve) => upload(req, res, (err: unknown) => resolve(err)));
}

// Recebe a imagem do multipart e devolve o WebP pronto para gravar.
// Em caso de erro, responde (400 ou 413) e devolve null.
export async function receiveImage(req: Request, res: Response): Promise<Buffer | null> {
  const err = await runUpload(req, res);
  if (err instanceof NotAnImageError) {
    res.status(400).json(NOT_AN_IMAGE);
    return null;
  }
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json(TOO_LARGE);
    return null;
  }
  // Campo com outro nome, mais de um arquivo ou multipart malformado
  if (err || !req.file) {
    res.status(400).json(MISSING_IMAGE);
    return null;
  }
  try {
    return await toWebp(req.file.buffer);
  } catch {
    res.status(400).json(NOT_AN_IMAGE);
    return null;
  }
}
