import { describe, expect, it } from 'vitest';
import { ShareCodeTakenError } from '../src/share-code.js';
import {
  ClaimNotFoundError,
  ClaimNotYoursError,
  ClaimsProtectedError,
  DataRuleError,
  ItemNotFoundError,
  ListClosedError,
  QuantityUnavailableError,
} from '../src/store/errors.js';
import { toStoreError } from '../src/store/supabase.js';

// Erro como o PostgREST devolve um `raise exception` (código P0001) das funções e triggers do banco
const raised = (message: string) => ({ code: 'P0001', message, details: null, hint: null });

describe('toStoreError: erros do banco viram os erros do domínio, com a mesma mensagem', () => {
  it('claim_item: Quantidade indisponível, com o Remaining', () => {
    const error = toStoreError(raised('Quantidade indisponível. Restam apenas 3 unidade(s).'));
    expect(error).toBeInstanceOf(QuantityUnavailableError);
    expect(error).toBeInstanceOf(DataRuleError);
    expect((error as QuantityUnavailableError).remaining).toBe(3);
    expect(error.message).toBe('Quantidade indisponível. Restam apenas 3 unidade(s).');
  });

  it('claim_item: Remaining 0', () => {
    const error = toStoreError(raised('Quantidade indisponível. Restam apenas 0 unidade(s).'));
    expect((error as QuantityUnavailableError).remaining).toBe(0);
  });

  it('claim_item e reduce_claim: List Closed', () => {
    const error = toStoreError(raised('Esta lista foi encerrada.'));
    expect(error).toBeInstanceOf(ListClosedError);
    expect(error.message).toBe('Esta lista foi encerrada.');
  });

  it('trigger items_guard_needed: Needed abaixo do Claimed, com o Claimed', () => {
    const error = toStoreError(raised('Já há 4 unidade(s) escolhida(s). Cancele as escolhas antes.'));
    expect(error).toBeInstanceOf(ClaimsProtectedError);
    expect((error as ClaimsProtectedError).claimed).toBe(4);
    expect(error.message).toBe('Já há 4 unidade(s) escolhida(s). Cancele as escolhas antes.');
  });

  it('claim_item: Item não encontrado', () => {
    expect(toStoreError(raised('Item não encontrado.'))).toBeInstanceOf(ItemNotFoundError);
  });

  it('reduce_claim: Escolha não encontrada e token errado', () => {
    expect(toStoreError(raised('Escolha não encontrada.'))).toBeInstanceOf(ClaimNotFoundError);
    expect(toStoreError(raised('Você não pode alterar esta escolha.'))).toBeInstanceOf(ClaimNotYoursError);
  });

  it('unique em lists.share_code: ShareCodeTakenError', () => {
    const error = toStoreError({
      code: '23505',
      message: 'duplicate key value violates unique constraint "lists_share_code_key"',
      details: 'Key (share_code)=(abcdefghij012345) already exists.',
      hint: null,
    });
    expect(error).toBeInstanceOf(ShareCodeTakenError);
  });

  it('outros erros viram Error comum, com o código e a mensagem do banco', () => {
    const error = toStoreError({ code: '23514', message: 'new row violates check constraint "lists_title_check"', details: null, hint: null });
    expect(error).not.toBeInstanceOf(DataRuleError);
    expect(error.message).toContain('23514');
    expect(error.message).toContain('lists_title_check');
  });

  it('mensagem de raise exception desconhecida não vira erro de domínio', () => {
    const error = toStoreError(raised('Outra coisa.'));
    expect(error).not.toBeInstanceOf(DataRuleError);
    expect(error.message).toContain('Outra coisa.');
  });
});
