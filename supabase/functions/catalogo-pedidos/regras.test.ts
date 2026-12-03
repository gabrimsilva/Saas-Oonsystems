import { assertEquals, assertThrows } from 'jsr:@std/assert@1'
import { ErroCliente, formasAceitas, formatarTelefone, precoCatalogo, validarEntradaCriar } from './regras.ts'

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
    { produto_id: PROD, variante_id: VAR, quantidade: 4, pizza: null },
    { produto_id: PROD, variante_id: null, quantidade: 1, pizza: null },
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
