// Regras de dados que o banco impõe (raise exception nas funções e triggers do briefing, seção 5).
// O Store lança estes erros com a mesma mensagem do banco; as rotas respondem 409 com ela.
export class DataRuleError extends Error {}

// claim_item: a quantidade passa do Remaining (ou é menor que 1)
export class QuantityUnavailableError extends DataRuleError {
  constructor(readonly remaining: number) {
    super(`Quantidade indisponível. Restam apenas ${remaining} unidade(s).`);
  }
}

// claim_item e reduce_claim (Guest): a List está Closed
export class ListClosedError extends DataRuleError {
  constructor() {
    super('Esta lista foi encerrada.');
  }
}

// Proteção dos Claims (regra 11): Needed abaixo do Claimed, ou Item com Claims apagado
export class ClaimsProtectedError extends DataRuleError {
  constructor(readonly claimed: number) {
    super(`Já há ${claimed} unidade(s) escolhida(s). Cancele as escolhas antes.`);
  }
}

// claim_item: o Item não existe (ou não é da List). Não é regra de dados: a rota responde 404.
export class ItemNotFoundError extends Error {
  constructor() {
    super('Item não encontrado.');
  }
}

// reduce_claim: o Claim não existe (ou já foi apagado). A rota responde 404.
export class ClaimNotFoundError extends Error {
  constructor() {
    super('Escolha não encontrada.');
  }
}

// reduce_claim: token de Cancellation ausente ou de outro aparelho. A rota responde 403.
export class ClaimNotYoursError extends Error {
  constructor() {
    super('Você não pode alterar esta escolha.');
  }
}
