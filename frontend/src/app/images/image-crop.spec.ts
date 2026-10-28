import { Component, forwardRef, input, output } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NZ_MODAL_DATA, NzModalRef } from 'ng-zorro-antd/modal';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { ImageCropperComponent, ImageCroppedEvent, ImageTransform } from 'ngx-image-cropper';
import { GLOBAL_ICONS } from '../icons';
import { ImageCropModal, MAX_ZOOM, MIN_ZOOM, ZOOM_STEP, croppedName } from './image-crop';

// Ao ser importada, a biblioteca cria um Blob com Uint8Array, o que o jsdom não aceita (no navegador funciona)
vi.mock('ngx-image-cropper', () => ({ ImageCropperComponent: class ImageCropperComponent {} }));

// O recorte de verdade usa canvas, que o jsdom também não tem: o componente da biblioteca é trocado por este,
// que responde pelo mesmo token para o viewChild do modal encontrá-lo
@Component({
  selector: 'image-cropper',
  template: '',
  providers: [{ provide: ImageCropperComponent, useExisting: forwardRef(() => FakeCropper) }],
})
class FakeCropper {
  readonly imageFile = input<File>();
  readonly aspectRatio = input<number>();
  readonly maintainAspectRatio = input<boolean>();
  readonly transform = input<ImageTransform>();
  readonly allowMoveImage = input<boolean>();
  readonly transformChange = output<ImageTransform>();
  readonly imageQuality = input<number>();
  readonly backgroundColor = input<string>();
  readonly format = input<string>();
  readonly disabled = input<boolean>();
  readonly loadImageFailed = output<void>();
  result: ImageCroppedEvent | null = { blob: new Blob(['recorte'], { type: 'image/jpeg' }) } as ImageCroppedEvent;

  crop() {
    return Promise.resolve(this.result);
  }
}

describe('croppedName', () => {
  it('troca a extensão por .jpg', () => {
    expect(croppedName('foto.png')).toBe('foto.jpg');
    expect(croppedName('minha.foto.HEIC')).toBe('minha.foto.jpg');
    expect(croppedName('sem-extensao')).toBe('sem-extensao.jpg');
    expect(croppedName('.png')).toBe('imagem.jpg');
  });
});

describe('ImageCropModal', () => {
  const FILE = new File(['foto grande'], 'foto.png', { type: 'image/png' });
  let close: ReturnType<typeof vi.fn>;

  function open() {
    close = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideNzIcons(GLOBAL_ICONS),
        { provide: NZ_MODAL_DATA, useValue: { file: FILE, aspectRatio: 16 / 9 } },
        { provide: NzModalRef, useValue: { close } },
      ],
    });
    TestBed.overrideComponent(ImageCropModal, {
      remove: { imports: [ImageCropperComponent] },
      add: { imports: [FakeCropper] },
    });
    const fixture = TestBed.createComponent(ImageCropModal);
    fixture.detectChanges();
    return fixture;
  }

  const button = (root: HTMLElement, text: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;
  const labelled = (root: HTMLElement, label: string) => root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

  it('passa o arquivo e a proporção da capa para o recorte', () => {
    const fixture = open();
    const cropper = fixture.debugElement.children.find((c) => c.name === 'image-cropper')!.componentInstance as FakeCropper;
    expect(cropper.imageFile()).toBe(FILE);
    expect(cropper.aspectRatio()).toBe(16 / 9);
    expect(cropper.maintainAspectRatio()).toBe(true);
  });

  it('"Usar recorte" fecha com o recorte em JPEG, com o nome do arquivo', async () => {
    const fixture = open();
    const root = fixture.nativeElement as HTMLElement;
    button(root, 'Usar recorte').click();
    await fixture.whenStable();
    expect(close).toHaveBeenCalledTimes(1);
    const file = close.mock.calls[0]![0] as File;
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe('foto.jpg');
    expect(file.type).toBe('image/jpeg');
    expect(await file.text()).toBe('recorte');
  });

  it('"Cancelar" fecha sem arquivo', () => {
    const fixture = open();
    button(fixture.nativeElement, 'Cancelar').click();
    expect(close).toHaveBeenCalledWith();
  });

  it('o zoom sobe e desce de 25 em 25%, dentro dos limites', () => {
    const fixture = open();
    const root = fixture.nativeElement as HTMLElement;
    const label = () => root.querySelector('.zoom-value')!.textContent!.trim();
    const cropper = fixture.debugElement.children.find((c) => c.name === 'image-cropper')!.componentInstance as FakeCropper;

    expect(label()).toBe('Zoom 100%');
    expect(labelled(root, 'Menos zoom').disabled).toBe(true);
    labelled(root, 'Mais zoom').click();
    fixture.detectChanges();
    expect(label()).toBe('Zoom 125%');
    expect(cropper.transform()).toEqual({ scale: MIN_ZOOM + ZOOM_STEP, translateUnit: 'px' });

    for (let i = 0; i < 20; i++) {
      if (labelled(root, 'Mais zoom').disabled) break;
      labelled(root, 'Mais zoom').click();
      fixture.detectChanges();
    }
    expect(label()).toBe(`Zoom ${MAX_ZOOM * 100}%`);
    expect(labelled(root, 'Mais zoom').disabled).toBe(true);
  });

  it('a imagem pode ser arrastada, e o zoom mantém a posição em que ela ficou', () => {
    const fixture = open();
    const root = fixture.nativeElement as HTMLElement;
    const cropper = fixture.debugElement.children.find((c) => c.name === 'image-cropper')!.componentInstance as FakeCropper;
    expect(cropper.allowMoveImage()).toBe(true);
    expect(cropper.transform()?.translateUnit).toBe('px');

    cropper.transformChange.emit({ scale: 1, translateH: 40, translateV: -120, translateUnit: 'px' });
    fixture.detectChanges();
    expect(cropper.transform()).toEqual({ scale: 1, translateH: 40, translateV: -120, translateUnit: 'px' });

    labelled(root, 'Mais zoom').click();
    fixture.detectChanges();
    expect(cropper.transform()).toEqual({ scale: 1.25, translateH: 40, translateV: -120, translateUnit: 'px' });
  });

  it('arquivo que não abre mostra o erro e não deixa usar o recorte', () => {
    const fixture = open();
    const root = fixture.nativeElement as HTMLElement;
    const cropper = fixture.debugElement.children.find((c) => c.name === 'image-cropper')!.componentInstance as FakeCropper;
    cropper.loadImageFailed.emit();
    fixture.detectChanges();
    expect(root.querySelector('image-cropper')).toBeNull();
    expect(root.textContent).toContain('Não foi possível abrir essa imagem.');
    expect(button(root, 'Usar recorte').disabled).toBe(true);
  });

  it('se o recorte não devolve imagem, mostra o erro e não fecha', async () => {
    const fixture = open();
    const root = fixture.nativeElement as HTMLElement;
    const cropper = fixture.debugElement.children.find((c) => c.name === 'image-cropper')!.componentInstance as FakeCropper;
    cropper.result = null;
    button(root, 'Usar recorte').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(close).not.toHaveBeenCalled();
    expect(root.textContent).toContain('Não foi possível abrir essa imagem.');
  });
});
