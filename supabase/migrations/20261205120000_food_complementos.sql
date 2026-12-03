-- OonSystems Food, Fase 5: complementos genéricos (hambúrguer, açaí, lanches).
-- * Módulo "complementos" (só Food, opcional, fora dos módulos de cliente novo).
-- * complemento_grupos: grupo reutilizável (ex.: "Ponto da carne", "Adicionais"),
--   com mínimo/máximo de escolhas (mínimo >= 1 = obrigatório; máximo 1 =
--   escolha única), se a mesma opção pode repetir, ordem e ativo.
-- * complemento_opcoes: opções do grupo, com preço (>= 0), ordem e ativo.
-- * produto_complemento_grupos: quais grupos aparecem em cada produto comum.
-- * Preço: o produto segue a regra atual de cada canal (PDV, comanda, catálogo);
--   os complementos são somados e conferidos no servidor por
--   complementos_precificar (bloco "complementos" no item). Complementos não
--   baixam estoque; o produto baixa como hoje.
-- * Observação do item vai junto, nas linhas impressas.
-- Desfazer: supabase/rollbacks/20261205120000_food_complementos_desfazer.sql

INSERT INTO public.modulos (codigo, nome, descricao, ordem, sistema, modalidades)
SELECT 'complementos', 'Complementos',
       'Grupos de complementos por produto (ponto da carne, adicionais, coberturas), com mínimo, máximo e preço conferidos no servidor',
       coalesce((SELECT max(ordem) FROM public.modulos), 0) + 1, true, ARRAY['food']
WHERE NOT EXISTS (SELECT 1 FROM public.modulos WHERE codigo = 'complementos');

CREATE OR REPLACE FUNCTION public.fn_tenant_modulos_iniciais()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
    INSERT INTO public.tenant_modulos (tenant_id, modulo)
    SELECT NEW.id, m.codigo
    FROM public.modulos m
    WHERE ((m.sistema AND m.codigo NOT IN ('pizzaria', 'delivery', 'entregadores', 'complementos')) OR m.codigo IN ('produto', 'usuarios'))
      AND NEW.modalidade = ANY (m.modalidades);
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------ tabelas
CREATE TABLE IF NOT EXISTS public.complemento_grupos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    nome VARCHAR(80) NOT NULL CHECK (length(btrim(nome)) > 0),
    descricao VARCHAR(200),
    minimo INTEGER NOT NULL DEFAULT 0 CHECK (minimo BETWEEN 0 AND 50),
    maximo INTEGER NOT NULL DEFAULT 1 CHECK (maximo BETWEEN 1 AND 50),
    permite_repetir BOOLEAN NOT NULL DEFAULT false,
    ativo BOOLEAN NOT NULL DEFAULT true,
    ordem INTEGER NOT NULL DEFAULT 0,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (maximo >= minimo),
    UNIQUE (id, estabelecimento_id)
);
CREATE INDEX IF NOT EXISTS complemento_grupos_estab_idx ON public.complemento_grupos (estabelecimento_id, ordem, nome);

CREATE TABLE IF NOT EXISTS public.complemento_opcoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    grupo_id UUID NOT NULL,
    estabelecimento_id UUID NOT NULL,
    nome VARCHAR(80) NOT NULL CHECK (length(btrim(nome)) > 0),
    preco NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (preco >= 0 AND preco <= 99999),
    ativo BOOLEAN NOT NULL DEFAULT true,
    ordem INTEGER NOT NULL DEFAULT 0,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (grupo_id, estabelecimento_id) REFERENCES public.complemento_grupos (id, estabelecimento_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS complemento_opcoes_grupo_idx ON public.complemento_opcoes (grupo_id, ordem, nome);
CREATE INDEX IF NOT EXISTS complemento_opcoes_estab_idx ON public.complemento_opcoes (estabelecimento_id);

CREATE TABLE IF NOT EXISTS public.produto_complemento_grupos (
    produto_id UUID NOT NULL,
    grupo_id UUID NOT NULL,
    estabelecimento_id UUID NOT NULL,
    ordem INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (produto_id, grupo_id),
    FOREIGN KEY (produto_id, estabelecimento_id) REFERENCES public.produtos (id, estabelecimento_id) ON DELETE CASCADE,
    FOREIGN KEY (grupo_id, estabelecimento_id) REFERENCES public.complemento_grupos (id, estabelecimento_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS produto_complemento_grupos_grupo_idx ON public.produto_complemento_grupos (grupo_id);
CREATE INDEX IF NOT EXISTS produto_complemento_grupos_estab_idx ON public.produto_complemento_grupos (estabelecimento_id);

-- ------------------------------------------------------------ segurança (mesmo padrão da Pizzaria)
DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['complemento_grupos', 'complemento_opcoes', 'produto_complemento_grupos'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, PUBLIC', t);
        EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM authenticated', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
            USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()))', t || '_select', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_escrita', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated
            USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                   AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))
            WITH CHECK (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                        AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))', t || '_escrita', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_modulo', t);
        EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
            USING (public.fn_modulo_ativo(estabelecimento_id, ''complementos''))
            WITH CHECK (public.fn_modulo_ativo(estabelecimento_id, ''complementos''))', t || '_modulo', t);
    END LOOP;
