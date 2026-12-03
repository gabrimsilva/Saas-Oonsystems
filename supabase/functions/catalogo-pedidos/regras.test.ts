import { assertEquals, assertThrows } from 'jsr:@std/assert@1'
import { conferirEstoque, conferirTroco, ErroCliente, formasAceitas, formatarTelefone, precoCatalogo, resolverAtendimento, validarEntradaCriar, type ConfigDelivery } from './regras.ts'

const ESTAB = '11111111-1111-4111-8111-111111111111'
const PROD = '22222222-2222-4222-8222-222222222222'
const VAR = '33333333-3333-4333-8333-333333333333'

const base = () => ({
  estabelecimento_id: ESTAB,
  forma_pagamento: 'pix',
  cliente: { nome: '  Maria   da Silva ', telefone: '(41) 99999-8888' },
  itens: [{ produto_id: PROD, quantidade: 2 }],
})

Deno.test('normaliza nome e telefone', () => {
  const e = validarEntradaCriar(base())
  assertEquals(e.nome, 'Maria da Silva')
  assertEquals(e.telefone, '41999998888')
  assertEquals(e.estabelecimentoId, ESTAB)
})

Deno.test('agrupa itens repetidos do mesmo produto e variante', () => {
  const e = validarEntradaCriar({
    ...base(),
    itens: [
      { produto_id: PROD, variante_id: VAR, quantidade: 1 },
      { produto_id: PROD, variante_id: VAR, quantidade: 3 },
      { produto_id: PROD, quantidade: 1 },
    ],
  })
  assertEquals(e.itens, [
    { produto_id: PROD, variante_id: VAR, quantidade: 4, pizza: null, combo: null, complementos: null },
    { produto_id: PROD, variante_id: null, quantidade: 1, pizza: null, combo: null, complementos: null },
  ])
})

Deno.test('recusa entrada inválida', () => {
  assertThrows(() => validarEntradaCriar({ ...base(), estabelecimento_id: 'x' }), ErroCliente, 'Loja inválida')
  assertThrows(() => validarEntradaCriar({ ...base(), forma_pagamento: 'boleto' }), ErroCliente, 'Forma de pagamento')
  assertThrows(() => validarEntradaCriar({ ...base(), itens: [] }), ErroCliente, 'vazio')
  assertThrows(() => validarEntradaCriar({ ...base(), itens: [{ produto_id: PROD, quantidade: 0 }] }), ErroCliente, 'Quantidade')
  assertThrows(() => validarEntradaCriar({ ...base(), itens: [{ produto_id: PROD, quantidade: 1.5 }] }), ErroCliente, 'Quantidade')
  assertThrows(() => validarEntradaCriar({ ...base(), itens: [{ produto_id: 'abc', quantidade: 1 }] }), ErroCliente, 'Item inválido')
  assertThrows(() => validarEntradaCriar({ ...base(), cliente: { nome: 'Jo', telefone: '41999998888' } }), ErroCliente, 'nome')
  assertThrows(() => validarEntradaCriar({ ...base(), cliente: { nome: 'Maria', telefone: '123' } }), ErroCliente, 'Telefone')
  assertThrows(
    () => validarEntradaCriar({ ...base(), cliente: { nome: 'Maria', telefone: '41999998888', email: 'x@' } }),
    ErroCliente,
    'E-mail',
  )
})

Deno.test('preço do catálogo usa o promocional quando houver', () => {
  assertEquals(precoCatalogo({ preco: 50, preco_promocional: 39.9 }), 39.9)
  assertEquals(precoCatalogo({ preco: '50.00', preco_promocional: '0' }), 50)
  assertEquals(precoCatalogo({ preco: 50, preco_promocional: null }), 50)
  assertEquals(precoCatalogo({ preco: null, preco_promocional: null }), 0)
})

