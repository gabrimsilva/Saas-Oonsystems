// Edge function: pedidos do catálogo público, com ou sem Mercado Pago Checkout Pro.
//
// POST { action: 'criar', ... }     → valida, calcula preços no servidor e grava o pedido. Se a loja
//                                     cobra online (pagamento_online), o pedido fica em
//                                     "Aguardando pagamento" e é criada a preferência do Checkout Pro;
//                                     senão vai direto para o Kanban ("Pedido criado").
// POST { action: 'confirmar', ... } → consulta o pagamento no Mercado Pago e atualiza o pedido
// POST { action: 'meus_pedidos' }  → pedidos do catálogo de um telefone nesta loja (últimos 90 dias)
// POST { action: 'avaliar' }       → avaliação pública da loja (validada e limitada por IP)
// POST ?webhook=1&e=<estab_id>     → notificação do Mercado Pago (mesmo processamento do 'confirmar')
//
// Deploy com verify_jwt = false: o webhook do Mercado Pago não envia JWT. Nenhuma
// informação vinda do cliente é confiada: preços, estoque e status do pagamento
// são sempre lidos do banco e da API do Mercado Pago.
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { lerConfig, lerCredenciaisMercadoPago } from '../_shared/configEstabelecimento.ts'
import {
  centavos,
  ErroCliente,
  formasAceitas,
  formatarTelefone,
  conferirTroco,
  conferirEstoque,
  type DemandaEstoque,
  precoCatalogo,
  resolverAtendimento,
  UUID_RE,
  type ConfigDelivery,
  validarEntradaCriar,
  type ConfigPublica,
  type FormaOnline,
} from './regras.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const MP_API = 'https://api.mercadopago.com'
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function admin(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
}

async function mp<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${MP_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    console.error('Mercado Pago erro', res.status, path, JSON.stringify(body))
    throw new Error(`Mercado Pago respondeu ${res.status}: ${body?.message ?? 'erro'}`)
  }
  return body as T
}

// ---------------------------------------------------------------------------
// criar
// ---------------------------------------------------------------------------
/** Liga o pedido ao cadastro de clientes da loja (cria se ainda não existir). Não crítico. */
async function vincularCliente(
  db: SupabaseClient,
  estabelecimentoId: string,
  nome: string,
  telefone: string,
  email: string,
  total: number,
  endereco: { cep: string | null; rua: string; numero: string; bairro: string; cidade: string; uf: string; complemento: string | null } | null = null,
): Promise<string | null> {
  // Entrega: o endereço do pedido vira o endereço do cadastro do cliente
  const dadosEndereco = endereco
    ? { cep: endereco.cep, endereco: endereco.rua, numero: endereco.numero, bairro: endereco.bairro, cidade: endereco.cidade, estado: endereco.uf, complemento: endereco.complemento }
    : {}
  try {
    const [primeiroNome, ...resto] = nome.split(' ')
    const { data: existente } = await db
      .from('clientes')
      .select('id, total_pedidos, valor_total_gasto')
      .eq('estabelecimento_id', estabelecimentoId)
      .eq('telefone', telefone)
      .limit(1)
      .maybeSingle()

    if (existente) {
      await db
        .from('clientes')
        .update({
          total_pedidos: (Number(existente.total_pedidos) || 0) + 1,
          valor_total_gasto: centavos((Number(existente.valor_total_gasto) || 0) + total),
          ultimo_pedido_em: new Date().toISOString(),
          ...dadosEndereco,
        })
        .eq('id', existente.id)
      return existente.id
    }

    const { data: novo, error } = await db
      .from('clientes')
      .insert({
        estabelecimento_id: estabelecimentoId,
        nome: primeiroNome,
        sobrenome: resto.join(' '),
        telefone,
        email: email || null,
        total_pedidos: 1,
        valor_total_gasto: total,
        ultimo_pedido_em: new Date().toISOString(),
        ...dadosEndereco,
      })
      .select('id')
      .single()
    if (error) throw error
    return novo.id
  } catch (e) {
    console.error('Falha ao vincular cliente (seguindo sem cliente):', e)
    return null
  }
}

async function registrarHistorico(db: SupabaseClient, pedido: { codigo_pedido: string; estabelecimento_id: string }, status: string, observacao: string) {
  const { error } = await db.from('historico_pedidos').insert({
    pedido_id: pedido.codigo_pedido,
    status,
    observacao,
    estabelecimento_id: pedido.estabelecimento_id,
  })
  if (error) console.error('Falha ao registrar histórico do pedido', pedido.codigo_pedido, error)
}

