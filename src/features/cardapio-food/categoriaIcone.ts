import {
  Beef, Beer, CakeSlice, Coffee, CupSoda, Drumstick, Fish, Gift, Hamburger, IceCreamCone,
  Pizza, Salad, Sandwich, Soup, UtensilsCrossed, Wine, type LucideIcon,
} from 'lucide-react'
import { normalizarBusca } from '@/components/catalogo/BuscaCatalogo'

/** Palavra no nome da categoria → ícone (a primeira que bater vale) */
const REGRAS: Array<[RegExp, LucideIcon]> = [
  [/combo|promo|kit/, Gift],
  [/pizza|esfih|calzone/, Pizza],
  [/hamb|burger|smash|\bx-|\bx /, Hamburger],
  [/lanche|sanduich|beirute|hot ?dog|cachorro|wrap|baguete/, Sandwich],
  [/cerveja|chopp?/, Beer],
  [/vinho|drink|bebida alcool|caipi/, Wine],
  [/cafe|cappuc/, Coffee],
  [/bebida|refri|suco|agua|drink/, CupSoda],
  [/acai|sorvete|gelad|milk/, IceCreamCone],
  [/sobremesa|doce|bolo|torta|brownie|confeit/, CakeSlice],
  [/salada|fit|vegano|vegetar|poke/, Salad],
  [/sopa|caldo/, Soup],
  [/frango|asa|coxinha|porc|petisc|frita/, Drumstick],
  [/peixe|sushi|japones|temaki|camar/, Fish],
  [/carne|churras|espet|grelhad|parmegian|prato|marmit|executiv/, Beef],
]

export function iconeDaCategoria(nome: string): LucideIcon {
  const n = normalizarBusca(nome)
  return REGRAS.find(([re]) => re.test(n))?.[1] ?? UtensilsCrossed
}
