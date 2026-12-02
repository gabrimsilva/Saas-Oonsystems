/**
 * Casos de preço usados nos testes da tela e no ensaio da função do banco
 * (pizza_precificar): os dois têm de chegar ao mesmo valor.
 */
import type { EntradaPrecoPizza } from './preco'

export interface CasoPreco {
  nome: string
  entrada: EntradaPrecoPizza
  esperado: { base: number; unitario: number; total: number; custoUnitario: number | null }
}

export const CASOS_PRECO: CasoPreco[] = [
  {
    nome: 'um sabor, sem extras',
    entrada: { regra: 'maior', sabores: [{ preco: 45, custo: 15 }], quantidade: 1 },
    esperado: { base: 45, unitario: 45, total: 45, custoUnitario: 15 },
  },
  {
    nome: 'dois sabores pelo maior valor',
    entrada: { regra: 'maior', sabores: [{ preco: 45, custo: 15 }, { preco: 52.9, custo: 18 }], quantidade: 2 },
    esperado: { base: 52.9, unitario: 52.9, total: 105.8, custoUnitario: 16.5 },
  },
  {
    nome: 'dois sabores pela média exata',
    entrada: { regra: 'media', sabores: [{ preco: 45, custo: 15 }, { preco: 52.9, custo: 18 }], quantidade: 1 },
    esperado: { base: 48.95, unitario: 48.95, total: 48.95, custoUnitario: 16.5 },
  },
  {
    nome: 'três sabores pela média com arredondamento para cima',
    // (40 + 45 + 49,99) / 3 = 44,99666… → 45,00
    entrada: { regra: 'media', sabores: [{ preco: 40, custo: 10 }, { preco: 45, custo: 10 }, { preco: 49.99, custo: 11 }], quantidade: 1 },
    esperado: { base: 45, unitario: 45, total: 45, custoUnitario: 10.33 },
  },
  {
    nome: 'média que cai na metade do centavo',
    // (10,01 + 10,02) / 2 = 10,015 → 10,02
    entrada: { regra: 'media', sabores: [{ preco: 10.01, custo: null }, { preco: 10.02, custo: null }], quantidade: 1 },
    esperado: { base: 10.02, unitario: 10.02, total: 10.02, custoUnitario: null },
  },
  {
    nome: 'borda paga e adicionais com quantidade',
    entrada: {
      regra: 'maior',
      sabores: [{ preco: 50, custo: 20 }],
      borda: { preco: 8, custo: 3 },
      adicionais: [{ preco: 4.5, custo: 1.5, quantidade: 2 }, { preco: 3, custo: 1, quantidade: 1 }],
      quantidade: 3,
    },
    // 50 + 8 + 9 + 3 = 70; custo 20 + 3 + 3 + 1 = 27
    esperado: { base: 50, unitario: 70, total: 210, custoUnitario: 27 },
  },
  {
    nome: 'borda grátis',
    entrada: { regra: 'maior', sabores: [{ preco: 50, custo: 20 }], borda: { preco: 0, custo: 0 }, quantidade: 1 },
    esperado: { base: 50, unitario: 50, total: 50, custoUnitario: 20 },
  },
  {
    nome: 'custo faltando na borda não vira lucro',
    entrada: { regra: 'maior', sabores: [{ preco: 50, custo: 20 }], borda: { preco: 6, custo: null }, quantidade: 1 },
    esperado: { base: 50, unitario: 56, total: 56, custoUnitario: null },
  },
  {
    nome: 'centavos que somados em decimal dariam erro (0,1 + 0,2)',
    entrada: { regra: 'maior', sabores: [{ preco: 0.1, custo: 0.1 }], borda: { preco: 0.2, custo: 0.2 }, quantidade: 3 },
    esperado: { base: 0.1, unitario: 0.3, total: 0.9, custoUnitario: 0.3 },
  },
]
