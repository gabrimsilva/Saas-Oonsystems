-- Módulo Pizzaria, Fase 4: combos fechados.
-- Regras aprovadas: preço fixo; itens = pizza (card + tamanho definidos,
-- sabores escolhidos), produto fixo ou escolha entre produtos cadastrados;
-- sem borda e sem adicionais na pizza do combo (combo fechado); tirar
-- ingrediente é permitido sem desconto; disponível se ativo, na vigência e
-- com todos os itens disponíveis; produtos comuns baixam estoque.
-- Tabelas pizza_combos e pizza_combo_itens estão vazias (criadas na etapa 1).
-- Desfazer: supabase/rollbacks/20261204180000_pizzaria_combos_desfazer.sql

-- ------------------------------------------------------------ itens: tipo "escolha"
ALTER TABLE public.pizza_combo_itens ALTER COLUMN produto_id DROP NOT NULL;
ALTER TABLE public.pizza_combo_itens ADD COLUMN IF NOT EXISTS rotulo VARCHAR(80);
ALTER TABLE public.pizza_combo_itens DROP CONSTRAINT IF EXISTS pizza_combo_itens_tipo_check;
ALTER TABLE public.pizza_combo_itens DROP CONSTRAINT IF EXISTS pizza_combo_itens_check;
DO $$ BEGIN
    ALTER TABLE public.pizza_combo_itens ADD CONSTRAINT pizza_combo_itens_tipo_check CHECK (tipo IN ('pizza', 'produto', 'escolha'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.pizza_combo_itens ADD CONSTRAINT pizza_combo_itens_formato CHECK (
        (tipo = 'pizza' AND produto_id IS NOT NULL AND tamanho_id IS NOT NULL) OR
        (tipo = 'produto' AND produto_id IS NOT NULL AND tamanho_id IS NULL) OR
        (tipo = 'escolha' AND produto_id IS NULL AND tamanho_id IS NULL AND length(btrim(coalesce(rotulo, ''))) > 0));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS pizza_combo_itens_id_estab_uk ON public.pizza_combo_itens (id, estabelecimento_id);

-- Opções de um item "escolha" (ex.: Coca 2 L, Guaraná 2 L)
CREATE TABLE IF NOT EXISTS public.pizza_combo_item_opcoes (
    item_id UUID NOT NULL,
    produto_id UUID NOT NULL,
    estabelecimento_id UUID NOT NULL,
    ordem INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (item_id, produto_id),
    FOREIGN KEY (item_id, estabelecimento_id) REFERENCES public.pizza_combo_itens (id, estabelecimento_id) ON DELETE CASCADE,
    FOREIGN KEY (produto_id, estabelecimento_id) REFERENCES public.produtos (id, estabelecimento_id) ON DELETE CASCADE
);

ALTER TABLE public.pizza_combo_item_opcoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pizza_combo_item_opcoes FROM anon, PUBLIC;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.pizza_combo_item_opcoes FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pizza_combo_item_opcoes TO authenticated;
DROP POLICY IF EXISTS pizza_combo_item_opcoes_select ON public.pizza_combo_item_opcoes;
CREATE POLICY pizza_combo_item_opcoes_select ON public.pizza_combo_item_opcoes FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()));
DROP POLICY IF EXISTS pizza_combo_item_opcoes_escrita ON public.pizza_combo_item_opcoes;
CREATE POLICY pizza_combo_item_opcoes_escrita ON public.pizza_combo_item_opcoes FOR ALL TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
           AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))
    WITH CHECK (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()));
DROP POLICY IF EXISTS pizza_combo_item_opcoes_modulo ON public.pizza_combo_item_opcoes;
CREATE POLICY pizza_combo_item_opcoes_modulo ON public.pizza_combo_item_opcoes AS RESTRICTIVE FOR ALL TO authenticated
    USING (public.fn_modulo_ativo(estabelecimento_id, 'pizzaria'))
    WITH CHECK (public.fn_modulo_ativo(estabelecimento_id, 'pizzaria'));

