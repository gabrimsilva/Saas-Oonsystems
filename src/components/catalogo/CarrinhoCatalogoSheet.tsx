import { useEffect, useMemo, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ArrowLeft, Banknote, CreditCard, Loader2, Minus, Pencil, Plus, QrCode, ShoppingBag, Trash2, Wallet } from "lucide-react"
import { descreverMontagem, precoDaMontagem, validarMontagem, type CardapioPizza } from "@/features/pizzaria/montagem"
import { descreverCombo, faltaNoCombo, type ComboCardapio } from "@/features/pizzaria/combos"
import { adicionalDe, detalhesDe, faltaNosComplementos, type MapaComplementos } from "@/features/complementos/complementos"
import {
  atendimentoPadrao,
  bloqueioDosPedidos,
  buscarCep,
  ENDERECO_VAZIO,
  faltaNoEndereco,
  faltaParaMinimo,
  formatarCepDigitado,
  taxaDeEntrega,
  textoPrevisao,
  type Atendimento,
  type ConfigDeliveryPublica,
  type EnderecoCheckout,
} from "@/features/delivery/delivery"
import { Bike, Store as IconeLoja } from "lucide-react"
import type { ProdutoCatalogo } from "@/components/delivery/CatalogoProdutoCard"
import { chaveItem, type ItemCarrinhoCatalogo } from "@/hooks/useCarrinhoCatalogo"
import { disponivelParaCompra, formatarReais, precoUnitario } from "./precos"
import {
  lojaOnlineService,
  type ConfigCatalogoPublica,
  type FormaPagamentoPedido,
  type TipoVenda
} from "@/services/lojaOnlineService"
import { chaveLocalDoEstabelecimento } from "@/services/tenant"
import { formatarTelefone } from "@/utils/formatacao"
import { linkWhatsAppLoja, montarMensagemPedido, salvarTelefoneLoja } from "./whatsappPedido"

interface CarrinhoCatalogoSheetProps {
  aberto: boolean
  onMudarAberto: (aberto: boolean) => void
  estabelecimentoId: string
  slug: string
  itens: ItemCarrinhoCatalogo[]
  produtos: Map<string, ProdutoCatalogo>
  /** Cardápio de pizzas (módulo Pizzaria); null se a loja não tem o módulo */
  cardapioPizza?: CardapioPizza | null
  /** Reabre a montagem de uma pizza do carrinho */
  onEditarPizza?: (chave: string, item: ItemCarrinhoCatalogo) => void
  /** Delivery (módulo do Food); null = checkout como sempre (só retirada) */
  delivery?: ConfigDeliveryPublica | null
  /** Combos fechados à venda (módulo Pizzaria) */
  combos?: ComboCardapio[]
  /** Reabre a montagem de um combo do carrinho */
  onEditarCombo?: (chave: string, item: ItemCarrinhoCatalogo) => void
  /** Complementos por produto (módulo Complementos); null se a loja não tem o módulo */
  complementos?: MapaComplementos | null
  /** Reabre a escolha de complementos de um item do carrinho */
  onEditarComplementos?: (chave: string, item: ItemCarrinhoCatalogo) => void
  modo: TipoVenda
  config: ConfigCatalogoPublica
  /** Formas aceitas na retirada/entrega (Configurações > Pagamento), usadas sem pagamento online */
  formasNaEntrega: FormaPagamentoPedido[]
  /** WhatsApp da loja: recebe o resumo do pedido quando não há pagamento online */
  whatsappLoja: string
  onAlterarQuantidade: (chave: string, quantidade: number) => void
  onRemover: (chave: string) => void
  onPedidoCriado: () => void
  /** Cardápio Food: "sacola" no lugar de "carrinho" e títulos na fonte do cardápio */
  food?: boolean
}

type OpcaoForma = { id: FormaPagamentoPedido; titulo: string; detalhe: string; icone: typeof QrCode }

const OPCOES: Record<FormaPagamentoPedido, OpcaoForma> = {
  pix: { id: "pix", titulo: "PIX", detalhe: "", icone: QrCode },
  dinheiro: { id: "dinheiro", titulo: "Dinheiro", detalhe: "", icone: Banknote },
  cartao_debito: { id: "cartao_debito", titulo: "Cartão de débito", detalhe: "", icone: Wallet },
  cartao_credito: { id: "cartao_credito", titulo: "Cartão de crédito", detalhe: "", icone: CreditCard },
}

