import { describe, expect, it } from 'vitest'
import { resumoHorario } from './horario'

const dia = (aberto: boolean, abertura = '18:00', fechamento = '23:00') => ({ nome: '', aberto, abertura, fechamento })
// segunda a sábado 18–23, sábado até meia-noite, domingo fechado
const grade = JSON.stringify([dia(true), dia(true), dia(true), dia(true), dia(true), dia(true, '17:00', '00:00'), dia(false)])
// 2026-12-04 é sexta-feira
const em = (d: string) => new Date(`${d}:00`)

describe('resumoHorario', () => {
  it('aberto mostra até quando', () => {
    expect(resumoHorario(grade, em('2026-12-04T20:30'))).toEqual({ aberto: true, detalhe: 'até 23:00' })
  })
  it('antes de abrir mostra o horário de hoje', () => {
    expect(resumoHorario(grade, em('2026-12-04T10:00'))).toEqual({ aberto: false, detalhe: 'abre às 18:00' })
  })
  it('depois de fechar mostra o próximo dia', () => {
    expect(resumoHorario(grade, em('2026-12-04T23:30'))).toEqual({ aberto: false, detalhe: 'abre amanhã às 17:00' })
  })
  it('fechamento 00:00 vira meia-noite', () => {
    expect(resumoHorario(grade, em('2026-12-05T22:00'))).toEqual({ aberto: true, detalhe: 'até meia-noite' })
  })
  it('pula o dia fechado', () => {
    expect(resumoHorario(grade, em('2026-12-06T12:00'))).toEqual({ aberto: false, detalhe: 'abre amanhã às 18:00' })
    expect(resumoHorario(grade, em('2026-12-05T00:30'))).toEqual({ aberto: false, detalhe: 'abre às 17:00' })
  })
  it('madrugada dentro do horário de ontem', () => {
    const tarde = JSON.stringify(Array.from({ length: 7 }, () => dia(true, '18:00', '02:00')))
    expect(resumoHorario(tarde, em('2026-12-04T01:15'))).toEqual({ aberto: true, detalhe: 'até 02:00' })
  })
  it('sem grade ou grade inválida', () => {
    expect(resumoHorario('')).toBeNull()
    expect(resumoHorario('{"x":1}')).toBeNull()
  })
})