async function criarPedido(req: Request, body: any) {
  const entrada = validarEntradaCriar(body)
  const db = admin()
  // Evita pedidos falsos em série (cada pedido em aberto reserva estoque)
  const chaveLimite = await verificarLimite(db, req, 'criar_pedido', entrada.estabelecimentoId, PEDIDOS_POR_IP, 15,
    'Muitos pedidos seguidos. Aguarde alguns minutos ou fale com a loja.')

  const origin = req.headers.get('origin') ?? ''
  let baseRetorno: URL
  try {
    baseRetorno = new URL(origin)
    if (!['http:', 'https:'].includes(baseRetorno.protocol)) throw new Error()
  } catch {
    throw new ErroCliente('Origem da requisição inválida.')
  }

  // Loja: aberta para pedidos? (módulo contratado, cliente liberado, loja ligou)
  const [{ data: config, error: errConfig }, { data: estab, error: errEstab }] = await Promise.all([
    db.rpc('catalogo_config_publica', { p_estabelecimento_id: entrada.estabelecimentoId }),
    db.from('estabelecimentos').select('id, nome, slug').eq('id', entrada.estabelecimentoId).maybeSingle(),
  ])
  if (errConfig) throw errConfig
  if (errEstab) throw errEstab
  if (!estab || !config?.pedidos_ativos) {
    throw new ErroCliente('Esta loja não está recebendo pedidos pelo site no momento.', 409)
  }
  const cfg = config as ConfigPublica

  const credenciais = cfg.pagamento_online
    ? await lerCredenciaisMercadoPago(db, entrada.estabelecimentoId)
    : null
  if (cfg.pagamento_online && !credenciais?.accessToken) {
    throw new ErroCliente('Esta loja não está recebendo pedidos pelo site no momento.', 409)
  }

  const aceitas = formasAceitas(cfg, cfg.pagamento_online ? null : await lerConfig(db, entrada.estabelecimentoId, 'metodos_pagamento'))
  if (!aceitas.includes(entrada.forma)) throw new ErroCliente('Forma de pagamento indisponível.')
  if (cfg.pagamento_online && !entrada.email) throw new ErroCliente('Informe seu e-mail.')
  if (entrada.tipoVenda === 'atacado' && !cfg.atacado_ativo) {
    throw new ErroCliente('Vendas no atacado não estão disponíveis nesta loja.')
  }

  // Produtos: ativos e todos desta loja (combos são conferidos à parte)
  const produtoIds = [...new Set(entrada.itens.filter((i) => !i.combo).map((i) => i.produto_id))]
  const { data: produtos, error: errProdutos } = await db
    .from('produtos')
    .select('id, nome, preco, preco_promocional, preco_online, preco_atacado, categoria_nome, requires_stock, ativo, tipo')
    .eq('estabelecimento_id', entrada.estabelecimentoId)
    .in('id', produtoIds)
  if (errProdutos) throw errProdutos
  const mapaProdutos = new Map((produtos ?? []).map((p) => [p.id, p]))
  for (const id of produtoIds) {
    const p = mapaProdutos.get(id)
    if (!p || !p.ativo) throw new ErroCliente('Um dos produtos não está mais disponível. Atualize a página.')
  }

  // Combos fechados: o banco confere a montagem e devolve o preço do combo
  // e a lista dos produtos de dentro (que baixam e reservam estoque)
  const combos = new Map<object, any>()
  for (const item of entrada.itens) {
    if (!item.combo) continue
    const { data: calculado, error: errCombo } = await db.rpc('combo_precificar', {
      p_estabelecimento_id: entrada.estabelecimentoId,
      p_entrada: { ...item.combo, quantidade: item.quantidade },
    })
    if (errCombo) {
      if (errCombo.code === 'P0001') throw new ErroCliente(errCombo.message, 409)
      throw errCombo
    }
    combos.set(item, calculado)
  }
  const componentesIds = [...new Set([...combos.values()].flatMap((c) => (c.estoque ?? []).map((e: any) => String(e.produto_id))))]
  const idsEstoque = [...new Set([...produtoIds, ...componentesIds])]
  const faltamDados = componentesIds.filter((id) => !mapaProdutos.has(id))
  const { data: componentes, error: errComp } = faltamDados.length
    ? await db.from('produtos').select('id, nome, requires_stock').eq('estabelecimento_id', entrada.estabelecimentoId).in('id', faltamDados)
    : { data: [], error: null }
  if (errComp) throw errComp
  const infoEstoque = new Map<string, { nome: string; requires_stock: boolean | null }>(
    [...(produtos ?? []), ...(componentes ?? [])].map((p: any) => [p.id, { nome: p.nome, requires_stock: p.requires_stock }]),
  )

  // Estoque e variantes (um stock_item por produto)
  const { data: stockItems, error: errStock } = await db
    .from('stock_items')
    .select('id, product_id, quantidade')
    .eq('estabelecimento_id', entrada.estabelecimentoId)
    .in('product_id', idsEstoque)
    .order('criado_em', { ascending: true })
  if (errStock) throw errStock
  const stockPorProduto = new Map<string, { id: string; quantidade: number }>()
  for (const s of stockItems ?? []) {
    if (!stockPorProduto.has(s.product_id)) {
      stockPorProduto.set(s.product_id, { id: s.id, quantidade: Number(s.quantidade) || 0 })
    }
  }
  const stockIds = [...stockPorProduto.values()].map((s) => s.id)
  const { data: variantes, error: errVar } = stockIds.length
    ? await db.from('stock_variants').select('id, stock_item_id, nome, label, quantidade').in('stock_item_id', stockIds)
    : { data: [], error: null }
  if (errVar) throw errVar
  const variantesPorStock = new Map<string, any[]>()
  for (const v of variantes ?? []) {
    const lista = variantesPorStock.get(v.stock_item_id) ?? []
    lista.push(v)
    variantesPorStock.set(v.stock_item_id, lista)
  }

  // Itens de pedidos em aberto (ainda não finalizados) seguram o estoque
  const { data: reservados, error: errReserva } = await db.rpc('catalogo_estoque_reservado', {
    p_estabelecimento_id: entrada.estabelecimentoId,
    p_produto_ids: idsEstoque,
  })
  if (errReserva) throw errReserva
  const reservadoPorProduto = new Map<string, number>()
  const reservadoPorVariante = new Map<string, number>()
  for (const r of reservados ?? []) {
    const qtd = Number(r.quantidade) || 0
    reservadoPorProduto.set(r.produto_id, (reservadoPorProduto.get(r.produto_id) ?? 0) + qtd)
    if (r.variante_id) reservadoPorVariante.set(r.variante_id, (reservadoPorVariante.get(r.variante_id) ?? 0) + qtd)
  }

  // Pizzas: o banco confere a montagem e calcula o preço (pizza_precificar)
  const pizzas = new Map<object, any>()
  for (const item of entrada.itens) {
    if (item.combo) continue
    const p = mapaProdutos.get(item.produto_id)!
    if ((p.tipo === 'pizza') !== !!item.pizza) throw new ErroCliente('Um dos itens mudou no cardápio. Atualize a página.')
    if (!item.pizza) continue
    const { data: calculada, error: errPizza } = await db.rpc('pizza_precificar', {
      p_estabelecimento_id: entrada.estabelecimentoId,
      p_item: { ...item.pizza, produto_id: item.produto_id, quantidade: item.quantidade },
    })
    if (errPizza) {
      // Mensagens de pizza_precificar são para o cliente (sabor indisponível, limite...)
      if (errPizza.code === 'P0001') throw new ErroCliente(`${p.nome}: ${errPizza.message}`, 409)
      throw errPizza
    }
    pizzas.set(item, calculada)
  }

  // Complementos (módulo opcional): produto com grupos sempre passa pelo banco,
  // que confere mínimo/máximo e soma as opções (o navegador não manda preço)
  const complementos = new Map<object, any>()
  const comuns = entrada.itens.filter((i) => !i.combo && !i.pizza)
  if (comuns.length) {
    const { data: mapaGrupos, error: errGrupos } = await db.rpc('catalogo_complementos', { p_estabelecimento_id: entrada.estabelecimentoId })
    if (errGrupos) throw errGrupos
    for (const item of comuns) {
      const grupos = mapaGrupos?.[item.produto_id]
      if (!item.complementos && !(Array.isArray(grupos) && grupos.length)) continue
      if (!mapaGrupos) throw new ErroCliente('Um dos itens mudou no cardápio. Atualize a página.')
      const nome = mapaProdutos.get(item.produto_id)!.nome
      const { data: calculado, error: errCompl } = await db.rpc('complementos_precificar', {
        p_estabelecimento_id: entrada.estabelecimentoId,
        p_entrada: {
          produto_id: item.produto_id,
          quantidade: item.quantidade,
          escolhas: item.complementos?.escolhas ?? [],
          observacao: item.complementos?.observacao ?? '',
        },
      })
      if (errCompl) {
        // Mensagens de complementos_precificar já trazem o nome do produto
        if (errCompl.code === 'P0001') throw new ErroCliente(errCompl.message.includes(nome) ? errCompl.message : `${nome}: ${errCompl.message}`, 409)
        throw errCompl
      }
      complementos.set(item, calculado)
    }
  }

  // Itens com preço do servidor (o estoque é conferido no fim, somado)
  const demandas: DemandaEstoque[] = []
  let subtotal = 0
  const itensPedido = entrada.itens.map((item) => {
    const combo = combos.get(item)
    if (combo) {
      // Produtos de dentro do combo contam no mesmo saldo dos avulsos
      for (const e of combo.estoque ?? []) {
        const id = String(e.produto_id)
        const info = infoEstoque.get(id)
        const stock = stockPorProduto.get(id)
        if (!info || info.requires_stock === false || !stock) continue
        demandas.push({
          chave: `p:${id}`,
          rotulo: info.nome,
          quantidade: (Number(e.quantidade) || 1) * item.quantidade,
          disponivel: stock.quantidade - (reservadoPorProduto.get(id) ?? 0),
        })
      }
      const unitario = centavos(Number(combo.preco_unitario))
      const totalItem = centavos(unitario * item.quantidade)
      subtotal = centavos(subtotal + totalItem)
      return {
        produto_id: combo.combo.id,
        variantId: null,
        variante_nome: null,
        quantidade: item.quantidade,
        preco_unitario: unitario,
        subtotal: totalItem,
        produto: { id: combo.combo.id, nome: combo.combo.nome, preco: unitario, categoria_nome: 'Combos' },
        combo: { ...combo, uid: crypto.randomUUID(), entrada: item.combo },
      }
    }
    const p = mapaProdutos.get(item.produto_id)!
    const pizza = pizzas.get(item)
    if (pizza) {
      const unitario = centavos(Number(pizza.preco_unitario))
      const totalItem = centavos(unitario * item.quantidade)
      subtotal = centavos(subtotal + totalItem)
      // Sem tamanhoSelecionado/bordaSelecionada com valor: as telas antigas usam produto.preco
      return {
        produto_id: p.id,
        variantId: null,
        variante_nome: null,
        quantidade: item.quantidade,
        preco_unitario: unitario,
        subtotal: totalItem,
        produto: { id: p.id, nome: `${p.nome} ${pizza.tamanho.nome}`, preco: unitario, categoria_nome: p.categoria_nome },
        // uid e entrada: mesmo formato do PDV/comandas (conferência e edição)
        pizza: { ...pizza, uid: crypto.randomUUID(), entrada: { ...item.pizza, produto_id: p.id } },
      }
    }
    const stock = stockPorProduto.get(p.id)
    const listaVariantes = stock ? variantesPorStock.get(stock.id) ?? [] : []

    let variante: any = null
    if (listaVariantes.length > 0) {
      if (!item.variante_id) throw new ErroCliente(`Escolha uma opção para "${p.nome}".`)
      variante = listaVariantes.find((v) => v.id === item.variante_id)
      if (!variante) throw new ErroCliente(`Opção inválida para "${p.nome}".`)
    } else if (item.variante_id) {
      throw new ErroCliente(`Opção inválida para "${p.nome}".`)
    }

    if (p.requires_stock !== false && stock) {
      demandas.push({
        chave: variante ? `v:${variante.id}` : `p:${p.id}`,
        rotulo: variante ? `${p.nome} (${variante.nome || variante.label})` : p.nome,
        quantidade: item.quantidade,
        disponivel: variante
          ? (Number(variante.quantidade) || 0) - (reservadoPorVariante.get(variante.id) ?? 0)
          : stock.quantidade - (reservadoPorProduto.get(p.id) ?? 0),
      })
    }

    const base = centavos(precoCatalogo(p, entrada.tipoVenda))
    if (base <= 0) throw new ErroCliente(`"${p.nome}" não está disponível para pedido online.`)
    const compl = complementos.get(item)
    const unitario = centavos(base + (compl ? Number(compl.adicional_unitario) || 0 : 0))
    const totalItem = centavos(unitario * item.quantidade)
    subtotal = centavos(subtotal + totalItem)
    const varianteNome = variante ? String(variante.nome || variante.label || '') : null

    // Mesmo formato dos itens do checkout (Kanban, impressão e baixa de estoque)
    return {
      produto_id: p.id,
      variantId: variante?.id ?? null,
      variante_nome: varianteNome,
      quantidade: item.quantidade,
      preco_unitario: unitario,
      subtotal: totalItem,
      produto: {
        id: p.id,
        nome: varianteNome ? `${p.nome} - ${varianteNome}` : p.nome,
        preco: unitario,
        categoria_nome: p.categoria_nome,
      },
      // Linhas oficiais (impressão, Kanban) e a escolha, no formato do PDV/comandas
      ...(compl ? {
        complementos: {
          ...compl,
          uid: crypto.randomUUID(),
          entrada: { produto_id: p.id, escolhas: item.complementos?.escolhas ?? [], observacao: item.complementos?.observacao ?? '' },
        },
      } : {}),
    }
  })

  conferirEstoque(demandas)
  if (subtotal <= 0) throw new ErroCliente('Total do pedido inválido.')
  const pedidoMinimo = Number(cfg.atacado_pedido_minimo) || 0
  if (entrada.tipoVenda === 'atacado' && subtotal < pedidoMinimo) {
    throw new ErroCliente(`O pedido mínimo no atacado é de R$ ${pedidoMinimo.toFixed(2).replace('.', ',')}.`)
  }

  // Delivery (módulo opcional): pausa, horário, entrega/retirada, endereço, taxa e mínimo
  const { data: delivery, error: errDelivery } = await db.rpc('catalogo_delivery', { p_estabelecimento_id: entrada.estabelecimentoId })
  if (errDelivery) throw errDelivery
  const atendimento = resolverAtendimento((delivery ?? null) as ConfigDelivery | null, entrada, subtotal)
  const total = centavos(subtotal + atendimento.taxa)
  conferirTroco(entrada.troco, total)
  const endereco = atendimento.endereco

  // Grava o pedido
  const { data: codigo, error: errCodigo } = await db.rpc('proximo_codigo_pedido_catalogo')
  if (errCodigo) throw errCodigo
  const [primeiroNome, ...resto] = entrada.nome.split(' ')
  const telefone = formatarTelefone(entrada.telefone)
  const clienteId = await vincularCliente(db, entrada.estabelecimentoId, entrada.nome, telefone, entrada.email, total, endereco)
  const status = cfg.pagamento_online ? 'Aguardando pagamento' : 'Pedido criado'

  const { data: pedido, error: errPedido } = await db
    .from('pedidos')
    .insert({
      pedido_id: `CAT-${codigo}`,
      codigo_pedido: String(codigo),
      origem: 'catalogo',
      tipo_venda: entrada.tipoVenda,
      estabelecimento_id: entrada.estabelecimentoId,
      cliente_id: clienteId,
      cliente_nome: primeiroNome,
      cliente_sobrenome: resto.join(' '),
      cliente_telefone: telefone,
      cliente_email: entrada.email || null,
      entrega_domicilio: atendimento.atendimento === 'entrega',
      cliente_cep: endereco?.cep ?? null,
      cliente_endereco: endereco?.rua ?? null,
      cliente_numero: endereco?.numero ?? null,
      cliente_bairro: endereco?.bairro ?? null,
      cliente_cidade: endereco?.cidade ?? null,
      cliente_estado: endereco?.uf ?? null,
      cliente_complemento: endereco?.complemento ?? null,
      cliente_referencia: endereco?.referencia ?? null,
      forma_pagamento: entrada.forma,
      precisa_troco: entrada.troco.precisa,
      valor_troco: entrada.troco.valor,
      subtotal,
      taxa_entrega: atendimento.taxa,
      taxa_extra_km: 0,
      total,
      desconto: 0,
      tipo_desconto: 'valor',
      itens: itensPedido,
      status,
      previsao_entrega: atendimento.previsao,
      observacoes: entrada.observacoes,
      // null = pedido sem cobrança online (paga na retirada/entrega)
      mercado_pago_status: cfg.pagamento_online ? 'pending' : null,
    })
    .select('id, codigo_pedido, total, estabelecimento_id')
    .single()
  if (errPedido) throw errPedido

  await registrarHistorico(
    db,
    pedido,
    status,
    cfg.pagamento_online ? 'Pedido feito pelo catálogo, aguardando pagamento online' : 'Pedido recebido pelo catálogo',
  )
  await registrarUso(db, chaveLimite)

  const urlStatus = `${baseRetorno.origin}/${estab.slug}/pedido/${pedido.id}`

  if (!cfg.pagamento_online) {
    // Resumo com os valores do servidor para a mensagem de WhatsApp do cliente
    return json({
      pedido_id: pedido.id,
      codigo_pedido: pedido.codigo_pedido,
      total: Number(pedido.total),
      checkout_url: null,
      resumo: {
        codigo_pedido: pedido.codigo_pedido,
        cliente_nome: entrada.nome,
        tipo_venda: entrada.tipoVenda,
        forma_pagamento: entrada.forma,
        pagamento_online: false,
        total: Number(pedido.total),
        observacoes: entrada.observacoes,
        itens: itensPedido.map((i) => ({ nome: i.produto.nome, quantidade: i.quantidade, subtotal: i.subtotal, detalhes: (i as any).pizza?.detalhes ?? (i as any).combo?.detalhes ?? (i as any).complementos?.detalhes })),
        // Linhas de entrega/retirada só para lojas com o módulo Delivery
        ...(delivery ? {
        entrega: atendimento.atendimento === 'entrega',
        taxa_entrega: atendimento.taxa,
        previsao: atendimento.previsao,
        endereco: endereco
          ? [`${endereco.rua}, ${endereco.numero}`, endereco.complemento, `${endereco.bairro} — ${endereco.cidade}/${endereco.uf}`, endereco.referencia ? `Ref.: ${endereco.referencia}` : null].filter(Boolean).join('\n')
          : null,
        troco_para: entrada.troco.precisa ? entrada.troco.valor : null,
        } : {}),
      },
    })
  }

  // Preferência do Checkout Pro limitada à forma escolhida
  const formaOnline = entrada.forma as FormaOnline
  const tiposExcluidos: Record<FormaOnline, string[]> = {
    pix: ['credit_card', 'debit_card', 'prepaid_card', 'ticket', 'atm'],
    cartao_credito: ['debit_card', 'prepaid_card', 'bank_transfer', 'ticket', 'atm'],
    cartao_debito: ['credit_card', 'prepaid_card', 'bank_transfer', 'ticket', 'atm'],
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const agora = Date.now()

  try {
    const preferencia = await mp<{ id: string; init_point: string; sandbox_init_point?: string }>(
      credenciais!.accessToken!,
      '/checkout/preferences',
      {
        method: 'POST',
        headers: { 'X-Idempotency-Key': pedido.id },
        body: JSON.stringify({
          items: [
            ...itensPedido.map((i) => ({
              id: i.produto_id,
              title: i.produto.nome.slice(0, 250),
              quantity: i.quantidade,
              unit_price: i.preco_unitario,
              currency_id: 'BRL',
            })),
            // Taxa de entrega cobrada junto (o total do Mercado Pago = total do pedido)
            ...(atendimento.taxa > 0
              ? [{ id: 'taxa-entrega', title: 'Taxa de entrega', quantity: 1, unit_price: atendimento.taxa, currency_id: 'BRL' }]
              : []),
          ],
          payer: {
            name: primeiroNome,
            surname: resto.join(' ') || undefined,
            email: entrada.email,
          },
          external_reference: pedido.id,
          back_urls: { success: urlStatus, pending: urlStatus, failure: urlStatus },
          // O Mercado Pago só aceita auto_return com URL https
          ...(baseRetorno.protocol === 'https:' ? { auto_return: 'approved' } : {}),
          notification_url: `${supabaseUrl}/functions/v1/catalogo-pedidos?webhook=1&e=${entrada.estabelecimentoId}`,
          payment_methods: {
            excluded_payment_types: tiposExcluidos[formaOnline].map((id) => ({ id })),
            installments: formaOnline === 'cartao_credito' ? cfg.max_parcelas : 1,
            default_installments: 1,
          },
          // PIX vence junto com a limpeza de "Aguardando pagamento" (10 min); cartão em 1 h
          date_of_expiration: new Date(agora + 10 * 60 * 1000).toISOString(),
          expires: true,
          expiration_date_to: new Date(agora + 60 * 60 * 1000).toISOString(),
          statement_descriptor: String(estab.nome || 'Loja').replace(/[^\w ]/g, '').slice(0, 22) || undefined,
          metadata: { pedido_id: pedido.id, codigo_pedido: pedido.codigo_pedido },
        }),
      },
    )

    await db.from('pedidos').update({ mercado_pago_preference_id: preferencia.id }).eq('id', pedido.id)

    const checkoutUrl =
      credenciais!.ambiente === 'teste' && preferencia.sandbox_init_point
        ? preferencia.sandbox_init_point
        : preferencia.init_point

    return json({
      pedido_id: pedido.id,
      codigo_pedido: pedido.codigo_pedido,
      total: Number(pedido.total),
      checkout_url: checkoutUrl,
    })
  } catch (e) {
    // Sem cobrança criada o pedido não tem como ser pago
    await db
      .from('pedidos')
      .update({
        status: 'Cancelado',
        cancelado: true,
        cancelado_em: new Date().toISOString(),
        motivo_cancelamento: 'Falha ao gerar pagamento no Mercado Pago',
      })
      .eq('id', pedido.id)
    await registrarHistorico(db, pedido, 'Cancelado', 'Falha ao gerar pagamento no Mercado Pago')
    throw e
  }
}

// ---------------------------------------------------------------------------
// Processamento de pagamento (confirmar + webhook)
// ---------------------------------------------------------------------------
const FORMA_POR_TIPO: Record<string, string> = {
  bank_transfer: 'pix',
  credit_card: 'cartao_credito',
  debit_card: 'cartao_debito',
  account_money: 'saldo_mercado_pago',
}

const PAGAMENTO_DESFEITO = ['refunded', 'charged_back', 'cancelled']

async function aplicarPagamento(db: SupabaseClient, pedido: any, pagamento: any) {
  const status: string = pagamento.status
  const jaAprovado = pedido.mercado_pago_status === 'approved'
  const desfeito = PAGAMENTO_DESFEITO.includes(status)

  // Não regride um pedido aprovado por causa de uma tentativa recusada posterior
  if (jaAprovado && status !== 'approved' && !desfeito) return pedido
  // Nada mudou (webhook repetido)
  if (pedido.mercado_pago_status === status && pedido.mercado_pago_payment_id === String(pagamento.id)) return pedido

  const valorOk = Number(pagamento.transaction_amount) + 0.01 >= Number(pedido.total)
  const aprovado = status === 'approved' && valorOk
  if (status === 'approved' && !valorOk) {
    console.error(`Pagamento ${pagamento.id} com valor menor que o pedido ${pedido.id}`)
  }

  const atualizacao: Record<string, unknown> = {
    mercado_pago_status: aprovado || status !== 'approved' ? status : 'valor_divergente',
    mercado_pago_payment_id: String(pagamento.id),
  }
  if (FORMA_POR_TIPO[pagamento.payment_type_id]) atualizacao.forma_pagamento = FORMA_POR_TIPO[pagamento.payment_type_id]

  let historico: string | null = null
  if (aprovado && !jaAprovado) {
    atualizacao.mercado_pago_date_approved = pagamento.date_approved ?? new Date().toISOString()
    if (pedido.status === 'Aguardando pagamento') {
      atualizacao.status = 'Pedido criado'
      historico = 'Pagamento aprovado pelo Mercado Pago. Pedido confirmado.'
    } else if (pedido.cancelado) {
      // Pago depois de cancelado (ex.: limpeza de expirados): a loja precisa devolver
      atualizacao.requer_extorno = true
      atualizacao.valor_extorno = Number(pagamento.transaction_amount)
      atualizacao.forma_pagamento_extorno = atualizacao.forma_pagamento ?? pedido.forma_pagamento
      historico = 'Pagamento aprovado depois do cancelamento do pedido: devolver o valor ao cliente.'
    }
  } else if (desfeito && !pedido.cancelado) {
    atualizacao.status = 'Cancelado'
    atualizacao.cancelado = true
    atualizacao.cancelado_em = new Date().toISOString()
    atualizacao.motivo_cancelamento =
      status === 'cancelled' ? 'Pagamento online não concluído' : 'Pagamento online estornado'
    historico = `Pedido cancelado: pagamento ${status === 'cancelled' ? 'não concluído' : 'estornado'} no Mercado Pago`
  }

  const { data: atualizado, error } = await db
    .from('pedidos')
    .update(atualizacao)
    .eq('id', pedido.id)
    .select('*')
    .single()
  if (error) throw error

  if (historico) await registrarHistorico(db, atualizado, (atualizacao.status as string) ?? atualizado.status, historico)
  return atualizado
}

async function buscarPedido(db: SupabaseClient, pedidoId: string) {
  const { data, error } = await db
    .from('pedidos')
    .select('*')
    .eq('id', pedidoId)
    .eq('origem', 'catalogo')
    .maybeSingle()
  if (error) throw error
  if (data) return data
  // Já arquivado (finalizado em dia anterior): o histórico guarda o id do pedido
  const { data: arquivado, error: errArq } = await db
    .from('historico_geral')
    .select('pedido_uuid, pedido_id, codigo_pedido, cliente_nome, cliente_sobrenome, observacoes, tipo_venda, forma_pagamento, mercado_pago_status, status, cancelado, total, subtotal, taxa_entrega, previsao_entrega, criado_em, itens, entrega_domicilio, cliente_bairro, estabelecimento_id')
    .eq('pedido_uuid', pedidoId)
    .like('pedido_id', 'CAT-%')
    .maybeSingle()
  if (errArq) throw errArq
  if (!arquivado) throw new ErroCliente('Pedido não encontrado.', 404)
  return { ...arquivado, id: arquivado.pedido_uuid, arquivado: true, mercado_pago_preference_id: null }
}

async function confirmarPedido(body: any) {
  const pedidoId = String(body?.pedido_id ?? '')
  if (!UUID_RE.test(pedidoId)) throw new ErroCliente('Pedido inválido.')
  const db = admin()
  let pedido = await buscarPedido(db, pedidoId)

  // Pedido criado sem cobrança online não tem pagamento para consultar
  const pagamentoOnline = pedido.mercado_pago_status !== null
  let checkoutUrl: string | null = null
  // Arquivado = finalizado: nada mais a consultar no Mercado Pago
  if (pagamentoOnline && !pedido.arquivado) {
    const cred = await lerCredenciaisMercadoPago(db, pedido.estabelecimento_id)
    if (cred.accessToken) {
      const busca = await mp<{ results: any[] }>(
        cred.accessToken,
        `/v1/payments/search?external_reference=${pedido.id}&sort=date_created&criteria=desc`,
      )
      const resultados = busca.results ?? []
      const escolhido = resultados.find((p) => p.status === 'approved') ?? resultados[0]
      if (escolhido) pedido = await aplicarPagamento(db, pedido, escolhido)

      if (pedido.mercado_pago_status !== 'approved' && !pedido.cancelado && pedido.mercado_pago_preference_id) {
        try {
          const pref = await mp<{ init_point: string; sandbox_init_point?: string }>(
            cred.accessToken,
            `/checkout/preferences/${pedido.mercado_pago_preference_id}`,
          )
          checkoutUrl = cred.ambiente === 'teste' && pref.sandbox_init_point ? pref.sandbox_init_point : pref.init_point
        } catch {
          checkoutUrl = null
        }
      }
    }
  }

  // Resposta pública: nada de telefone/e-mail
  return json({
    pedido_id: pedido.id,
    codigo_pedido: pedido.codigo_pedido,
    cliente_nome: [pedido.cliente_nome, pedido.cliente_sobrenome].filter(Boolean).join(' '),
    observacoes: pedido.observacoes ?? null,
    tipo_venda: pedido.tipo_venda,
    forma_pagamento: pedido.forma_pagamento,
    pagamento_online: pagamentoOnline,
    status_pagamento: pedido.mercado_pago_status,
    status_pedido: pedido.status,
    cancelado: !!pedido.cancelado,
    total: Number(pedido.total),
    criado_em: pedido.criado_em,
    itens: (pedido.itens ?? []).map((i: any) => ({
      nome: i.produto?.nome,
      quantidade: i.quantidade,
      preco_unitario: i.preco_unitario,
      subtotal: i.subtotal,
      detalhes: i.pizza?.detalhes ?? i.combo?.detalhes ?? i.complementos?.detalhes,
    })),
    // Atendimento (sem dados pessoais além do bairro)
    entrega: !!pedido.entrega_domicilio,
    subtotal: Number(pedido.subtotal),
    taxa_entrega: Number(pedido.taxa_entrega) || 0,
    previsao: pedido.previsao_entrega ?? null,
    bairro: pedido.entrega_domicilio ? pedido.cliente_bairro ?? null : null,
    checkout_url: checkoutUrl,
  })
}

// ---------------------------------------------------------------------------
// meus_pedidos: o cliente acompanha os pedidos da loja pelo telefone
// ---------------------------------------------------------------------------
const DIAS_MEUS_PEDIDOS = 90
const LIMITE_MEUS_PEDIDOS = 20
// Quantos telefones diferentes um mesmo IP pode consultar por hora. Repetir o
// mesmo telefone (atualização automática da página) não conta de novo.
const TELEFONES_POR_IP_HORA = 5

async function hashCurto(texto: string) {
  const dados = new TextEncoder().encode(`${Deno.env.get('SUPABASE_URL')}|${texto}`)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', dados))
  return Array.from(hash.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Bloqueia quem testa muitos telefones seguidos. Guarda só hashes (nem IP nem telefone). */
async function limitarConsulta(db: SupabaseClient, req: Request, telefone: string) {
  const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0] ?? '').trim()
  if (!ip) return
  const prefixo = `meus_pedidos:${await hashCurto(ip)}:`
  const chave = prefixo + (await hashCurto(telefone))
  const umaHora = new Date(Date.now() - 60 * 60 * 1000).toISOString()

  const { data, error } = await db
    .from('consultas_publicas')
    .select('chave')
    .like('chave', `${prefixo}%`)
    .gte('criado_em', umaHora)
  if (error) {
    // Falha no controle não derruba a consulta do cliente
    console.error('Falha ao ler limite de consultas', error)
    return
  }
  const telefones = new Set((data ?? []).map((r) => r.chave))
  if (telefones.has(chave)) return
  if (telefones.size >= TELEFONES_POR_IP_HORA) {
    throw new ErroCliente('Muitas consultas seguidas. Tente novamente em alguns minutos.', 429)
  }
  await db.from('consultas_publicas').insert({ chave })
  // Limpeza ocasional do que passou de 1 dia
  if (Math.random() < 0.05) {
    await db.from('consultas_publicas').delete().lt('criado_em', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
  }
}

// ---------------------------------------------------------------------------
// Limites por IP e loja (pedidos e avaliações)
// ---------------------------------------------------------------------------
const PEDIDOS_POR_IP = 5 // a cada 15 minutos, por loja
const AVALIACOES_POR_IP = 3 // por dia, por loja

const ipDe = (req: Request) =>
  (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0] ?? '').trim()

/**
 * Lança 429 se o IP já fez `maximo` vezes a ação nesta loja na janela. Devolve
 * a chave para `registrarUso`, chamado só depois do sucesso (tentativas com
 * erro de validação ou estoque não contam). Guarda só o hash do IP.
 */
async function verificarLimite(
  db: SupabaseClient,
  req: Request,
  acao: string,
  estabelecimentoId: string,
  maximo: number,
  janelaMinutos: number,
  mensagem: string,
): Promise<string | null> {
  const ip = ipDe(req)
  if (!ip) return null
  const chave = `${acao}:${await hashCurto(ip)}:${estabelecimentoId}`
  const { count, error } = await db
    .from('consultas_publicas')
    .select('id', { count: 'exact', head: true })
    .eq('chave', chave)
    .gte('criado_em', new Date(Date.now() - janelaMinutos * 60 * 1000).toISOString())
  if (error) {
    // Falha no controle não derruba a ação do cliente
    console.error('Falha ao ler limite', acao, error)
    return chave
  }
  if ((count ?? 0) >= maximo) throw new ErroCliente(mensagem, 429)
  return chave
}

async function registrarUso(db: SupabaseClient, chave: string | null) {
  if (!chave) return
  const { error } = await db.from('consultas_publicas').insert({ chave })
  if (error) console.error('Falha ao registrar uso', error)
}

// ---------------------------------------------------------------------------
// avaliar: avaliação pública da loja (antes ia direto à tabela, sem limite)
// ---------------------------------------------------------------------------
async function avaliar(req: Request, body: any) {
  const estabelecimentoId = String(body?.estabelecimento_id ?? '')
  const nome = String(body?.nome ?? '').trim().replace(/\s+/g, ' ')
  const estrelas = Number(body?.estrelas)
  const descricao = String(body?.descricao ?? '').trim()
  const badges = (Array.isArray(body?.badges) ? body.badges : [])
    .map((b: unknown) => String(b).trim())
    .filter(Boolean)

  if (!UUID_RE.test(estabelecimentoId)) throw new ErroCliente('Loja inválida.')
  if (nome.length < 2 || nome.length > 60) throw new ErroCliente('Informe seu nome.')
  if (!Number.isInteger(estrelas) || estrelas < 1 || estrelas > 5) throw new ErroCliente('Escolha de 1 a 5 estrelas.')
  if (descricao.length > 500) throw new ErroCliente('O comentário pode ter até 500 caracteres.')
  if (badges.length > 8 || badges.some((b: string) => b.length > 40)) throw new ErroCliente('Destaques inválidos.')

  const db = admin()
  const { data: estab, error: errEstab } = await db
    .from('estabelecimentos')
    .select('id')
    .eq('id', estabelecimentoId)
    .eq('ativo', true)
    .maybeSingle()
  if (errEstab) throw errEstab
  if (!estab) throw new ErroCliente('Loja não encontrada.', 404)

  const chaveLimite = await verificarLimite(db, req, 'avaliar', estabelecimentoId, AVALIACOES_POR_IP, 24 * 60,
    'Você já enviou avaliações hoje. Obrigado!')

  const { error } = await db.from('avaliacoes').insert({
    estabelecimento_id: estabelecimentoId,
    nome_cliente: nome,
    estrelas,
    descricao: descricao || null,
    badges,
  })
  if (error) throw error
  await registrarUso(db, chaveLimite)
  return json({ ok: true })
}

async function meusPedidos(req: Request, body: any) {
  const estabelecimentoId = String(body?.estabelecimento_id ?? '')
  const digitos = String(body?.telefone ?? '').replace(/\D/g, '')
  if (!UUID_RE.test(estabelecimentoId)) throw new ErroCliente('Loja inválida.')
  if (digitos.length < 10 || digitos.length > 13) throw new ErroCliente('Telefone inválido.')

  const db = admin()
  // Mesmo formato gravado em criarPedido
  const telefone = formatarTelefone(digitos)
  await limitarConsulta(db, req, `${estabelecimentoId}:${telefone}`)
  const desde = new Date(Date.now() - DIAS_MEUS_PEDIDOS * 24 * 60 * 60 * 1000).toISOString()
  const colunas = 'id, pedido_id, codigo_pedido, tipo_venda, forma_pagamento, mercado_pago_status, status, cancelado, total, criado_em, itens'

  // Em aberto (tabela pedidos) e finalizados (movidos para historico_geral)
  const [ativos, finalizados] = await Promise.all([
    db.from('pedidos').select(colunas)
      .eq('estabelecimento_id', estabelecimentoId)
      .eq('origem', 'catalogo')
      .eq('cliente_telefone', telefone)
      .gte('criado_em', desde)
      .order('criado_em', { ascending: false })
      .limit(LIMITE_MEUS_PEDIDOS),
    db.from('historico_geral').select('pedido_id, codigo_pedido, forma_pagamento, status, total, criado_em, itens')
      .eq('estabelecimento_id', estabelecimentoId)
      .like('pedido_id', 'CAT-%')
      .eq('cliente_telefone', telefone)
      .gte('criado_em', desde)
      .order('criado_em', { ascending: false })
      .limit(LIMITE_MEUS_PEDIDOS),
  ])
  if (ativos.error) throw ativos.error
  if (finalizados.error) throw finalizados.error

  const itensPublicos = (itens: any) =>
    (Array.isArray(itens) ? itens : []).map((i: any) => ({
      nome: i.produto?.nome,
      quantidade: i.quantidade,
      subtotal: i.subtotal,
    }))

  const emAberto = (ativos.data ?? []).map((p: any) => ({
    pedido_id: p.id as string | null,
    codigo_pedido: p.codigo_pedido,
    status_pedido: p.status,
    status_pagamento: p.mercado_pago_status,
    pagamento_online: p.mercado_pago_status !== null,
    cancelado: !!p.cancelado,
    tipo_venda: p.tipo_venda,
    forma_pagamento: p.forma_pagamento,
    total: Number(p.total),
    criado_em: p.criado_em,
    itens: itensPublicos(p.itens),
  }))
  const codigosAbertos = new Set(emAberto.map((p) => p.codigo_pedido))
  const concluidos = (finalizados.data ?? [])
    .filter((p: any) => !codigosAbertos.has(p.codigo_pedido))
    .map((p: any) => ({
      pedido_id: null,
      codigo_pedido: p.codigo_pedido,
      status_pedido: p.status || 'Finalizado',
      status_pagamento: null,
      pagamento_online: false,
      cancelado: false,
      tipo_venda: null,
      forma_pagamento: p.forma_pagamento,
      total: Number(p.total),
      criado_em: p.criado_em,
      itens: itensPublicos(p.itens),
    }))

  const pedidos = [...emAberto, ...concluidos]
    .sort((a, b) => new Date(b.criado_em).getTime() - new Date(a.criado_em).getTime())
    .slice(0, LIMITE_MEUS_PEDIDOS)

  // Resposta pública: nada de telefone, e-mail ou sobrenome
  return json({ pedidos })
}

async function webhook(url: URL, req: Request) {
  const estabelecimentoId = url.searchParams.get('e') ?? ''
  const body = await req.json().catch(() => ({}))
  const tipo = body?.type ?? body?.topic ?? url.searchParams.get('type') ?? url.searchParams.get('topic')
  const pagamentoId = String(body?.data?.id ?? url.searchParams.get('data.id') ?? url.searchParams.get('id') ?? '')

  if (tipo !== 'payment' || !/^\d+$/.test(pagamentoId) || !UUID_RE.test(estabelecimentoId)) {
    return json({ ignorado: true })
  }

  const db = admin()
  const { accessToken } = await lerCredenciaisMercadoPago(db, estabelecimentoId)
  if (!accessToken) return json({ ignorado: true })

  // Busca o pagamento na API com o token da própria loja: a notificação em si não é confiável
  const pagamento = await mp<any>(accessToken, `/v1/payments/${pagamentoId}`)
  const pedidoId = String(pagamento.external_reference ?? '')
  if (!UUID_RE.test(pedidoId)) return json({ ignorado: true })

  const { data: pedido } = await db
    .from('pedidos')
    .select('*')
    .eq('id', pedidoId)
    .eq('estabelecimento_id', estabelecimentoId)
    .eq('origem', 'catalogo')
    .maybeSingle()
  if (!pedido) return json({ ignorado: true })

  await aplicarPagamento(db, pedido, pagamento)
  return json({ ok: true })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)

  const url = new URL(req.url)
  try {
    if (url.searchParams.get('webhook') === '1') return await webhook(url, req)

    const body = await req.json().catch(() => null)
    if (body?.action === 'criar') return await criarPedido(req, body)
    if (body?.action === 'confirmar') return await confirmarPedido(body)
    if (body?.action === 'meus_pedidos') return await meusPedidos(req, body)
    if (body?.action === 'avaliar') return await avaliar(req, body)
    return json({ error: 'Ação inválida' }, 400)
  } catch (e) {
    if (e instanceof ErroCliente) return json({ error: e.message }, e.status)
    console.error('Erro inesperado', e)
    return json({ error: 'Não foi possível processar o pedido. Tente novamente.' }, 500)
  }
})