function lerCliente(chave: string) {
  try {
    const salvo = JSON.parse(localStorage.getItem(chave) || "{}")
    return { nome: salvo.nome || "", telefone: salvo.telefone || "", email: salvo.email || "" }
  } catch {
    return { nome: "", telefone: "", email: "" }
  }
}

/** Último endereço usado neste navegador (por loja) */
function lerEndereco(chave: string): EnderecoCheckout {
  try {
    const salvo = JSON.parse(localStorage.getItem(chave) || "{}")
    return { ...ENDERECO_VAZIO, ...(salvo.endereco ?? {}) }
  } catch {
    return { ...ENDERECO_VAZIO }
  }
}

export default function CarrinhoCatalogoSheet({
  aberto,
  onMudarAberto,
  estabelecimentoId,
  slug,
  itens,
  produtos,
  cardapioPizza = null,
  onEditarPizza,
  delivery = null,
  combos = [],
  complementos = null,
  onEditarComplementos,
  onEditarCombo,
  modo,
  config,
  formasNaEntrega,
  whatsappLoja,
  onAlterarQuantidade,
  onRemover,
  onPedidoCriado,
  food = false,
}: CarrinhoCatalogoSheetProps) {
  const chaveCliente = chaveLocalDoEstabelecimento("cliente_catalogo", estabelecimentoId)
  const [etapa, setEtapa] = useState<"carrinho" | "dados">("carrinho")
  const [cliente, setCliente] = useState(() => lerCliente(chaveCliente))
  const [observacoes, setObservacoes] = useState("")
  const [forma, setForma] = useState<FormaPagamentoPedido | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  // Delivery: atendimento, endereço e troco (só com o módulo)
  const [atendimento, setAtendimento] = useState<Atendimento>(() => (delivery ? atendimentoPadrao(delivery) : "retirada"))
  const [endereco, setEndereco] = useState<EnderecoCheckout>(() => lerEndereco(chaveCliente))
  const [troco, setTroco] = useState<{ precisa: boolean; valor: number }>({ precisa: false, valor: 0 })
  const [buscandoCep, setBuscandoCep] = useState(false)
  // Último CEP pedido: resposta de um CEP anterior que chegue atrasada é ignorada
  const ultimoCep = useRef("")
  useEffect(() => {
    if (!delivery) return
    if ((atendimento === "entrega" && !delivery.aceita_entrega) || (atendimento === "retirada" && !delivery.aceita_retirada)) {
      setAtendimento(atendimentoPadrao(delivery))
    }
  }, [delivery, atendimento])

  const pagamentoOnline = config.pagamento_online
  const formasAtivas = useMemo<OpcaoForma[]>(() => {
    if (!pagamentoOnline) return formasNaEntrega.map(f => OPCOES[f])
    return [
      ...(config.pix ? [{ ...OPCOES.pix, detalhe: "Aprovação na hora" }] : []),
      ...(config.credito
        ? [{ ...OPCOES.cartao_credito, detalhe: config.max_parcelas > 1 ? `Em até ${config.max_parcelas}x` : "À vista" }]
        : []),
      ...(config.debito ? [{ ...OPCOES.cartao_debito, detalhe: "Débito online" }] : []),
    ]
  }, [pagamentoOnline, formasNaEntrega, config.pix, config.credito, config.debito, config.max_parcelas])

  useEffect(() => {
    if (!aberto) {
      setEtapa("carrinho")
      setErro(null)
    }
  }, [aberto])

  useEffect(() => {
    if ((!forma || !formasAtivas.some(f => f.id === forma)) && formasAtivas.length > 0) setForma(formasAtivas[0].id)
  }, [forma, formasAtivas])

  const linhas = useMemo(
    () =>
      itens
        .map(item => {
          const produto = produtos.get(item.produtoId)
          if (!produto) return null
          if (item.pizza) {
            // Pizza: preço da montagem (0 = algo saiu do cardápio; o cliente edita ou remove)
            const valida = !!cardapioPizza && !validarMontagem(cardapioPizza, item.produtoId, item.pizza, item.quantidade)
            const preco = valida ? precoDaMontagem(cardapioPizza!, item.produtoId, item.pizza, item.quantidade) : null
            return {
              item,
              chave: chaveItem(item),
              produto,
              unitario: preco?.unitario ?? 0,
              total: preco?.total ?? 0,
              disponivel: null,
              detalhes: cardapioPizza ? descreverMontagem(cardapioPizza, item.pizza) : [],
            }
          }
          if (item.combo) {
            // Combo fechado: preço fixo; 0 = algo saiu do cardápio (editar ou remover)
            const combo = combos.find(c => c.id === item.produtoId)
            const valido = !!combo && !faltaNoCombo(combo, item.combo, cardapioPizza)
            return {
              item,
              chave: chaveItem(item),
              produto,
              unitario: valido ? combo!.preco : 0,
              total: valido ? combo!.preco * item.quantidade : 0,
              disponivel: null,
              detalhes: combo ? descreverCombo(combo, item.combo, cardapioPizza) : [],
            }
          }
          // Complementos: preço do produto + opções; 0 = algo saiu do cardápio (editar ou remover)
          const grupos = complementos?.[item.produtoId] ?? []
          const comComplementos = !!item.complementos || grupos.length > 0
          const entradaCompl = item.complementos ?? { escolhas: [], observacao: "" }
          const complValido = !comComplementos || (!!complementos && !faltaNosComplementos(grupos, entradaCompl))
          const base = precoUnitario(produto, modo)
          const unitario = !complValido ? 0 : comComplementos ? Math.round((base + adicionalDe(grupos, entradaCompl)) * 100) / 100 : base
          return {
            item,
            chave: chaveItem(item),
            produto,
            unitario,
            total: unitario * item.quantidade,
            disponivel: disponivelParaCompra(produto, item.varianteId),
            detalhes: comComplementos ? detalhesDe(grupos, entradaCompl) : ([] as string[]),
            complementosInvalidos: !complValido,
          }
        })
        .filter((l): l is NonNullable<typeof l> => l !== null),
    [itens, produtos, modo, cardapioPizza, combos, complementos]
  )

  const total = linhas.reduce((soma, l) => soma + l.total, 0)
  // Delivery: mesmas regras do servidor, só para mostrar e avisar
  const bloqueio = bloqueioDosPedidos(delivery)
  const taxa = taxaDeEntrega(delivery, atendimento, endereco.bairro_id)
  const totalPedido = Math.round((total + (taxa ?? 0)) * 100) / 100
  const faltaMinimo = faltaParaMinimo(delivery, atendimento, total)
  const erroEndereco = delivery && atendimento === "entrega" ? faltaNoEndereco(delivery, endereco) : null
  const previsao = textoPrevisao(delivery, atendimento)
  const faltaAtacado = modo === "atacado" ? Math.max(config.atacado_pedido_minimo - total, 0) : 0
  const excedeEstoque = linhas.some(l => l.disponivel !== null && l.item.quantidade > l.disponivel)
  const temItemSemPreco = linhas.some(l => l.unitario <= 0)
  const podeAvancar = linhas.length > 0 && faltaAtacado <= 0 && !excedeEstoque && !temItemSemPreco && !bloqueio

  const telefoneDigitos = cliente.telefone.replace(/\D/g, "")
  const email = cliente.email.trim()
  const emailValido = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
  const dadosValidos =
    cliente.nome.trim().split(/\s+/).length >= 2 &&
    telefoneDigitos.length >= 10 &&
    // E-mail é exigido pelo Mercado Pago; sem pagamento online é opcional
    (pagamentoOnline ? emailValido : !email || emailValido) &&
    !!forma &&
    !bloqueio &&
    !erroEndereco &&
    taxa !== null &&
    faltaMinimo <= 0 &&
    !(forma === "dinheiro" && troco.precisa && troco.valor < totalPedido)

  const finalizar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!dadosValidos || !forma || enviando) return
    setEnviando(true)
    setErro(null)
    // A aba do WhatsApp precisa ser aberta ainda dentro do clique (senão o
    // navegador bloqueia); ela recebe a mensagem depois que o pedido é criado.
    const enviarNoWhatsApp = !pagamentoOnline && linkWhatsAppLoja(whatsappLoja, "") !== null
    const janelaWhatsApp = enviarNoWhatsApp ? window.open("", "_blank") : null
    try {
      try {
        localStorage.setItem(chaveCliente, JSON.stringify(delivery && atendimento === "entrega" ? { ...cliente, endereco } : { ...cliente, endereco: lerEndereco(chaveCliente) }))
      } catch {
        /* sem storage */
      }
      const pedido = await lojaOnlineService.criarPedido({
        estabelecimento_id: estabelecimentoId,
        tipo_venda: modo,
        forma_pagamento: forma,
        cliente: { nome: cliente.nome.trim(), telefone: telefoneDigitos, email: email || undefined },
        itens: linhas.map(l => ({
          produto_id: l.item.produtoId,
          variante_id: l.item.varianteId,
          quantidade: l.item.quantidade,
          pizza: l.item.pizza ?? null,
          combo: l.item.combo ?? null,
          ...(l.item.complementos ? { complementos: l.item.complementos } : {}),
        })),
        observacoes: observacoes.trim() || undefined,
        ...(delivery
          ? {
              atendimento,
              endereco: atendimento === "entrega" ? { ...endereco, cep: endereco.cep.replace(/\D/g, "") } : undefined,
              troco: forma === "dinheiro" && troco.precisa ? { precisa: true, valor: troco.valor } : undefined,
            }
          : {}),
      })
      onPedidoCriado()
      salvarTelefoneLoja(estabelecimentoId, whatsappLoja)
      if (pedido.resumo) {
        const link = linkWhatsAppLoja(whatsappLoja, montarMensagemPedido(pedido.resumo))
        if (link && janelaWhatsApp && !janelaWhatsApp.closed) janelaWhatsApp.location.href = link
      }
      window.location.href = pedido.checkout_url ?? `/${slug}/pedido/${pedido.pedido_id}`
    } catch (err) {
      janelaWhatsApp?.close()
      setErro(err instanceof Error ? err.message : "Não foi possível criar o pedido.")
      setEnviando(false)
    }
  }

  return (
    <Sheet open={aberto} onOpenChange={onMudarAberto}>
      <SheetContent side="right" className="w-full sm:max-w-md p-0 gap-0">
        <SheetHeader className="border-b pr-12">
          <SheetTitle className={cn("flex items-center gap-2 text-lg", food && "font-food text-xl")}>
            {etapa === "dados" && (
              <button
                type="button"
                onClick={() => setEtapa("carrinho")}
                className="p-1 -ml-1 rounded-full hover:bg-accent cursor-pointer"
                aria-label={food ? "Voltar à sacola" : "Voltar ao carrinho"}
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            {etapa === "carrinho" ? (food ? "Sua sacola" : "Seu carrinho") : "Finalizar pedido"}
            {modo === "atacado" && (
              <span className="ml-auto text-xs font-semibold uppercase tracking-wide text-primary bg-primary/5 px-2 py-0.5 rounded-full">
                Atacado
              </span>
            )}
          </SheetTitle>
          <SheetDescription>
            {etapa === "carrinho"
              ? `${linhas.length} ${linhas.length === 1 ? "item" : "itens"}`
              : pagamentoOnline
                ? "Informe seus dados e a forma de pagamento"
                : "Informe seus dados e como prefere pagar"}
          </SheetDescription>
        </SheetHeader>

        {etapa === "carrinho" ? (
          <>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {linhas.length === 0 && (
                <div className="text-center py-16 text-muted-foreground">
                  <ShoppingBag className="h-10 w-10 mx-auto mb-3 text-gray-300" />
                  <p>{food ? "Sua sacola está vazia." : "Seu carrinho está vazio."}</p>
                </div>
              )}
              {linhas.map(l => (
                <div key={l.chave} className="flex gap-3 border border-border rounded-xl p-3">
                  <img
                    src={l.produto.urlImagem}
                    alt=""
                    className="w-16 h-16 rounded-lg object-cover flex-shrink-0"
                    onError={(e) => { (e.target as HTMLImageElement).src = "/placeholder-food.svg" }}
                  />
                  <div className="flex-1 min-w-0">
                    <p className={cn("font-semibold text-sm text-foreground leading-tight", food && "font-food text-base")}>{l.produto.nome}</p>
                    {l.item.varianteNome && <p className="text-xs text-muted-foreground">{l.item.varianteNome}</p>}
                    {l.detalhes.map((d, i) => (
                      <p key={i} className="text-xs text-muted-foreground leading-snug">{d}</p>
                    ))}
                    <p className="text-xs text-muted-foreground mt-0.5">{formatarReais(l.unitario)} / un.</p>
                    {l.unitario <= 0 && (
                      <p className="text-xs text-destructive font-medium mt-1" role="alert">
                        {l.item.pizza || l.item.combo
                          ? `Algo ${l.item.combo ? "deste combo" : "desta pizza"} saiu do cardápio. Edite ou remova.`
                          : "complementosInvalidos" in l && l.complementosInvalidos
                          ? "Os complementos deste item mudaram. Edite ou remova."
                          : "Indisponível para pedido online. Remova este item."}
                      </p>
                    )}
                    {l.item.combo && onEditarCombo && combos.some(c => c.id === l.item.produtoId) && (
                      <button
                        type="button"
                        onClick={() => onEditarCombo(l.chave, l.item)}
                        className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" /> Editar combo
                      </button>
                    )}
                    {"complementosInvalidos" in l && onEditarComplementos && complementos && !l.item.pizza && !l.item.combo
                      && ((complementos[l.item.produtoId]?.length ?? 0) > 0 || !!l.item.complementos) && (
                      <button
                        type="button"
                        onClick={() => onEditarComplementos(l.chave, l.item)}
                        className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" /> Editar
                      </button>
                    )}
                    {l.item.pizza && onEditarPizza && cardapioPizza && (
                      <button
                        type="button"
                        onClick={() => onEditarPizza(l.chave, l.item)}
                        className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" /> Editar pizza
                      </button>
                    )}
                    {l.disponivel !== null && l.item.quantidade > l.disponivel && (
                      <p className="text-xs text-destructive font-medium mt-1" role="alert">
                        {l.disponivel > 0 ? `Só temos ${l.disponivel} em estoque.` : "Esgotado. Remova este item."}
                      </p>
                    )}
                    <div className="flex items-center justify-between mt-2">
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 w-7 p-0 rounded-full"
                          onClick={() => onAlterarQuantidade(l.chave, l.item.quantidade - 1)}
                          aria-label={`Diminuir ${l.produto.nome}`}
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </Button>
                        <span className="w-8 text-center text-sm font-medium tabular-nums">{l.item.quantidade}</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 w-7 p-0 rounded-full"
                          onClick={() => onAlterarQuantidade(l.chave, l.item.quantidade + 1)}
                          disabled={(l.disponivel !== null && l.item.quantidade >= l.disponivel) || ((!!l.item.pizza || !!l.item.combo) && l.item.quantidade >= 99)}
                          aria-label={`Aumentar ${l.produto.nome}`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                        <button
                          type="button"
                          onClick={() => onRemover(l.chave)}
                          className="ml-1 p-1.5 text-muted-foreground/70 hover:text-destructive rounded-full cursor-pointer"
                          aria-label={`Remover ${l.produto.nome}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <span className="font-bold text-sm text-foreground tabular-nums">{formatarReais(l.total)}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {linhas.length > 0 && (
              <SheetFooter className="border-t bg-muted/50">
                {bloqueio && (
                  <p className="text-sm text-warning-foreground bg-warning/10 border border-warning/30 rounded-lg p-2.5" role="status">
                    {bloqueio}
                  </p>
                )}
                {faltaAtacado > 0 && (
                  <p className="text-sm text-warning-foreground bg-warning/10 border border-warning/30 rounded-lg p-2.5" role="status">
                    Pedido mínimo no atacado: {formatarReais(config.atacado_pedido_minimo)}. Faltam{" "}
                    <strong>{formatarReais(faltaAtacado)}</strong>.
                  </p>
                )}
                <div className="flex justify-between items-baseline">
                  <span className="text-muted-foreground">Total</span>
                  <span className={cn("text-2xl font-bold text-foreground tabular-nums", food && "font-food")}>{formatarReais(total)}</span>
                </div>
                <Button
                  onClick={() => setEtapa("dados")}
                  disabled={!podeAvancar}
                  className="w-full h-12 text-base font-semibold bg-primary hover:bg-primary-hover text-white cursor-pointer"
                >
                  Continuar
                </Button>
              </SheetFooter>
            )}
          </>
        ) : (
          <form onSubmit={finalizar} className="flex-1 flex flex-col min-h-0">
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="cat-nome">Nome completo</Label>
                <Input
                  id="cat-nome"
                  autoComplete="name"
                  value={cliente.nome}
                  onChange={(e) => setCliente(c => ({ ...c, nome: e.target.value }))}
                  maxLength={100}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-telefone">WhatsApp</Label>
                <Input
                  id="cat-telefone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  placeholder="(41) 99999-9999"
                  value={cliente.telefone}
                  onChange={(e) => setCliente(c => ({ ...c, telefone: formatarTelefone(e.target.value) }))}
                  maxLength={15}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-email">E-mail{!pagamentoOnline && " (opcional)"}</Label>
                <Input
                  id="cat-email"
                  type="email"
                  autoComplete="email"
                  value={cliente.email}
                  onChange={(e) => setCliente(c => ({ ...c, email: e.target.value }))}
                  maxLength={120}
                  required={pagamentoOnline}
                />
                {pagamentoOnline && (
                  <p className="text-xs text-muted-foreground">O comprovante do pagamento é enviado para este e-mail.</p>
                )}
              </div>
              {delivery && (
                <SecaoAtendimento
                  delivery={delivery}
                  atendimento={atendimento}
                  onAtendimento={setAtendimento}
                  endereco={endereco}
                  onEndereco={setEndereco}
                  buscandoCep={buscandoCep}
                  onBuscarCep={async (cep) => {
                    ultimoCep.current = cep
                    setBuscandoCep(true)
                    const achado = await buscarCep(cep)
                    if (ultimoCep.current !== cep) return
                    setBuscandoCep(false)
                    if (!achado) return
                    const porBairro = delivery.tipo_taxa === "bairro"
                    const doBairro = porBairro && achado.bairro
                      ? delivery.bairros.find(b => b.nome.localeCompare(achado.bairro!, "pt-BR", { sensitivity: "base" }) === 0)
                      : undefined
                    // CEP novo manda no endereço (número e complemento ficam).
                    // Taxa por bairro: só troca o bairro se ele estiver na lista da loja.
                    setEndereco(e => ({
                      ...e,
                      rua: achado.rua || "",
                      cidade: achado.cidade || e.cidade,
                      uf: achado.uf || e.uf,
                      ...(porBairro
                        ? (doBairro ? { bairro: doBairro.nome, bairro_id: doBairro.id } : {})
                        : { bairro: achado.bairro || "" }),
                    }))
                  }}
                  erroEndereco={erroEndereco}
                  faltaMinimo={faltaMinimo}
                />
              )}
              <div className="space-y-1.5">
                <Label htmlFor="cat-obs">Observações (opcional)</Label>
                <textarea
                  id="cat-obs"
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  maxLength={500}
                  rows={2}
                  className="w-full px-3 py-2 border border-input bg-background text-sm rounded-md resize-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium mb-2">
                  {pagamentoOnline ? "Forma de pagamento" : "Como prefere pagar na retirada/entrega?"}
                </legend>
                {formasAtivas.map(f => {
                  const Icone = f.icone
                  return (
                    <label
                      key={f.id}
                      className={`flex items-center gap-3 border rounded-xl p-3 cursor-pointer transition-colors ${
                        forma === f.id ? "border-primary bg-primary/5" : "border-border hover:border-primary/30"
                      }`}
                    >
                      <input
                        type="radio"
                        name="forma-pagamento"
                        value={f.id}
                        checked={forma === f.id}
                        onChange={() => setForma(f.id)}
                        className="accent-primary"
                      />
                      <Icone className="h-5 w-5 text-primary" aria-hidden="true" />
                      <span className="flex-1">
                        <span className="block text-sm font-medium text-foreground">{f.titulo}</span>
                        {f.detalhe && <span className="block text-xs text-muted-foreground">{f.detalhe}</span>}
                      </span>
                    </label>
                  )
                })}
              </fieldset>
              {delivery && forma === "dinheiro" && !pagamentoOnline && (
                <fieldset className="space-y-2 rounded-xl border border-border p-3">
                  <legend className="text-sm font-medium px-1">Precisa de troco?</legend>
                  <div className="flex gap-2">
                    {[false, true].map(v => (
                      <button key={String(v)} type="button" onClick={() => setTroco(t => ({ ...t, precisa: v }))}
                        className={`flex-1 rounded-lg border px-3 py-2 text-sm cursor-pointer ${troco.precisa === v ? "border-primary bg-primary/5 font-medium" : "border-border"}`}
                        aria-pressed={troco.precisa === v}>
                        {v ? "Sim" : "Não, tenho o valor certo"}
                      </button>
                    ))}
                  </div>
                  {troco.precisa && (
                    <div className="space-y-1">
                      <Label htmlFor="cat-troco">Troco para quanto?</Label>
                      <Input id="cat-troco" inputMode="decimal" placeholder="Ex.: 100"
                        value={troco.valor ? String(troco.valor).replace(".", ",") : ""}
                        onChange={(e) => setTroco(t => ({ ...t, valor: Number(e.target.value.replace(/[^\d,]/g, "").replace(",", ".")) || 0 }))} />
                      {troco.valor > 0 && troco.valor < totalPedido && (
                        <p className="text-xs font-medium text-destructive" role="alert">O valor precisa ser maior ou igual ao total ({formatarReais(totalPedido)}).</p>
                      )}
                    </div>
                  )}
                </fieldset>
              )}
            </div>

            <SheetFooter className="border-t bg-muted/50">
              {erro && (
                <p className="text-sm text-destructive bg-destructive/5 border border-destructive/30 rounded-lg p-2.5" role="alert">
                  {erro}
                </p>
              )}
              {delivery && (
                <dl className="space-y-0.5 text-sm">
                  <div className="flex justify-between"><dt className="text-muted-foreground">Produtos</dt><dd className="tabular-nums">{formatarReais(total)}</dd></div>
                  {atendimento === "entrega" && (
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Taxa de entrega</dt>
                      <dd className="tabular-nums">{taxa === null ? "escolha o bairro" : taxa > 0 ? formatarReais(taxa) : "grátis"}</dd>
                    </div>
                  )}
                  {previsao && <div className="flex justify-between"><dt className="text-muted-foreground">Previsão</dt><dd>{previsao.replace(/^(Entrega|Retirada) em /, "")}</dd></div>}
                </dl>
              )}
              <div className="flex justify-between items-baseline">
                <span className="text-muted-foreground">Total</span>
                <span className="text-2xl font-bold text-foreground tabular-nums">{formatarReais(delivery ? totalPedido : total)}</span>
              </div>
              <Button
                type="submit"
                disabled={!dadosValidos || enviando}
                className="w-full h-12 text-base font-semibold bg-primary hover:bg-primary-hover text-white cursor-pointer"
              >
                {enviando ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" /> {pagamentoOnline ? "Gerando pagamento..." : "Enviando pedido..."}
                  </>
                ) : pagamentoOnline ? (
                  "Ir para o pagamento"
                ) : (
                  "Enviar pedido"
                )}
              </Button>
              <p className="text-xs text-center text-muted-foreground">
                {pagamentoOnline
                  ? "Você será levado ao ambiente seguro do Mercado Pago."
                  : "Nada é cobrado agora. O pedido também é enviado para o WhatsApp da loja."}
              </p>
            </SheetFooter>
          </form>
        )}
      </SheetContent>
    </Sheet>
  )
}


/** Entrega ou retirada e o endereço (módulo Delivery) */
function SecaoAtendimento({
  delivery,
  atendimento,
  onAtendimento,
  endereco,
  onEndereco,
  buscandoCep,
  onBuscarCep,
  erroEndereco,
  faltaMinimo,
}: {
  delivery: ConfigDeliveryPublica
  atendimento: Atendimento
  onAtendimento: (a: Atendimento) => void
  endereco: EnderecoCheckout
  onEndereco: (f: (e: EnderecoCheckout) => EnderecoCheckout) => void
  buscandoCep: boolean
  onBuscarCep: (cep: string) => void
  erroEndereco: string | null
  faltaMinimo: number
}) {
  const [tocou, setTocou] = useState(false)
  const campo = (k: keyof EnderecoCheckout) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setTocou(true)
    const v = e.target.value
    onEndereco(atual => ({ ...atual, [k]: v }))
  }
  const opcoes = [
    ...(delivery.aceita_entrega ? [{ id: "entrega" as const, titulo: "Entrega", texto: "No meu endereço", Icone: Bike }] : []),
    ...(delivery.aceita_retirada ? [{ id: "retirada" as const, titulo: "Retirada", texto: "Busco na loja", Icone: IconeLoja }] : []),
  ]
  return (
    <div className="space-y-3">
      {opcoes.length > 1 && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Entrega ou retirada">
          {opcoes.map(o => (
            <button key={o.id} type="button" role="radio" aria-checked={atendimento === o.id} onClick={() => onAtendimento(o.id)}
              className={`flex items-center gap-2 rounded-xl border p-3 text-left cursor-pointer ${atendimento === o.id ? "border-primary bg-primary/5" : "border-border hover:border-primary/30"}`}>
              <o.Icone className="h-5 w-5 text-primary" aria-hidden="true" />
              <span>
                <span className="block text-sm font-medium">{o.titulo}</span>
                <span className="block text-xs text-muted-foreground">{o.texto}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {opcoes.length === 1 && (
        <p className="text-sm text-muted-foreground">{opcoes[0].id === "entrega" ? "Esta loja trabalha só com entrega." : "Esta loja trabalha só com retirada no local."}</p>
      )}

      {atendimento === "entrega" && (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium mb-1">Endereço de entrega</legend>
          <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
            <div className="space-y-1">
              <Label htmlFor="cat-cep">CEP (opcional)</Label>
              <Input id="cat-cep" inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" value={endereco.cep}
                onChange={(e) => {
                  const cep = formatarCepDigitado(e.target.value)
                  onEndereco(a => ({ ...a, cep }))
                  if (cep.replace(/\D/g, "").length === 8) onBuscarCep(cep)
                }} />
            </div>
            {buscandoCep && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground mb-2" aria-label="Buscando CEP" />}
          </div>
          <div className="grid grid-cols-[1fr_90px] gap-2">
            <div className="space-y-1">
              <Label htmlFor="cat-rua">Rua</Label>
              <Input id="cat-rua" autoComplete="address-line1" maxLength={150} value={endereco.rua} onChange={campo("rua")} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cat-numero">Número</Label>
              <Input id="cat-numero" maxLength={20} value={endereco.numero} onChange={campo("numero")} />
            </div>
          </div>
          {delivery.tipo_taxa === "bairro" ? (
            <div className="space-y-1">
              <Label htmlFor="cat-bairro">Bairro</Label>
              <select id="cat-bairro" value={endereco.bairro_id ?? ""}
                onChange={(e) => { setTocou(true); const b = delivery.bairros.find(x => x.id === e.target.value); onEndereco(a => ({ ...a, bairro_id: b?.id ?? null, bairro: b?.nome ?? "" })) }}
                className="w-full h-10 px-3 border border-input bg-background text-sm rounded-md">
                <option value="">Escolha o bairro</option>
                {delivery.bairros.map(b => (
                  <option key={b.id} value={b.id}>{b.nome} · {b.taxa > 0 ? formatarReais(b.taxa) : "grátis"}</option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">Não achou seu bairro? A loja não entrega nele; escolha retirada{delivery.aceita_retirada ? "" : " ou fale com a loja"}.</p>
            </div>
          ) : (
            <div className="space-y-1">
              <Label htmlFor="cat-bairro">Bairro</Label>
              <Input id="cat-bairro" maxLength={80} value={endereco.bairro} onChange={campo("bairro")} />
            </div>
          )}
          <div className="grid grid-cols-[1fr_70px] gap-2">
            <div className="space-y-1">
              <Label htmlFor="cat-cidade">Cidade</Label>
              <Input id="cat-cidade" autoComplete="address-level2" maxLength={80} value={endereco.cidade} onChange={campo("cidade")} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cat-uf">UF</Label>
              <Input id="cat-uf" autoComplete="address-level1" maxLength={2} value={endereco.uf}
                onChange={(e) => { setTocou(true); const uf = e.target.value.toUpperCase(); onEndereco(a => ({ ...a, uf })) }} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="cat-compl">Complemento (opcional)</Label>
            <Input id="cat-compl" maxLength={100} placeholder="Apto, bloco, casa" value={endereco.complemento} onChange={campo("complemento")} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="cat-ref">Ponto de referência (opcional)</Label>
            <Input id="cat-ref" maxLength={200} placeholder="Ex.: portão azul, ao lado da farmácia" value={endereco.referencia} onChange={campo("referencia")} />
          </div>
          {tocou && erroEndereco && <p className="text-xs font-medium text-destructive" role="alert">{erroEndereco}</p>}
          {faltaMinimo > 0 && (
            <p className="text-sm text-warning-foreground bg-warning/10 border border-warning/30 rounded-lg p-2.5" role="status">
              Pedido mínimo para entrega: {formatarReais(delivery.pedido_minimo_entrega)}. Faltam <strong>{formatarReais(faltaMinimo)}</strong> em produtos.
            </p>
          )}
        </fieldset>
      )}
    </div>
  )
}