END $$;

-- ------------------------------------------------------------ vitrine (catálogo, PDV e comandas)
-- {produto_id: [grupo {id, nome, descricao, minimo, maximo, permite_repetir, opcoes: [{id, nome, preco}]}]}
-- Só grupos ativos com alguma opção ativa; produtos comuns ativos.
CREATE OR REPLACE FUNCTION public.catalogo_complementos(p_estabelecimento_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT CASE WHEN public.fn_estabelecimento_ativo(p_estabelecimento_id)
                 AND public.fn_modulo_ativo(p_estabelecimento_id, 'complementos') THEN
        coalesce((
            SELECT jsonb_object_agg(x.produto_id, x.grupos)
              FROM (
                SELECT pg.produto_id,
                       jsonb_agg(jsonb_build_object(
                           'id', g.id, 'nome', g.nome, 'descricao', g.descricao,
                           'minimo', g.minimo, 'maximo', g.maximo, 'permite_repetir', g.permite_repetir,
                           'opcoes', (SELECT jsonb_agg(jsonb_build_object('id', o.id, 'nome', o.nome, 'preco', o.preco)
                                                       ORDER BY o.ordem, o.nome)
                                        FROM public.complemento_opcoes o WHERE o.grupo_id = g.id AND o.ativo))
                                 ORDER BY pg.ordem, g.ordem, g.nome) AS grupos
                  FROM public.produto_complemento_grupos pg
                  JOIN public.complemento_grupos g ON g.id = pg.grupo_id AND g.ativo
                  JOIN public.produtos p ON p.id = pg.produto_id AND p.ativo AND coalesce(p.tipo, 'simples') = 'simples'
                 WHERE pg.estabelecimento_id = p_estabelecimento_id
                   AND EXISTS (SELECT 1 FROM public.complemento_opcoes o WHERE o.grupo_id = g.id AND o.ativo)
                 GROUP BY pg.produto_id
              ) x), '{}'::jsonb)
    END; -- NULL = módulo desligado (a tela não oferece complementos nem observação por item)
$$;
REVOKE ALL ON FUNCTION public.catalogo_complementos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalogo_complementos(uuid) TO anon, authenticated, service_role;

-- ------------------------------------------------------------ preço oficial dos complementos
-- Entrada: {produto_id, quantidade, escolhas: [{opcao_id, quantidade}], observacao}
-- Saída: {versao, produto, detalhes (linhas prontas), adicional_unitario, quantidade, total_adicional}
CREATE OR REPLACE FUNCTION public.complementos_precificar(p_estabelecimento_id uuid, p_entrada jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_produto RECORD;
    g RECORD;
    v_escolhas JSONB;
    v_qtd INTEGER;
    v_total_grupo INTEGER;
    v_valor_grupo NUMERIC;
    v_adicional NUMERIC := 0;
    v_det JSONB := '[]'::jsonb;
    v_obs TEXT;
    v_linha TEXT;
BEGIN
    IF coalesce(auth.role(), '') <> 'service_role'
       AND NOT (p_estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())) THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    IF NOT public.fn_modulo_ativo(p_estabelecimento_id, 'complementos') THEN
        RAISE EXCEPTION 'O módulo Complementos não está ativo para esta loja';
    END IF;

    SELECT id, nome INTO v_produto FROM public.produtos
     WHERE id = nullif(p_entrada ->> 'produto_id', '')::uuid AND estabelecimento_id = p_estabelecimento_id
       AND ativo AND coalesce(tipo, 'simples') = 'simples';
    IF NOT FOUND THEN RAISE EXCEPTION 'Produto indisponível no momento'; END IF;

    v_qtd := coalesce(nullif(p_entrada ->> 'quantidade', '')::numeric::int, 1);
    IF v_qtd < 1 OR v_qtd > 10000 THEN RAISE EXCEPTION 'Quantidade inválida'; END IF;

    v_escolhas := coalesce(p_entrada -> 'escolhas', '[]'::jsonb);
    IF jsonb_typeof(v_escolhas) <> 'array' OR jsonb_array_length(v_escolhas) > 100 THEN
        RAISE EXCEPTION 'Complementos inválidos';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_escolhas) x
                WHERE jsonb_typeof(x) <> 'object'
                   OR coalesce(x ->> 'opcao_id', '') !~ '^[0-9a-fA-F-]{36}$'
                   OR coalesce(x ->> 'quantidade', '1') !~ '^[0-9]{1,2}$'
                   OR coalesce((x ->> 'quantidade')::int, 1) < 1) THEN
        RAISE EXCEPTION 'Complementos inválidos';
    END IF;
    -- Mesma opção não vem duas vezes na lista
    IF (SELECT count(*) FROM jsonb_array_elements(v_escolhas)) <>
       (SELECT count(DISTINCT x ->> 'opcao_id') FROM jsonb_array_elements(v_escolhas) x) THEN
        RAISE EXCEPTION 'Complementos inválidos';
    END IF;
    -- Toda opção escolhida está ativa, num grupo ativo ligado a este produto
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_escolhas) x
                WHERE NOT EXISTS (
                    SELECT 1 FROM public.complemento_opcoes o
                      JOIN public.complemento_grupos gg ON gg.id = o.grupo_id AND gg.ativo
                      JOIN public.produto_complemento_grupos pg ON pg.grupo_id = gg.id AND pg.produto_id = v_produto.id
                     WHERE o.id = (x ->> 'opcao_id')::uuid AND o.ativo)) THEN
        RAISE EXCEPTION '%: um complemento escolhido não está mais disponível', v_produto.nome;
    END IF;

    FOR g IN
        SELECT gg.* FROM public.produto_complemento_grupos pg
          JOIN public.complemento_grupos gg ON gg.id = pg.grupo_id AND gg.ativo
         WHERE pg.produto_id = v_produto.id
           AND EXISTS (SELECT 1 FROM public.complemento_opcoes o WHERE o.grupo_id = gg.id AND o.ativo)
         ORDER BY pg.ordem, gg.ordem, gg.nome
    LOOP
        SELECT coalesce(sum(coalesce((x ->> 'quantidade')::int, 1)), 0),
               coalesce(sum(coalesce((x ->> 'quantidade')::int, 1) * o.preco), 0),
               string_agg(CASE WHEN coalesce((x ->> 'quantidade')::int, 1) > 1 THEN (x ->> 'quantidade') || 'x ' ELSE '' END || o.nome,
                          ', ' ORDER BY o.ordem, o.nome)
          INTO v_total_grupo, v_valor_grupo, v_linha
          FROM jsonb_array_elements(v_escolhas) x
          JOIN public.complemento_opcoes o ON o.id = (x ->> 'opcao_id')::uuid AND o.grupo_id = g.id
        ;
        IF NOT g.permite_repetir AND EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_escolhas) x
              JOIN public.complemento_opcoes o ON o.id = (x ->> 'opcao_id')::uuid AND o.grupo_id = g.id
             WHERE coalesce((x ->> 'quantidade')::int, 1) > 1) THEN
            RAISE EXCEPTION '%: em "%" cada opção vale uma vez', v_produto.nome, g.nome;
        END IF;
        IF v_total_grupo < g.minimo THEN
            RAISE EXCEPTION '%: escolha % em "%"', v_produto.nome,
                CASE WHEN g.minimo = 1 THEN '1 opção' ELSE g.minimo || ' opções' END, g.nome;
        END IF;
        IF v_total_grupo > g.maximo THEN
            RAISE EXCEPTION '%: no máximo % em "%"', v_produto.nome,
                CASE WHEN g.maximo = 1 THEN '1 opção' ELSE g.maximo || ' opções' END, g.nome;
        END IF;
        IF v_linha IS NOT NULL THEN
            v_det := v_det || to_jsonb(g.nome || ': ' || v_linha);
        END IF;
        v_adicional := v_adicional + v_valor_grupo;
    END LOOP;

    v_adicional := round(v_adicional, 2);
    v_obs := btrim(coalesce(p_entrada ->> 'observacao', ''));
    IF length(v_obs) > 200 THEN
        RAISE EXCEPTION 'Observação do item com mais de 200 caracteres';
    END IF;
    IF v_obs <> '' THEN
        v_det := v_det || to_jsonb('Obs: ' || v_obs);
    END IF;

    RETURN jsonb_build_object(
        'versao', 1,
        'produto', jsonb_build_object('id', v_produto.id, 'nome', v_produto.nome),
        'detalhes', v_det,
        'adicional_unitario', v_adicional,
        'quantidade', v_qtd,
        'total_adicional', v_adicional * v_qtd
    );