Deno.test('preço online vale no varejo e o de atacado no modo atacado', () => {
  const p = { preco: 50, preco_promocional: 45, preco_online: 48, preco_atacado: 30 }
  assertEquals(precoCatalogo(p, 'varejo'), 48)
  assertEquals(precoCatalogo(p, 'atacado'), 30)
  // Sem preço de atacado, o atacado usa o preço de varejo do catálogo
  assertEquals(precoCatalogo({ ...p, preco_atacado: null }, 'atacado'), 48)
  assertEquals(precoCatalogo({ preco: 50, preco_promocional: 45 }, 'atacado'), 45)
})

Deno.test('tipo de venda: só "atacado" explícito vira atacado', () => {
  assertEquals(validarEntradaCriar({ ...base(), tipo_venda: 'atacado' }).tipoVenda, 'atacado')
  assertEquals(validarEntradaCriar({ ...base(), tipo_venda: 'x' }).tipoVenda, 'varejo')
  assertEquals(validarEntradaCriar(base()).tipoVenda, 'varejo')
})

const cfg = (parcial: Record<string, unknown>) => ({
  pedidos_ativos: true,
  pagamento_online: false,
  pix: true,
  credito: true,
  debito: true,
  max_parcelas: 1,
  atacado_ativo: false,
  atacado_pedido_minimo: 0,
  ...parcial,
})

Deno.test('com cobrança online valem só as formas online ligadas (sem dinheiro)', () => {
  assertEquals(formasAceitas(cfg({ pagamento_online: true, debito: false }), null), ['pix', 'cartao_credito'])
})

Deno.test('sem cobrança online valem as formas de Configurações > Pagamento', () => {
  assertEquals(formasAceitas(cfg({}), '["dinheiro","pix","cartao_vr"]'), ['pix', 'dinheiro'])
  // Sem configuração (ou inválida) aceita todas
  assertEquals(formasAceitas(cfg({}), null), ['pix', 'dinheiro', 'cartao_debito', 'cartao_credito'])
  assertEquals(formasAceitas(cfg({}), 'lixo'), ['pix', 'dinheiro', 'cartao_debito', 'cartao_credito'])
})

Deno.test('formata telefone', () => {
  assertEquals(formatarTelefone('41999998888'), '(41) 99999-8888')
  assertEquals(formatarTelefone('4133334444'), '(41) 3333-4444')
  assertEquals(formatarTelefone('5541999998888'), '(41) 99999-8888')
})

// ---------------------------------------------------------------- pizza
const TAM = '44444444-4444-4444-8444-444444444444'
const S1 = '55555555-5555-4555-8555-555555555551'
const S2 = '55555555-5555-4555-8555-555555555552'
const AD = '66666666-6666-4666-8666-666666666666'

Deno.test('pizza: aceita o formato e agrupa pizzas iguais em qualquer ordem', () => {
  const pizza = (sabores: string[]) => ({ tamanho_id: TAM, sabores, adicionais: [{ id: AD, quantidade: 2 }], observacoes: ' bem assada ' })
  const e = validarEntradaCriar({
    ...base(),
    itens: [
      { produto_id: PROD, quantidade: 1, pizza: pizza([S1, S2]) },
      { produto_id: PROD, quantidade: 2, pizza: pizza([S2, S1]) },
      { produto_id: PROD, quantidade: 1 },
    ],
  })
  assertEquals(e.itens.length, 2)
  assertEquals(e.itens[0].quantidade, 3)
  assertEquals(e.itens[0].pizza?.observacoes, 'bem assada')
  assertEquals(e.itens[0].pizza?.borda_id, null)
  assertEquals(e.itens[1].pizza, null)
})