-- ------------------------------------------------------------ disponibilidade
-- Combo à venda agora: ativo, na vigência (Brasília) e com todos os itens disponíveis
CREATE OR REPLACE FUNCTION public.fn_combo_disponivel(p_combo_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.pizza_combos c
         WHERE c.id = p_combo_id AND c.ativo
           AND (c.vigencia_inicio IS NULL OR c.vigencia_inicio <= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
           AND (c.vigencia_fim IS NULL OR c.vigencia_fim >= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
           AND EXISTS (SELECT 1 FROM public.pizza_combo_itens i WHERE i.combo_id = c.id)
           AND NOT EXISTS (
               SELECT 1 FROM public.pizza_combo_itens i
                WHERE i.combo_id = c.id AND (
                    (i.tipo IN ('pizza', 'produto') AND NOT EXISTS (
                        SELECT 1 FROM public.produtos p WHERE p.id = i.produto_id AND p.ativo
                           AND p.tipo = CASE WHEN i.tipo = 'pizza' THEN 'pizza' ELSE 'simples' END))
                 OR (i.tipo = 'pizza' AND NOT EXISTS (
                        SELECT 1 FROM public.pizza_tamanhos t WHERE t.id = i.tamanho_id AND t.ativo))
                 OR (i.tipo = 'escolha' AND NOT EXISTS (
                        SELECT 1 FROM public.pizza_combo_item_opcoes o JOIN public.produtos p ON p.id = o.produto_id
                         WHERE o.item_id = i.id AND p.ativo AND p.tipo = 'simples'))))
    );
$$;
REVOKE ALL ON FUNCTION public.fn_combo_disponivel(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_combo_disponivel(uuid) TO authenticated, service_role;

-- ------------------------------------------------------------ preço oficial do combo
-- Entrada: {combo_id, quantidade, itens: [{item_id, pizzas: [montagem...]} | {item_id, escolhas: [produto_id...]}]}
-- Pizza do combo: tamanho e card do cadastro; sem borda e sem adicionais.
CREATE OR REPLACE FUNCTION public.combo_precificar(p_estabelecimento_id uuid, p_entrada jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_combo RECORD;
    i RECORD;
    v_dado JSONB;
    v_lista JSONB;
    v_qtd INTEGER;
    v_det JSONB := '[]'::jsonb;
    v_estoque JSONB := '[]'::jsonb;
    v_custo NUMERIC := 0;
    v_custo_ok BOOLEAN := true;
    v_pizza JSONB;
    v_prod RECORD;
    v_escolha UUID;
    v_n INTEGER;
BEGIN
    IF coalesce(auth.role(), '') <> 'service_role'
       AND NOT (p_estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())) THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    IF NOT public.fn_modulo_ativo(p_estabelecimento_id, 'pizzaria') THEN
        RAISE EXCEPTION 'O módulo Pizzaria não está ativo para esta loja';
    END IF;

    SELECT id, nome, preco INTO v_combo FROM public.pizza_combos
     WHERE id = (p_entrada ->> 'combo_id')::uuid AND estabelecimento_id = p_estabelecimento_id;
    IF NOT FOUND OR NOT public.fn_combo_disponivel(v_combo.id) THEN
        RAISE EXCEPTION 'Combo indisponível no momento';
    END IF;

    v_qtd := coalesce((p_entrada ->> 'quantidade')::int, 1);
    IF v_qtd < 1 OR v_qtd > 99 THEN RAISE EXCEPTION 'Quantidade inválida'; END IF;
    IF jsonb_typeof(p_entrada -> 'itens') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Monte o combo';
    END IF;
    -- Nada além dos itens do combo
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_entrada -> 'itens') x
                WHERE NOT EXISTS (SELECT 1 FROM public.pizza_combo_itens ci WHERE ci.combo_id = v_combo.id AND ci.id::text = x ->> 'item_id')) THEN
        RAISE EXCEPTION 'Item que não faz parte do combo';
    END IF;

    FOR i IN
        SELECT ci.*, p.nome AS produto_nome, p.custo AS produto_custo, t.nome AS tamanho_nome
          FROM public.pizza_combo_itens ci
          LEFT JOIN public.produtos p ON p.id = ci.produto_id
          LEFT JOIN public.pizza_tamanhos t ON t.id = ci.tamanho_id
         WHERE ci.combo_id = v_combo.id
         ORDER BY ci.ordem, ci.id
    LOOP
        SELECT x INTO v_dado FROM jsonb_array_elements(p_entrada -> 'itens') x WHERE x ->> 'item_id' = i.id::text LIMIT 1;

        IF i.tipo = 'produto' THEN
            v_det := v_det || to_jsonb(i.quantidade || 'x ' || i.produto_nome);
            v_estoque := v_estoque || jsonb_build_object('produto_id', i.produto_id, 'quantidade', i.quantidade);
            IF i.produto_custo IS NULL THEN v_custo_ok := false; ELSE v_custo := v_custo + i.produto_custo * i.quantidade; END IF;

        ELSIF i.tipo = 'escolha' THEN
            v_lista := coalesce(v_dado -> 'escolhas', '[]'::jsonb);
            IF jsonb_typeof(v_lista) <> 'array' OR jsonb_array_length(v_lista) <> i.quantidade THEN
                RAISE EXCEPTION '%: escolha % opção(ões)', i.rotulo, i.quantidade;
            END IF;
            FOR v_escolha IN SELECT x::uuid FROM jsonb_array_elements_text(v_lista) x LOOP
                SELECT p.id, p.nome, p.custo INTO v_prod
                  FROM public.pizza_combo_item_opcoes o JOIN public.produtos p ON p.id = o.produto_id
                 WHERE o.item_id = i.id AND o.produto_id = v_escolha AND p.ativo AND p.tipo = 'simples';
                IF NOT FOUND THEN RAISE EXCEPTION '%: opção indisponível', i.rotulo; END IF;
                v_det := v_det || to_jsonb('1x ' || v_prod.nome || ' (' || i.rotulo || ')');
                v_estoque := v_estoque || jsonb_build_object('produto_id', v_prod.id, 'quantidade', 1);
                IF v_prod.custo IS NULL THEN v_custo_ok := false; ELSE v_custo := v_custo + v_prod.custo; END IF;
            END LOOP;

        ELSE -- pizza
            v_lista := coalesce(v_dado -> 'pizzas', '[]'::jsonb);
            IF jsonb_typeof(v_lista) <> 'array' OR jsonb_array_length(v_lista) <> i.quantidade THEN
                RAISE EXCEPTION 'Monte % pizza(s) %', i.quantidade, i.tamanho_nome;
            END IF;
            v_n := 0;
            FOR v_pizza IN SELECT x FROM jsonb_array_elements(v_lista) x LOOP
                v_n := v_n + 1;
                IF nullif(v_pizza ->> 'borda_id', '') IS NOT NULL
                   OR jsonb_array_length(coalesce(v_pizza -> 'adicionais', '[]'::jsonb)) > 0 THEN
                    RAISE EXCEPTION 'Combo fechado: a pizza do combo não tem borda nem adicionais';
                END IF;
                v_pizza := public.pizza_precificar(p_estabelecimento_id,
                    (v_pizza - 'borda_id' - 'adicionais' - 'produto_id' - 'tamanho_id' - 'quantidade')
                    || jsonb_build_object('produto_id', i.produto_id, 'tamanho_id', i.tamanho_id, 'quantidade', 1));
                v_det := v_det || to_jsonb('Pizza ' || CASE WHEN i.quantidade > 1 THEN v_n || ' ' ELSE '' END || '(' || i.tamanho_nome || '):');
                v_det := v_det || (SELECT coalesce(jsonb_agg(to_jsonb('  ' || d)), '[]'::jsonb)
                                     FROM jsonb_array_elements_text(v_pizza -> 'detalhes') d
                                    WHERE d NOT LIKE 'Tamanho:%');
                IF v_pizza -> 'custo_unitario' = 'null'::jsonb THEN v_custo_ok := false;
                ELSE v_custo := v_custo + (v_pizza ->> 'custo_unitario')::numeric; END IF;
            END LOOP;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'versao', 1,
        'combo', jsonb_build_object('id', v_combo.id, 'nome', v_combo.nome),
        'detalhes', v_det,
        'estoque', v_estoque,
        'quantidade', v_qtd,
        'preco_unitario', v_combo.preco,
        'custo_unitario', CASE WHEN v_custo_ok THEN round(v_custo, 2) END,
        'total', v_combo.preco * v_qtd
    );
