/**
 * Resumo do horário para o topo do cardápio Food ("até 23:00", "abre amanhã
 * às 18:00"), a partir da grade salva em Configurações › Horários
 * (`horario_funcionamento`: 7 dias, segunda primeiro).
 */

interface Dia {
  aberto: boolean
  abertura: string
  fechamento: string
}

export interface ResumoHorario {
  aberto: boolean
  /** "até 23:00", "abre às 18:00", "abre amanhã às 18:00", "abre sex. às 18:00" */
  detalhe: string
}

const DIAS_CURTOS = ['seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.', 'dom.']

const minutos = (hhmm: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm?.trim() ?? '')
  if (!m) return null
  const h = Number(m[1]), mi = Number(m[2])
  return h < 24 && mi < 60 ? h * 60 + mi : null
}

const lerGrade = (json: string): Dia[] | null => {
  try {
    const lista = JSON.parse(json)
    if (!Array.isArray(lista) || lista.length !== 7) return null
    return lista.map((d) => ({ aberto: !!d?.aberto, abertura: String(d?.abertura ?? ''), fechamento: String(d?.fechamento ?? '') }))
  } catch {
    return null
  }
}

/** Janela do dia em minutos; fechamento <= abertura vira o dia seguinte (00:00 = meia-noite) */
const janela = (d: Dia): { ini: number; fim: number } | null => {
  if (!d.aberto) return null
  const ini = minutos(d.abertura), f = minutos(d.fechamento)
  if (ini === null || f === null) return null
  return { ini, fim: f <= ini ? f + 24 * 60 : f }
}

const rotuloFechamento = (hhmm: string) => (minutos(hhmm) === 0 ? 'meia-noite' : hhmm)

export function resumoHorario(json: string | null | undefined, agora: Date = new Date()): ResumoHorario | null {
  const grade = json ? lerGrade(json) : null
  if (!grade) return null
  const hoje = (agora.getDay() + 6) % 7 // segunda = 0
  const ontem = (hoje + 6) % 7
  const agoraMin = agora.getHours() * 60 + agora.getMinutes()

  // Madrugada: ainda dentro da janela de ontem que passou da meia-noite
  const jOntem = janela(grade[ontem])
  if (jOntem && jOntem.fim > 24 * 60 && agoraMin < jOntem.fim - 24 * 60) {
    return { aberto: true, detalhe: `até ${rotuloFechamento(grade[ontem].fechamento)}` }
  }
  const jHoje = janela(grade[hoje])
  if (jHoje && agoraMin >= jHoje.ini && agoraMin < jHoje.fim) {
    return { aberto: true, detalhe: `até ${rotuloFechamento(grade[hoje].fechamento)}` }
  }
  if (jHoje && agoraMin < jHoje.ini) {
    return { aberto: false, detalhe: `abre às ${grade[hoje].abertura}` }
  }
  for (let i = 1; i <= 7; i++) {
    const dia = (hoje + i) % 7
    if (janela(grade[dia])) {
      const quando = i === 1 ? 'amanhã' : DIAS_CURTOS[dia]
      return { aberto: false, detalhe: `abre ${quando} às ${grade[dia].abertura}` }
    }
  }
  return { aberto: false, detalhe: 'sem horário definido' }
}