Deno.test('pizza: recusa formato inválido (o preço nunca vem do navegador)', () => {
  const comPizza = (pizza: unknown, extra = {}) => ({ ...base(), itens: [{ produto_id: PROD, quantidade: 1, pizza, ...extra }] })
  assertThrows(() => validarEntradaCriar(comPizza({ tamanho_id: 'x', sabores: [S1] })), ErroCliente)
  assertThrows(() => validarEntradaCriar(comPizza({ tamanho_id: TAM, sabores: [] })), ErroCliente)
  assertThrows(() => validarEntradaCriar(comPizza({ tamanho_id: TAM, sabores: [S1, 'nao-uuid'] })), ErroCliente)
  assertThrows(() => validarEntradaCriar(comPizza({ tamanho_id: TAM, sabores: [S1], adicionais: [{ id: AD, quantidade: 0 }] })), ErroCliente)
  assertThrows(() => validarEntradaCriar(comPizza({ tamanho_id: TAM, sabores: [S1], observacoes: 'x'.repeat(501) })), ErroCliente)
  assertThrows(() => validarEntradaCriar(comPizza({ tamanho_id: TAM, sabores: [S1] }, { variante_id: VAR })), ErroCliente)
  assertThrows(() => validarEntradaCriar({ ...base(), itens: [{ produto_id: PROD, quantidade: 100, pizza: { tamanho_id: TAM, sabores: [S1] } }] }), ErroCliente)
  // Campos de preço enviados são ignorados
  const e = validarEntradaCriar(comPizza({ tamanho_id: TAM, sabores: [S1], preco: 0.01, preco_unitario: 0.01 }))
  assertEquals(Object.keys(e.itens[0].pizza!).sort(), ['adicionais', 'borda_id', 'observacoes', 'removidos', 'sabores', 'tamanho_id'])
})


// ---------------------------------------------------------------- delivery
const BAIRRO = '77777777-7777-4777-8777-777777777777'
const cfgDelivery = (p: Partial<ConfigDelivery> = {}): ConfigDelivery => ({
  aceita_entrega: true, aceita_retirada: true, tipo_taxa: 'fixa', taxa_fixa: 7, pedido_minimo_entrega: 30,
  previsao_entrega_min: 45, previsao_retirada_min: 20, bloquear_fora_horario: true, pausado: false, mensagem_pausa: null,
  aberto_agora: true, bairros: [{ id: BAIRRO, nome: 'Centro', taxa: '5.50' }], ...p,
})
const end = { cep: '80000000', rua: 'Rua A', numero: '10', bairro: 'centro', bairro_id: BAIRRO, cidade: 'Curitiba', uf: 'PR', complemento: null, referencia: 'Portão azul' }

Deno.test('delivery: sem o módulo, tudo é retirada sem taxa (como hoje)', () => {
  const r = resolverAtendimento(null, { atendimento: 'entrega', endereco: end }, 10)
  assertEquals(r, { atendimento: 'retirada', taxa: 0, previsao: 'Retirada no local', endereco: null })
  // E o formulário antigo (sem atendimento) continua válido
  const e = validarEntradaCriar(base())
  assertEquals(e.atendimento, 'retirada')
  assertEquals(e.endereco, null)
})

Deno.test('delivery: taxa fixa, previsão e pedido mínimo', () => {
  const r = resolverAtendimento(cfgDelivery(), { atendimento: 'entrega', endereco: end }, 40)
  assertEquals(r.taxa, 7)
  assertEquals(r.previsao, 'Entrega em até 45 min')
  assertThrows(() => resolverAtendimento(cfgDelivery(), { atendimento: 'entrega', endereco: end }, 29.99), ErroCliente, 'pedido mínimo')
  // Retirada não tem mínimo nem taxa
  assertEquals(resolverAtendimento(cfgDelivery(), { atendimento: 'retirada', endereco: null }, 5).taxa, 0)
})

Deno.test('delivery: taxa por bairro usa o bairro e o nome da loja; bairro fora da lista é recusado', () => {
  const r = resolverAtendimento(cfgDelivery({ tipo_taxa: 'bairro' }), { atendimento: 'entrega', endereco: end }, 40)
  assertEquals(r.taxa, 5.5)
  assertEquals(r.endereco?.bairro, 'Centro')
  assertThrows(() => resolverAtendimento(cfgDelivery({ tipo_taxa: 'bairro' }), { atendimento: 'entrega', endereco: { ...end, bairro_id: null } }, 40), ErroCliente, 'bairros atendidos')
})

