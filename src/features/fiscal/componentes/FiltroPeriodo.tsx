import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export interface Periodo {
  inicio: Date
  fim: Date
}

const inicioDoDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const somarDias = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

export type AtalhoPeriodo = 'hoje' | '7dias' | 'mes' | 'mes_anterior'

export function periodoDoAtalho(atalho: AtalhoPeriodo, agora = new Date()): Periodo {
  const hoje = inicioDoDia(agora)
  switch (atalho) {
    case 'hoje':
      return { inicio: hoje, fim: somarDias(hoje, 1) }
    case '7dias':
      return { inicio: somarDias(hoje, -6), fim: somarDias(hoje, 1) }
    case 'mes_anterior':
      return { inicio: new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1), fim: new Date(hoje.getFullYear(), hoje.getMonth(), 1) }
    default:
      return { inicio: new Date(hoje.getFullYear(), hoje.getMonth(), 1), fim: new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1) }
  }
}

const paraInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const deInput = (s: string) => {
  const [a, m, d] = s.split('-').map(Number)
  return a && m && d ? new Date(a, m - 1, d) : null
}

/** Datas inclusivas na tela; `fim` interno é exclusivo (dia seguinte). */
export function FiltroPeriodo({ valor, onChange, idBase }: { valor: Periodo; onChange: (p: Periodo) => void; idBase: string }) {
  const atalhos: Array<[AtalhoPeriodo, string]> = [['hoje', 'Hoje'], ['7dias', '7 dias'], ['mes', 'Este mês'], ['mes_anterior', 'Mês anterior']]
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="space-y-1">
        <Label htmlFor={`${idBase}-ini`} className="text-xs text-muted-foreground">De</Label>
        <Input id={`${idBase}-ini`} type="date" className="w-40" value={paraInput(valor.inicio)}
          onChange={(e) => { const d = deInput(e.target.value); if (d) onChange({ ...valor, inicio: d }) }} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idBase}-fim`} className="text-xs text-muted-foreground">Até</Label>
        <Input id={`${idBase}-fim`} type="date" className="w-40" value={paraInput(somarDias(valor.fim, -1))}
          onChange={(e) => { const d = deInput(e.target.value); if (d) onChange({ ...valor, fim: somarDias(d, 1) }) }} />
      </div>
      <div className="flex flex-wrap gap-1">
        {atalhos.map(([a, r]) => (
          <button key={a} type="button" onClick={() => onChange(periodoDoAtalho(a))}
            className="h-9 rounded-md border border-border bg-card px-3 text-xs text-foreground hover:bg-accent cursor-pointer">
            {r}
          </button>
        ))}
      </div>
    </div>
  )
}

export function SeletorAmbiente({ valor, onChange, id }: { valor: 1 | 2; onChange: (v: 1 | 2) => void; id: string }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">Ambiente</Label>
      <select id={id} value={valor} onChange={(e) => onChange(Number(e.target.value) === 1 ? 1 : 2)}
        className="h-9 rounded-md border border-input bg-card px-3 text-sm">
        <option value={2}>Homologação (testes)</option>
        <option value={1}>Produção</option>
      </select>
    </div>
  )
}
