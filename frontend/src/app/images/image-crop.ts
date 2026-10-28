import { ChangeDetectionStrategy, Component, Injectable, computed, inject, signal, viewChild } from '@angular/core';
import { ImageCropperComponent, ImageTransform } from 'ngx-image-cropper';
import { firstValueFrom } from 'rxjs';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { MinusOutline, PlusOutline } from '@ant-design/icons-angular/icons';
import { NzIconModule, provideNzIconsPatch } from 'ng-zorro-antd/icon';
import { NZ_MODAL_DATA, NzModalRef, NzModalService } from 'ng-zorro-antd/modal';

export const CROP_QUALITY = 92;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const ZOOM_STEP = 0.25;

export interface ImageCropData {
  file: File;
  aspectRatio: number;
}

export interface ImageCropOptions {
  title: string;
  aspectRatio: number;
}

// "foto.png" vira "foto.jpg": o recorte sai sempre em JPEG
export function croppedName(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, '');
  return `${base || 'imagem'}.jpg`;
}

@Component({
  selector: 'app-image-crop-modal',
  imports: [ImageCropperComponent, NzAlertModule, NzButtonModule, NzIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideNzIconsPatch([MinusOutline, PlusOutline])],
  template: `
    @if (failed()) {
      <nz-alert
        nzType="error"
        nzShowIcon
        nzMessage="Não foi possível abrir essa imagem. Escolha um arquivo JPG ou PNG."
      />
    } @else {
      <p class="hint">
        Arraste a moldura e ajuste o tamanho para escolher a parte da imagem que vai aparecer. Para mover a própria
        imagem, arraste por fora da moldura.
      </p>
      <image-cropper
        [imageFile]="data.file"
        [maintainAspectRatio]="true"
        [aspectRatio]="data.aspectRatio"
        [transform]="transform()"
        [allowMoveImage]="true"
        [imageQuality]="quality"
        [backgroundColor]="'#fff'"
        [disabled]="busy()"
        format="jpeg"
        (transformChange)="transform.set($event)"
        (loadImageFailed)="failed.set(true)"
      />
      <div class="zoom">
        <button
          nz-button
          type="button"
          nzShape="circle"
          aria-label="Menos zoom"
          [disabled]="busy() || scale() <= minZoom"
          (click)="zoom(-step)"
        >
          <nz-icon nzType="minus" aria-hidden="true" />
        </button>
        <span class="zoom-value" aria-live="polite">Zoom {{ zoomLabel() }}</span>
        <button
          nz-button
          type="button"
          nzShape="circle"
          aria-label="Mais zoom"
          [disabled]="busy() || scale() >= maxZoom"
          (click)="zoom(step)"
        >
          <nz-icon nzType="plus" aria-hidden="true" />
        </button>
      </div>
    }
    <div class="actions">
      <button nz-button type="button" [disabled]="busy()" (click)="cancel()">Cancelar</button>
      <button nz-button nzType="primary" type="button" [nzLoading]="busy()" [disabled]="failed()" (click)="confirm()">
        Usar recorte
      </button>
    </div>
  `,
  styleUrl: './image-crop.less',
})
export class ImageCropModal {
  protected readonly data = inject<ImageCropData>(NZ_MODAL_DATA);
  private readonly ref = inject<NzModalRef<ImageCropModal, File>>(NzModalRef);
  private readonly cropper = viewChild(ImageCropperComponent);

  protected readonly quality = CROP_QUALITY;
  protected readonly minZoom = MIN_ZOOM;
  protected readonly maxZoom = MAX_ZOOM;
  protected readonly step = ZOOM_STEP;
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);
  protected readonly transform = signal<ImageTransform>({ scale: MIN_ZOOM, translateUnit: 'px' });
  protected readonly scale = computed(() => this.transform().scale ?? MIN_ZOOM);
  protected readonly zoomLabel = computed(() => `${Math.round(this.scale() * 100)}%`);

  protected zoom(delta: number) {
    this.transform.update((transform) => ({
      ...transform,
      scale: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (transform.scale ?? MIN_ZOOM) + delta)),
    }));
  }

  protected cancel() {
    this.ref.close();
  }

  protected async confirm() {
    const cropper = this.cropper();
    if (!cropper || this.busy() || this.failed()) return;
    this.busy.set(true);
    try {
      const cropped = await cropper.crop('blob');
      const blob = cropped?.blob;
      if (!blob) {
        this.failed.set(true);
        return;
      }
      this.ref.close(new File([blob], croppedName(this.data.file.name), { type: blob.type || 'image/jpeg' }));
    } finally {
      this.busy.set(false);
    }
  }
}

// Abre o modal de recorte com a proporção da imagem e devolve o recorte, ou null se o Host cancelou
@Injectable()
export class ImageCropService {
  private readonly modal = inject(NzModalService);

  async crop(file: File, { title, aspectRatio }: ImageCropOptions): Promise<File | null> {
    const ref = this.modal.create<ImageCropModal, ImageCropData, File>({
      nzTitle: title,
      nzContent: ImageCropModal,
      nzData: { file, aspectRatio },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false,
      nzCentered: true,
      nzWidth: 640,
      nzClassName: 'pl-modal',
      nzWrapClassName: 'pl-modal-wrap',
    });
    const result = await firstValueFrom(ref.afterClose);
    return result ?? null;
  }
}