Deno.test('delivery: endereço incompleto, modalidade desligada, loja fechada ou pausada', () => {
  assertThrows(() => resolverAtendimento(cfgDelivery(), { atendimento: 'entrega', endereco: { ...end, numero: '' } }, 40), ErroCliente, 'número')
  assertThrows(() => resolverAtendimento(cfgDelivery(), { atendimento: 'entrega', endereco: null }, 40), ErroCliente, 'endereço')
  assertThrows(() => resolverAtendimento(cfgDelivery({ aceita_entrega: false }), { atendimento: 'entrega', endereco: end }, 40), ErroCliente, 'não faz entregas')
  assertThrows(() => resolverAtendimento(cfgDelivery({ aceita_retirada: false }), { atendimento: 'retirada', endereco: null }, 40), ErroCliente, 'retirada')
  assertThrows(() => resolverAtendimento(cfgDelivery({ aberto_agora: false }), { atendimento: 'retirada', endereco: null }, 40), ErroCliente, 'fechada')
  // Fora do horário sem bloqueio: aceita
  assertEquals(resolverAtendimento(cfgDelivery({ aberto_agora: false, bloquear_fora_horario: false }), { atendimento: 'retirada', endereco: null }, 40).atendimento, 'retirada')
  assertThrows(() => resolverAtendimento(cfgDelivery({ pausado: true, mensagem_pausa: 'Voltamos às 19h' }), { atendimento: 'retirada', endereco: null }, 40), ErroCliente, 'Voltamos às 19h')
})

Deno.test('delivery: troco só em dinheiro e precisa cobrir o total', () => {
  const comTroco = validarEntradaCriar({ ...base(), forma_pagamento: 'dinheiro', troco: { precisa: true, valor: 50 } })
  assertEquals(comTroco.troco, { precisa: true, valor: 50 })
  assertEquals(validarEntradaCriar({ ...base(), forma_pagamento: 'pix', troco: { precisa: true, valor: 50 } }).troco.precisa, false)
  assertThrows(() => validarEntradaCriar({ ...base(), forma_pagamento: 'dinheiro', troco: { precisa: true } }), ErroCliente, 'troco')
  conferirTroco({ precisa: true, valor: 50 }, 50)
  assertThrows(() => conferirTroco({ precisa: true, valor: 40 }, 47), ErroCliente, 'maior ou igual')
})

Deno.test('delivery: endereço com CEP ou UF inválidos é recusado', () => {
  assertThrows(() => validarEntradaCriar({ ...base(), atendimento: 'entrega', endereco: { ...end, cep: '123' } }), ErroCliente, 'CEP')
  assertThrows(() => validarEntradaCriar({ ...base(), atendimento: 'entrega', endereco: { ...end, uf: 'Paraná' } }), ErroCliente, 'UF')
})

// ---------------------------------------------------------------- combos
const COMBO = '88888888-8888-4888-8888-888888888888'
const ITEM = '99999999-9999-4999-8999-999999999999'

Deno.test('combo: aceita o formato e junta combos iguais', () => {
  const combo = (sabores: string[]) => ({ itens: [{ item_id: ITEM, pizzas: [{ sabores, observacoes: '' }] }] })
  const e = validarEntradaCriar({ ...base(), itens: [
    { produto_id: COMBO, quantidade: 1, combo: combo([S1, S2]) },
    { produto_id: COMBO, quantidade: 1, combo: combo([S2, S1]) },
  ] })
  assertEquals(e.itens.length, 1)
  assertEquals(e.itens[0].quantidade, 2)
  assertEquals(e.itens[0].combo?.combo_id, COMBO)
})

Deno.test('combo fechado: recusa borda e adicionais; preço nunca vem do navegador', () => {
  const comCombo = (combo: unknown) => ({ ...base(), itens: [{ produto_id: COMBO, quantidade: 1, combo }] })
  assertThrows(() => validarEntradaCriar(comCombo({ itens: [{ item_id: ITEM, pizzas: [{ sabores: [S1], borda_id: S2 }] }] })), ErroCliente, 'não tem borda')
  assertThrows(() => validarEntradaCriar(comCombo({ itens: [{ item_id: ITEM, pizzas: [{ sabores: [S1], adicionais: [{ id: AD, quantidade: 1 }] }] }] })), ErroCliente, 'não tem borda')
  assertThrows(() => validarEntradaCriar(comCombo({ itens: [{ item_id: 'x' }] })), ErroCliente)
  const e = validarEntradaCriar(comCombo({ preco: 0.01, itens: [{ item_id: ITEM, escolhas: [S1] }] }))
  assertEquals(Object.keys(e.itens[0].combo!).sort(), ['combo_id', 'itens'])
})

