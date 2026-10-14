import { TestBed } from '@angular/core/testing';
import { ImageResizer, JPEG_QUALITY, MAX_IMAGE_SIDE, fitWithin } from './image-resizer';

describe('fitWithin', () => {
  it('reduz o lado maior para 1600 px, mantendo a proporção', () => {
    expect(MAX_IMAGE_SIDE).toBe(1600);
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200 });
  });

  it('não amplia imagem menor', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(1600, 900)).toEqual({ width: 1600, height: 900 });
  });
});

describe('ImageResizer', () => {
  let resizer: ImageResizer;
  // Canvas falso: o jsdom não desenha
  const drawImage = vi.fn();
  const fillRect = vi.fn();

  beforeEach(() => {
    resizer = TestBed.inject(ImageResizer);
    drawImage.mockReset();
    fillRect.mockReset();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
      fillRect,
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('desenha a foto no tamanho reduzido e devolve um JPEG com qualidade 0,85', async () => {
    const bitmap = { width: 4000, height: 3000, close: vi.fn() };
    const createImageBitmap = vi.fn().mockResolvedValue(bitmap);
    vi.stubGlobal('createImageBitmap', createImageBitmap);
    const jpeg = new Blob(['jpeg'], { type: 'image/jpeg' });
    let canvas: HTMLCanvasElement | undefined;
    const toBlob = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation(function (this: HTMLCanvasElement, callback: BlobCallback) {
        canvas = this;
        callback(jpeg);
      });
    const photo = new File(['foto grande'], 'foto.heic', { type: 'image/jpeg' });

    const result = await resizer.resize(photo);

    expect(result).toBe(jpeg);
    // A orientação do EXIF vale na hora de decodificar
    expect(createImageBitmap).toHaveBeenCalledWith(photo, { imageOrientation: 'from-image' });
    expect(canvas?.width).toBe(1600);
    expect(canvas?.height).toBe(1200);
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1600, 1200);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', JPEG_QUALITY);
    expect(JPEG_QUALITY).toBe(0.85);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it('se o navegador não decodifica o arquivo, devolve o original (o back-end valida)', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('formato não suportado')));
    const file = new File(['?'], 'foto.heic', { type: 'image/heic' });
    expect(await resizer.resize(file)).toBe(file);
  });
});
