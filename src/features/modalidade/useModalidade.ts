/**
 * Modalidade do cliente logado, carregada uma vez e compartilhada por todas
 * as telas (o usePermissoes também informa ao carregar os módulos).
 */

import { useEffect, useSyncExternalStore } from 'react'
import { moduloService } from '@/services/moduloService'
import { MODALIDADE_PADRAO, RECURSOS_DA_MODALIDADE, type Modalidade } from './modalidade'

let atual: Modalidade | null = null
let carregando: Promise<void> | null = null
const ouvintes = new Set<() => void>()

export function informarModalidade(m: Modalidade) {
  if (atual === m) return
  atual = m
  ouvintes.forEach((f) => f())
}

/** Esquece a modalidade (troca de usuário) */
export function limparModalidade() {
  atual = null
  ouvintes.forEach((f) => f())
}

function carregar() {
  carregando ??= moduloService
    .minhaConfiguracao()
    .then((c) => informarModalidade(c.modalidade))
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