const OP1 = '44444444-4444-4444-8444-444444444441'
const OP2 = '44444444-4444-4444-8444-444444444442'

Deno.test('complementos: junta escolhas iguais em qualquer ordem e separa observações diferentes', () => {
  const e = validarEntradaCriar({
    ...base(),
    itens: [
      { produto_id: PROD, quantidade: 1, complementos: { escolhas: [{ opcao_id: OP1, quantidade: 2 }, { opcao_id: OP2 }], observacao: ' sem cebola ' } },
      { produto_id: PROD, quantidade: 2, complementos: { escolhas: [{ opcao_id: OP2, quantidade: 1 }, { opcao_id: OP1, quantidade: 2 }], observacao: 'sem cebola' } },
      { produto_id: PROD, quantidade: 1, complementos: { escolhas: [{ opcao_id: OP2 }], observacao: '' } },
      { produto_id: PROD, quantidade: 1 },
    ],
  })
  assertEquals(e.itens.length, 3)
  assertEquals(e.itens[0].quantidade, 3)
  const c = e.itens[0].complementos!
  assertEquals([...c.escolhas].sort((a, b) => a.opcao_id.localeCompare(b.opcao_id)), [{ opcao_id: OP1, quantidade: 2 }, { opcao_id: OP2, quantidade: 1 }])
  assertEquals(c.observacao, 'sem cebola')
  assertEquals(e.itens[2].complementos, null)
})

Deno.test('complementos: recusa formato inválido (preço e regras são do banco)', () => {
  const item = (complementos: unknown) => ({ ...base(), itens: [{ produto_id: PROD, quantidade: 1, complementos }] })
  assertThrows(() => validarEntradaCriar(item({ escolhas: [{ opcao_id: 'x' }] })), ErroCliente, 'Complementos inválidos')
  assertThrows(() => validarEntradaCriar(item({ escolhas: [{ opcao_id: OP1 }, { opcao_id: OP1 }] })), ErroCliente, 'Complementos inválidos')
  assertThrows(() => validarEntradaCriar(item({ escolhas: [{ opcao_id: OP1, quantidade: 0 }] })), ErroCliente, 'Complementos inválidos')
  assertThrows(() => validarEntradaCriar(item({ escolhas: [], observacao: 'a'.repeat(201) })), ErroCliente, '200 caracteres')
  assertThrows(() => validarEntradaCriar({ ...base(), itens: [{ produto_id: PROD, quantidade: 1, pizza: { tamanho_id: OP1, sabores: [OP2] }, complementos: { escolhas: [] } }] }), ErroCliente, 'Item inválido')
})

Deno.test('estoque: soma linhas do mesmo saldo (complementos diferentes e produtos de combo)', () => {

  conferirEstoque([
    { chave: 'p:x', rotulo: 'X-Burger', quantidade: 2, disponivel: 5 },
    { chave: 'p:x', rotulo: 'X-Burger', quantidade: 3, disponivel: 5 },
    { chave: 'p:sem', rotulo: 'Água', quantidade: 99, disponivel: null },
  ])
  assertThrows(() => conferirEstoque([
    { chave: 'p:coca', rotulo: 'Coca 2L', quantidade: 1, disponivel: 1 },
    { chave: 'p:coca', rotulo: 'Coca 2L', quantidade: 1, disponivel: 1 },
  ]), ErroCliente, 'Disponível: 1')
  assertThrows(() => conferirEstoque([{ chave: 'v:a', rotulo: 'Camisa (P)', quantidade: 1, disponivel: -2 }]), ErroCliente, 'esgotado')
})
