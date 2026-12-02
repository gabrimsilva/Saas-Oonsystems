-- Módulo Pizzaria, etapa 2: categorias de sabor próprias (Tradicionais,
-- Especiais, Doces...). Usar as categorias de produto faria abas vazias
-- aparecerem no catálogo e no PDV. As tabelas pizza_* ainda estão vazias.
-- Desfazer: supabase/rollbacks/20261203120000_pizzaria_categorias_desfazer.sql

CREATE TABLE IF NOT EXISTS public.pizza_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    nome VARCHAR(60) NOT NULL CHECK (length(btrim(nome)) > 0),
    ordem INTEGER NOT NULL DEFAULT 0,
    ativo BOOLEAN NOT NULL DEFAULT true,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id, estabelecimento_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS pizza_categorias_nome_uk ON public.pizza_categorias (estabelecimento_id, lower(btrim(nome)));

-- Troca as referências (de categorias de produto para categorias de sabor)
DO $$
DECLARE
    c RECORD;
BEGIN
    FOR c IN
        SELECT conrelid::regclass AS tabela, conname
          FROM pg_constraint
         WHERE contype = 'f'
           AND confrelid = 'public.categorias'::regclass
           AND conrelid IN ('public.pizza_sabores'::regclass, 'public.pizza_produto_categorias'::regclass)
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tabela, c.conname);
    END LOOP;
END $$;

DO $$ BEGIN
    ALTER TABLE public.pizza_sabores
        ADD CONSTRAINT pizza_sabores_categoria_fk FOREIGN KEY (categoria_id, estabelecimento_id)
        REFERENCES public.pizza_categorias (id, estabelecimento_id) ON DELETE SET NULL (categoria_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE public.pizza_produto_categorias
        ADD CONSTRAINT pizza_produto_categorias_categoria_fk FOREIGN KEY (categoria_id, estabelecimento_id)
        REFERENCES public.pizza_categorias (id, estabelecimento_id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Mesmas regras de acesso das outras tabelas pizza_*
ALTER TABLE public.pizza_categorias ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pizza_categorias FROM anon, PUBLIC;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.pizza_categorias FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pizza_categorias TO authenticated;

DROP POLICY IF EXISTS pizza_categorias_select ON public.pizza_categorias;
CREATE POLICY pizza_categorias_select ON public.pizza_categorias FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()));
DROP POLICY IF EXISTS pizza_categorias_insert ON public.pizza_categorias;
CREATE POLICY pizza_categorias_insert ON public.pizza_categorias FOR INSERT TO authenticated
    WITH CHECK (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()));
DROP POLICY IF EXISTS pizza_categorias_update ON public.pizza_categorias;
CREATE POLICY pizza_categorias_update ON public.pizza_categorias FOR UPDATE TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
           AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))
    WITH CHECK (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()));
DROP POLICY IF EXISTS pizza_categorias_delete ON public.pizza_categorias;
CREATE POLICY pizza_categorias_delete ON public.pizza_categorias FOR DELETE TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
           AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()));
DROP POLICY IF EXISTS pizza_categorias_modulo ON public.pizza_categorias;
CREATE POLICY pizza_categorias_modulo ON public.pizza_categorias AS RESTRICTIVE FOR ALL TO authenticated
    USING (public.fn_modulo_ativo(estabelecimento_id, 'pizzaria'))
    WITH CHECK (public.fn_modulo_ativo(estabelecimento_id, 'pizzaria'));
