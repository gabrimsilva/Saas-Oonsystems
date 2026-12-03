/**
 * Via do entregador (cupom 70 mm): endereço, contato, o que cobrar e os itens
 * para conferir a sacola, sem preços por item. Impressa pelo painel de
 * entrega do Kanban Food, separada da via da cozinha/balcão.
 */

import { configuracaoService } from '@/services'
import { qzTrayService } from '@/lib/qzTrayService'
import { detalhesPizza } from '@/features/pizzaria/itemPizza'
import { situacaoPagamento, type PedidoParaEntrega } from './mensagem'

export interface PedidoViaEntrega extends PedidoParaEntrega {
  cliente_telefone?: string | null
  previsao_entrega?: string | null
  observacoes?: string | null
  itens?: unknown
}

const FORMAS: Record<string, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  cartao_debito: 'Cartão de débito',
  cartao_credito: 'Cartão de crédito',
}

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const esc = (t: unknown) =>
  String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const linha = (rotulo: string, valor: unknown) =>
  valor === null || valor === undefined || String(valor).trim() === '' ? '' : `<div class="row"><b>${esc(rotulo)}:</b> ${esc(valor)}</div>`

export function htmlViaEntrega(p: PedidoViaEntrega, nomeLoja: string, entregador?: string | null): string {
  const { pago, aReceber } = situacaoPagamento(p)
  const forma = FORMAS[p.forma_pagamento ?? ''] ?? p.forma_pagamento ?? 'Na entrega'
  const cliente = [p.cliente_nome, p.cliente_sobrenome].filter(Boolean).join(' ').trim()
  const rua = p.cliente_endereco ? `${p.cliente_endereco}${p.cliente_numero ? `, ${p.cliente_numero}` : ''}` : 'Endereço não informado'
  const cidade = [p.cliente_cidade, p.cliente_estado].filter(Boolean).join(' - ')
  const troco = !pago && p.precisa_troco && p.valor_troco ? Math.max(Number(p.valor_troco) - aReceber, 0) : null
  const itens = (Array.isArray(p.itens) ? p.itens : []).map((i) => {
    const item = i as { quantidade?: number; produto?: { nome?: string }; nome?: string }
    const det = detalhesPizza(i) ?? []
    return `<div class="item">${esc(item.quantidade ?? 1)}x ${esc(item.produto?.nome ?? item.nome ?? 'Item')}</div>`
      + det.map((d) => `<div class="sub">${esc(d)}</div>`).join('')
  }).join('')

  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Via do entregador #${esc(p.codigo_pedido || p.pedido_id)}</title>
<style>
  @page { size: 70mm auto; margin: 0; }
  body { width: 70mm; margin: 0; padding: 2mm; font-family: "Courier New", Courier, monospace; font-size: 12px; color: #000; line-height: 1.25; word-break: break-word; }
  .c { text-align: center; } .t { font-size: 15px; font-weight: 900; } .big { font-size: 16px; font-weight: 900; }
  .hr { border-top: 2px dashed #000; margin: 6px 0; } .row { margin-bottom: 2px; } .item { font-weight: 700; margin-top: 3px; } .sub { margin-left: 3mm; font-size: 11px; }
  .box { border: 2px solid #000; padding: 4px; margin: 6px 0; text-align: center; }
</style></head><body>
  <div class="c t">VIA DO ENTREGADOR</div>
  <div class="c">${esc(nomeLoja)}</div>
  <div class="c big">Pedido #${esc(p.codigo_pedido || p.pedido_id)}</div>
  ${entregador ? `<div class="c">Entregador: ${esc(entregador)}</div>` : ''}
  <div class="hr"></div>
  ${linha('Cliente', cliente)}
  ${linha('Telefone', p.cliente_telefone)}
  <div class="row big">${esc(rua)}</div>
  ${linha('Complemento', p.cliente_complemento)}
  ${linha('Referência', p.cliente_referencia)}
  ${linha('Bairro', p.cliente_bairro)}
  ${linha('Cidade', cidade)}
  ${linha('CEP', p.cliente_cep)}
  ${linha('Previsão', p.previsao_entrega)}
  <div class="box">
    ${pago ? '<div class="big">PAGO ONLINE</div><div>Não cobrar</div>'
      : `<div>${esc(forma)}</div><div class="big">COBRAR ${esc(reais(aReceber))}</div>${troco !== null ? `<div>Troco para ${esc(reais(Number(p.valor_troco)))}: levar ${esc(reais(troco))}</div>` : ''}`}
  </div>
  ${p.observacoes ? `${linha('Obs. do pedido', p.observacoes)}` : ''}
  <div class="hr"></div>
  <div class="row"><b>Conferir na sacola:</b></div>
  ${itens || '<div class="sub">—</div>'}
  <div class="hr"></div>
  <div class="c">Assinatura: ____________________</div>
</body></html>`
}

/** Mesma impressora do cupom (QZ Tray configurado) ou a janela de impressão */
export async function imprimirViaEntrega(html: string): Promise<void> {
  try {
    const [usarQZ, impressora] = await Promise.all([
      configuracaoService.buscarPorChave('usar_qz_tray'),
      configuracaoService.buscarPorChave('impressora_padrao'),
    ])
    if (usarQZ?.valor === 'true' && impressora?.valor) {
      if (await qzTrayService.printHTML(impressora.valor, html)) return
    }
  } catch (e) {
    console.error('Via do entregador: QZ Tray indisponível, usando a janela de impressão', e)
  }
  const janela = window.open('', '_blank')
  if (!janela) throw new Error('O navegador bloqueou a janela de impressão')
  janela.document.write(html)
  janela.document.close()
  janela.onload = () => {
    janela.print()
    janela.close()
  }
}