END;
$$;
REVOKE ALL ON FUNCTION public.combo_precificar(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.combo_precificar(uuid, jsonb) TO authenticated, service_role;

-- ------------------------------------------------------------ vitrine pública
CREATE OR REPLACE FUNCTION public.catalogo_combos(p_estabelecimento_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT CASE WHEN public.fn_estabelecimento_ativo(p_estabelecimento_id)
                 AND public.fn_modulo_ativo(p_estabelecimento_id, 'pizzaria') THEN
        coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'id', c.id, 'nome', c.nome, 'descricao', c.descricao, 'imagem', c.imagem_path, 'preco', c.preco,
                'itens', (SELECT jsonb_agg(jsonb_build_object(
                              'id', i.id, 'tipo', i.tipo, 'quantidade', i.quantidade, 'rotulo', i.rotulo,
                              'produto', CASE WHEN i.produto_id IS NOT NULL THEN jsonb_build_object('id', p.id, 'nome', p.nome) END,
                              'tamanho', CASE WHEN i.tamanho_id IS NOT NULL THEN jsonb_build_object('id', t.id, 'nome', t.nome, 'max_sabores', t.max_sabores) END,
                              'opcoes', CASE WHEN i.tipo = 'escolha' THEN (
                                  SELECT coalesce(jsonb_agg(jsonb_build_object('id', op.id, 'nome', op.nome) ORDER BY o.ordem, op.nome), '[]'::jsonb)
                                    FROM public.pizza_combo_item_opcoes o JOIN public.produtos op ON op.id = o.produto_id
                                   WHERE o.item_id = i.id AND op.ativo AND op.tipo = 'simples') END)
                            ORDER BY i.ordem, i.id)
                            FROM public.pizza_combo_itens i
                            LEFT JOIN public.produtos p ON p.id = i.produto_id
                            LEFT JOIN public.pizza_tamanhos t ON t.id = i.tamanho_id
                           WHERE i.combo_id = c.id))
                ORDER BY c.ordem, c.nome)
              FROM public.pizza_combos c
             WHERE c.estabelecimento_id = p_estabelecimento_id AND public.fn_combo_disponivel(c.id)), '[]'::jsonb)
    END;
