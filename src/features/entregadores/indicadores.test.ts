import { describe, expect, it } from 'vitest'
import { duracaoMinutos, indicadoresEntregas, type Entrega } from './entregadoresService'

const e = (p: Partial<Entrega>): Entrega => ({
  id: Math.random().toString(), pedido_ref: 'p', codigo_pedido: '1', bairro: 'Centro', entregador_id: 'a', entregador_nome: 'João',
  status: 'concluida', atribuido_em: null, saiu_em: '2026-12-03T20:00:00Z', concluido_em: '2026-12-03T20:30:00Z', cancelado_em: null,
  criado_em: '2026-12-03T19:50:00Z', ...p,
})

describe('indicadores de entregas', () => {
  it('média só com entregas concluídas com saída e conclusão', () => {
    const r = indicadoresEntregas([
      e({}),
      e({ concluido_em: '2026-12-03T20:10:00Z', entregador_nome: 'Maria' }),
      e({ saiu_em: null }), // sem saída: conta como concluída, fora da média
      e({ status: 'cancelada', concluido_em: null }), // cancelada não conta
      e({ status: 'em_rota', concluido_em: null }),
    ])
    expect(r.concluidas).toBe(3)
    expect(r.andamento).toBe(1)
    expect(r.mediaMinutos).toBe(20)
    expect(r.porEntregador).toEqual([{ nome: 'João', qtd: 2 }, { nome: 'Maria', qtd: 1 }])
  })

  it('duração inválida fica de fora', () => {
    expect(duracaoMinutos(e({ concluido_em: '2026-12-03T19:00:00Z' }))).toBeNull()
    expect(duracaoMinutos(e({ status: 'cancelada' }))).toBeNull()
    expect(indicadoresEntregas([]).mediaMinutos).toBeNull()
  })
})
