import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { ClaimRef, PublicList } from '../api-types';
import { GuestDeviceService } from './guest-device.service';

// Resposta do Claim: o token de Cancellation só vem aqui, uma única vez (regra 19)
interface ClaimCreated {
  claimId: string;
  cancelToken: string;
}

// List vista pelo Share link (rotas públicas, em snake_case) e os Claims do Guest
@Injectable({ providedIn: 'root' })
export class PublicListService {
  private readonly http = inject(HttpClient);
  private readonly device = inject(GuestDeviceService);

  // Cabeçalho e Items na ordem do Guest (regra 10). Link inválido ou trocado = 404.
  load(shareCode: string): Promise<PublicList> {
    return firstValueFrom(this.http.get<PublicList>(`/api/public/lists/${shareCode}`));
  }

  // Claim com o nome salvo no aparelho; o token fica guardado para o "−1"/"Desfazer"
  async claim(shareCode: string, itemId: string, guestName: string, quantity: number): Promise<void> {
    const created = await firstValueFrom(
      this.http.post<ClaimCreated>(`/api/public/lists/${shareCode}/items/${itemId}/claims`, { guestName, quantity }),
    );
    this.device.saveClaim(created.claimId, created.cancelToken);
  }

  // Reduction do Guest ("−1"/"Desfazer"): tira 1 unidade de um Claim deste aparelho.
  // Na última unidade o Claim é apagado (Cancellation), e o token sai do aparelho.
  async reduce(claim: ClaimRef): Promise<void> {
    const cancelToken = this.device.cancelToken(claim.id);
    await firstValueFrom(this.http.post(`/api/public/claims/${claim.id}/reduce`, { cancelToken }));
    if (claim.quantity <= 1) this.device.forgetClaim(claim.id);
  }
}