$$;
REVOKE ALL ON FUNCTION public.catalogo_combos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalogo_combos(uuid) TO anon, authenticated, service_role;

-- ------------------------------------------------------------ conferência em vendas e comandas
-- Mesma conferência das pizzas, agora também para combos (bloco "combo" no item)
CREATE OR REPLACE FUNCTION public.fn_conferir_pizzas_itens(p_estabelecimento_id uuid, p_novos jsonb, p_antigos jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
    v_saida JSONB := '[]'::jsonb;
    e JSONB;
    v_bloco TEXT;
    v_entrada JSONB;
    v_calc JSONB;
    v_qtd INTEGER;
    v_nome TEXT;
BEGIN
    IF jsonb_typeof(p_novos) IS DISTINCT FROM 'array' THEN
        RETURN p_novos;
    END IF;

    FOR e IN SELECT x FROM jsonb_array_elements(p_novos) x LOOP
        v_bloco := CASE WHEN jsonb_typeof(e -> 'pizza') = 'object' THEN 'pizza'
                        WHEN jsonb_typeof(e -> 'combo') = 'object' THEN 'combo' END;
        IF v_bloco IS NOT NULL
           AND NOT (jsonb_typeof(p_antigos) = 'array'
                    AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_antigos) o WHERE o -> v_bloco = e -> v_bloco)) THEN
            v_nome := coalesce(e #>> '{produto,nome}', CASE WHEN v_bloco = 'pizza' THEN 'Pizza' ELSE 'Combo' END);
            v_entrada := e -> v_bloco -> 'entrada';
            IF jsonb_typeof(v_entrada) IS DISTINCT FROM 'object' THEN
                RAISE EXCEPTION '%: item sem a montagem. Remova e monte de novo.', v_nome;
            END IF;
            v_qtd := coalesce(nullif(e ->> 'quantidade', '')::numeric::int, 1);
            v_calc := CASE WHEN v_bloco = 'pizza'
                           THEN public.pizza_precificar(p_estabelecimento_id, v_entrada || jsonb_build_object('quantidade', v_qtd))
                           ELSE public.combo_precificar(p_estabelecimento_id, v_entrada || jsonb_build_object('quantidade', v_qtd)) END;
            IF (v_calc ->> 'preco_unitario')::numeric IS DISTINCT FROM nullif(e -> v_bloco ->> 'preco_unitario', '')::numeric THEN
                RAISE EXCEPTION '%: o preço mudou no cardápio. Remova e monte de novo.', v_nome;
            END IF;
            e := jsonb_set(e, ARRAY[v_bloco], v_calc || jsonb_build_object(
                     'uid', coalesce(e -> v_bloco ->> 'uid', gen_random_uuid()::text),
                     'entrada', v_entrada));
            IF jsonb_typeof(e -> 'produto') = 'object' THEN
                e := jsonb_set(e, '{produto,custo}', coalesce(v_calc -> 'custo_unitario', 'null'::jsonb));
            END IF;
        END IF;
        v_saida := v_saida || jsonb_build_array(e);
    END LOOP;
    RETURN v_saida;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_conferir_pizzas_itens(uuid, jsonb, jsonb) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.fn_sales_conferir_pizzas()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.items IS NOT DISTINCT FROM OLD.items THEN
        RETURN NEW;
    END IF;
    IF NEW.items IS NULL OR (position('"pizza"' IN NEW.items::text) = 0 AND position('"combo"' IN NEW.items::text) = 0) THEN
        RETURN NEW;
    END IF;
    NEW.items := public.fn_conferir_pizzas_itens(NEW.estabelecimento_id, NEW.items,
                                                CASE WHEN TG_OP = 'UPDATE' THEN OLD.items END);
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_comandas_conferir_pizzas()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.itens IS NOT DISTINCT FROM OLD.itens THEN
        RETURN NEW;
    END IF;
    IF NEW.itens IS NULL OR (position('"pizza"' IN NEW.itens::text) = 0 AND position('"combo"' IN NEW.itens::text) = 0) THEN
        RETURN NEW;
    END IF;
    NEW.itens := public.fn_conferir_pizzas_itens(NEW.estabelecimento_id, NEW.itens,
                                                CASE WHEN TG_OP = 'UPDATE' THEN OLD.itens END);
    RETURN NEW;
END;
$$;