END;
$$;
REVOKE ALL ON FUNCTION public.complementos_precificar(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complementos_precificar(uuid, jsonb) TO authenticated, service_role;

-- ------------------------------------------------------------ conferência em vendas e comandas
-- Mesma conferência de pizzas e combos, agora também para o bloco "complementos":
-- o valor dos complementos tem de bater; as linhas oficiais substituem as da tela.
-- O preço base do produto segue a regra atual do canal (não é conferido aqui).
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
                        WHEN jsonb_typeof(e -> 'combo') = 'object' THEN 'combo'
                        WHEN jsonb_typeof(e -> 'complementos') = 'object' THEN 'complementos' END;
        IF v_bloco IS NOT NULL
           AND NOT (jsonb_typeof(p_antigos) = 'array'
                    AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_antigos) o WHERE o -> v_bloco = e -> v_bloco))
           -- Pedido do cardápio virando venda: o bloco já foi calculado pelo
           -- servidor ao criar o pedido; mudar o cardápio depois não trava a finalização
           AND NOT EXISTS (SELECT 1 FROM public.pedidos pd
                            WHERE pd.estabelecimento_id = p_estabelecimento_id
                              AND pd.itens @> jsonb_build_array(jsonb_build_object(v_bloco, e -> v_bloco))) THEN
            v_nome := coalesce(e #>> '{produto,nome}', CASE v_bloco WHEN 'pizza' THEN 'Pizza' WHEN 'combo' THEN 'Combo' ELSE 'Item' END);
            v_entrada := e -> v_bloco -> 'entrada';
            IF jsonb_typeof(v_entrada) IS DISTINCT FROM 'object' THEN
                RAISE EXCEPTION '%: item sem a montagem. Remova e monte de novo.', v_nome;
            END IF;
            v_qtd := coalesce(nullif(e ->> 'quantidade', '')::numeric::int, 1);

            IF v_bloco = 'complementos' THEN
                v_calc := public.complementos_precificar(p_estabelecimento_id, v_entrada || jsonb_build_object('quantidade', v_qtd));
                IF (v_calc ->> 'adicional_unitario')::numeric IS DISTINCT FROM nullif(e -> v_bloco ->> 'adicional_unitario', '')::numeric THEN
                    RAISE EXCEPTION '%: o preço dos complementos mudou. Remova e escolha de novo.', v_nome;
                END IF;
                e := jsonb_set(e, ARRAY[v_bloco], v_calc || jsonb_build_object(
                         'uid', coalesce(e -> v_bloco ->> 'uid', gen_random_uuid()::text),
                         'entrada', v_entrada));
            ELSE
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
    IF NEW.items IS NULL OR (position('"pizza"' IN NEW.items::text) = 0 AND position('"combo"' IN NEW.items::text) = 0
                             AND position('"complementos"' IN NEW.items::text) = 0) THEN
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
    IF NEW.itens IS NULL OR (position('"pizza"' IN NEW.itens::text) = 0 AND position('"combo"' IN NEW.itens::text) = 0
                             AND position('"complementos"' IN NEW.itens::text) = 0) THEN
        RETURN NEW;
    END IF;
    NEW.itens := public.fn_conferir_pizzas_itens(NEW.estabelecimento_id, NEW.itens,
                                                CASE WHEN TG_OP = 'UPDATE' THEN OLD.itens END);
    RETURN NEW;
END;
$$;
