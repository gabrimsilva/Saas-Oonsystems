/**
 * Modalidade do cliente logado, carregada uma vez e compartilhada por todas
 * as telas (o usePermissoes também informa ao carregar os módulos).
 */

import { useEffect, useSyncExternalStore } from 'react'
import { moduloService } from '@/services/moduloService'
import { MODALIDADE_PADRAO, RECURSOS_DA_MODALIDADE, type Modalidade } from './modalidade'

let atual: Modalidade | null = null
/** Módulos ligados do cliente (null = ainda não carregados) */
let modulosAtuais: string[] | null = null
let carregando: Promise<void> | null = null
const ouvintes = new Set<() => void>()

export function informarModalidade(m: Modalidade, modulos?: string[] | null) {
  const mudouModulos = modulos !== undefined && JSON.stringify(modulos) !== JSON.stringify(modulosAtuais)
  if (atual === m && !mudouModulos) return
  atual = m
  if (modulos !== undefined) modulosAtuais = modulos
  versao++
  ouvintes.forEach((f) => f())
}
let versao = 0

/** Esquece a modalidade (troca de usuário) */
export function limparModalidade() {
  atual = null
  modulosAtuais = null
  versao++
  ouvintes.forEach((f) => f())
}

function carregar() {
  carregando ??= moduloService
    .minhaConfiguracao()
    .then((c) => informarModalidade(c.modalidade, c.modulos))
    .catch(() => informarModalidade(MODALIDADE_PADRAO))
    .finally(() => { carregando = null })
  return carregando
}

const assinar = (f: () => void) => {
  ouvintes.add(f)
  return () => { ouvintes.delete(f) }
}

export function useModalidade() {
  const modalidade = useSyncExternalStore(assinar, () => atual, () => null)
  useEffect(() => {
    if (atual === null) carregar()
  }, [])
  const efetiva = modalidade ?? MODALIDADE_PADRAO
  return { modalidade: efetiva, recursos: RECURSOS_DA_MODALIDADE[efetiva], carregada: modalidade !== null }
}

/** Módulo ligado para o cliente? (false enquanto carrega; o banco também trava) */
export function useModuloAtivo(codigo: string): boolean {
  useSyncExternalStore(assinar, () => versao, () => 0)
  useEffect(() => {
    if (modulosAtuais === null) carregar()
  }, [])
  return !!modulosAtuais?.includes(codigo)
}
