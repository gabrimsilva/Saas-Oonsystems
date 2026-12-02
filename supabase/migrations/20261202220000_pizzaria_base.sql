-- Módulo Pizzaria, etapa 1 (base): módulo opcional, cadastros por loja e a
-- função oficial de preço. Só acrescenta; nada existente muda de valor.
--
-- * Módulo "pizzaria" desligado para todos e fora dos módulos de cliente novo.
-- * Tabelas pizza_* por estabelecimento, com RLS igual às atuais + trava
--   restritiva do módulo (sem o módulo, nada é lido nem gravado).
-- * Cadastros só por Administrador geral / de estabelecimento; todos os
--   usuários da loja leem (para vender).
-- * Chaves compostas (id + estabelecimento_id) impedem misturar lojas.
-- * pizza_precificar: confere a montagem e calcula o preço no banco.
-- Desfazer: supabase/rollbacks/20261202220000_pizzaria_base_desfazer.sql

-- ------------------------------------------------------------ módulo
INSERT INTO public.modulos (codigo, nome, descricao, ordem, sistema)
SELECT 'pizzaria', 'Pizzaria',
       'Tamanhos, sabores, bordas, adicionais e combos de pizza (montagem no catálogo, PDV e comandas)',
       coalesce((SELECT max(ordem) FROM public.modulos), 0) + 1, true
WHERE NOT EXISTS (SELECT 1 FROM public.modulos WHERE codigo = 'pizzaria');

-- Cliente novo continua ganhando os módulos de sistema, menos os opcionais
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
    WHERE (m.sistema AND m.codigo NOT IN ('pizzaria'))
       OR m.codigo IN ('produto', 'usuarios');
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------ produtos
ALTER TABLE public.produtos
    ADD COLUMN IF NOT EXISTS tipo VARCHAR(10) NOT NULL DEFAULT 'simples';
DO $$ BEGIN
    ALTER TABLE public.produtos ADD CONSTRAINT produtos_tipo_check CHECK (tipo IN ('simples', 'pizza'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Para as chaves compostas (id já é único; isto só permite referenciar o par)
CREATE UNIQUE INDEX IF NOT EXISTS produtos_id_estab_uk ON public.produtos (id, estabelecimento_id);
CREATE UNIQUE INDEX IF NOT EXISTS categorias_id_estab_uk ON public.categorias (id, estabelecimento_id);

-- ------------------------------------------------------------ tabelas
CREATE TABLE IF NOT EXISTS public.pizza_config (
    estabelecimento_id UUID PRIMARY KEY REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    -- Pizza com vários sabores: cobra o maior preço ou a média (arredondada ao centavo)
    regra_preco VARCHAR(10) NOT NULL DEFAULT 'maior' CHECK (regra_preco IN ('maior', 'media')),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pizza_tamanhos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    nome VARCHAR(60) NOT NULL CHECK (length(btrim(nome)) > 0),
    diametro_cm NUMERIC(5,1) CHECK (diametro_cm > 0),
    fatias INTEGER CHECK (fatias BETWEEN 1 AND 64),
    max_sabores INTEGER NOT NULL DEFAULT 1 CHECK (max_sabores BETWEEN 1 AND 8),
    ordem INTEGER NOT NULL DEFAULT 0,
    ativo BOOLEAN NOT NULL DEFAULT true,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id, estabelecimento_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS pizza_tamanhos_nome_uk ON public.pizza_tamanhos (estabelecimento_id, lower(btrim(nome)));

CREATE TABLE IF NOT EXISTS public.pizza_sabores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    categoria_id UUID,
    nome VARCHAR(80) NOT NULL CHECK (length(btrim(nome)) > 0),
    descricao TEXT CHECK (length(descricao) <= 1000),
    imagem_path TEXT,
    ordem INTEGER NOT NULL DEFAULT 0,
    ativo BOOLEAN NOT NULL DEFAULT true,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id, estabelecimento_id),
    FOREIGN KEY (categoria_id, estabelecimento_id)
        REFERENCES public.categorias (id, estabelecimento_id) ON DELETE SET NULL (categoria_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS pizza_sabores_nome_uk ON public.pizza_sabores (estabelecimento_id, lower(btrim(nome)));

CREATE TABLE IF NOT EXISTS public.pizza_sabor_precos (
    sabor_id UUID NOT NULL,
    tamanho_id UUID NOT NULL,
    estabelecimento_id UUID NOT NULL,
    preco NUMERIC(12,2) NOT NULL CHECK (preco >= 0),
    custo NUMERIC(12,2) CHECK (custo >= 0),
    disponivel BOOLEAN NOT NULL DEFAULT true,
    PRIMARY KEY (sabor_id, tamanho_id),
    FOREIGN KEY (sabor_id, estabelecimento_id) REFERENCES public.pizza_sabores (id, estabelecimento_id) ON DELETE CASCADE,
    FOREIGN KEY (tamanho_id, estabelecimento_id) REFERENCES public.pizza_tamanhos (id, estabelecimento_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.pizza_ingredientes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    nome VARCHAR(80) NOT NULL CHECK (length(btrim(nome)) > 0),
    ativo BOOLEAN NOT NULL DEFAULT true,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id, estabelecimento_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS pizza_ingredientes_nome_uk ON public.pizza_ingredientes (estabelecimento_id, lower(btrim(nome)));

CREATE TABLE IF NOT EXISTS public.pizza_sabor_ingredientes (
    sabor_id UUID NOT NULL,
    ingrediente_id UUID NOT NULL,
    estabelecimento_id UUID NOT NULL,
    -- O consumidor pode pedir "sem" este ingrediente
    removivel BOOLEAN NOT NULL DEFAULT false,
    ordem INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (sabor_id, ingrediente_id),
    FOREIGN KEY (sabor_id, estabelecimento_id) REFERENCES public.pizza_sabores (id, estabelecimento_id) ON DELETE CASCADE,
    FOREIGN KEY (ingrediente_id, estabelecimento_id) REFERENCES public.pizza_ingredientes (id, estabelecimento_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.pizza_complementos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('borda', 'adicional')),
    nome VARCHAR(80) NOT NULL CHECK (length(btrim(nome)) > 0),
    descricao TEXT CHECK (length(descricao) <= 500),
    -- Adicional: quantas vezes o mesmo pode entrar na pizza (borda é sempre 1)
    max_quantidade INTEGER NOT NULL DEFAULT 1 CHECK (max_quantidade BETWEEN 1 AND 20),
    ordem INTEGER NOT NULL DEFAULT 0,
    ativo BOOLEAN NOT NULL DEFAULT true,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id, estabelecimento_id),
    CHECK (tipo = 'adicional' OR max_quantidade = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS pizza_complementos_nome_uk ON public.pizza_complementos (estabelecimento_id, tipo, lower(btrim(nome)));

CREATE TABLE IF NOT EXISTS public.pizza_complemento_precos (
    complemento_id UUID NOT NULL,
    tamanho_id UUID NOT NULL,
    estabelecimento_id UUID NOT NULL,
    preco NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (preco >= 0),
    custo NUMERIC(12,2) CHECK (custo >= 0),
    disponivel BOOLEAN NOT NULL DEFAULT true,
    PRIMARY KEY (complemento_id, tamanho_id),
    FOREIGN KEY (complemento_id, estabelecimento_id) REFERENCES public.pizza_complementos (id, estabelecimento_id) ON DELETE CASCADE,
    FOREIGN KEY (tamanho_id, estabelecimento_id) REFERENCES public.pizza_tamanhos (id, estabelecimento_id) ON DELETE CASCADE
);

-- Linha de pizza (produto tipo "pizza") → categorias de sabor que entram nela.
-- Sem nenhuma linha aqui, a pizza aceita sabores de qualquer categoria.
CREATE TABLE IF NOT EXISTS public.pizza_produto_categorias (
    produto_id UUID NOT NULL,
    categoria_id UUID NOT NULL,
    estabelecimento_id UUID NOT NULL,
    PRIMARY KEY (produto_id, categoria_id),
    FOREIGN KEY (produto_id, estabelecimento_id) REFERENCES public.produtos (id, estabelecimento_id) ON DELETE CASCADE,
    FOREIGN KEY (categoria_id, estabelecimento_id) REFERENCES public.categorias (id, estabelecimento_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.pizza_combos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    nome VARCHAR(80) NOT NULL CHECK (length(btrim(nome)) > 0),
    descricao TEXT CHECK (length(descricao) <= 1000),
    imagem_path TEXT,
    preco NUMERIC(12,2) NOT NULL CHECK (preco >= 0),
    vigencia_inicio DATE,
    vigencia_fim DATE,
    ordem INTEGER NOT NULL DEFAULT 0,
    ativo BOOLEAN NOT NULL DEFAULT true,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id, estabelecimento_id),
    CHECK (vigencia_fim IS NULL OR vigencia_inicio IS NULL OR vigencia_fim >= vigencia_inicio)
);

-- Item do combo: pizza (linha + tamanho; sabores escolhidos na venda, preço
-- fixo do combo) ou produto comum (bebida etc.)
CREATE TABLE IF NOT EXISTS public.pizza_combo_itens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    combo_id UUID NOT NULL,
    estabelecimento_id UUID NOT NULL,
    tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('pizza', 'produto')),
    produto_id UUID NOT NULL,
    tamanho_id UUID,
    quantidade INTEGER NOT NULL DEFAULT 1 CHECK (quantidade BETWEEN 1 AND 20),
    ordem INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (combo_id, estabelecimento_id) REFERENCES public.pizza_combos (id, estabelecimento_id) ON DELETE CASCADE,
    FOREIGN KEY (produto_id, estabelecimento_id) REFERENCES public.produtos (id, estabelecimento_id) ON DELETE CASCADE,
    FOREIGN KEY (tamanho_id, estabelecimento_id) REFERENCES public.pizza_tamanhos (id, estabelecimento_id) ON DELETE CASCADE,
    CHECK ((tipo = 'pizza') = (tamanho_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS pizza_sabores_estab_idx ON public.pizza_sabores (estabelecimento_id, ordem);
CREATE INDEX IF NOT EXISTS pizza_tamanhos_estab_idx ON public.pizza_tamanhos (estabelecimento_id, ordem);
CREATE INDEX IF NOT EXISTS pizza_complementos_estab_idx ON public.pizza_complementos (estabelecimento_id, tipo, ordem);
CREATE INDEX IF NOT EXISTS pizza_combo_itens_combo_idx ON public.pizza_combo_itens (combo_id, ordem);

-- ------------------------------------------------------------ RLS
DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'pizza_config', 'pizza_tamanhos', 'pizza_sabores', 'pizza_sabor_precos',
        'pizza_ingredientes', 'pizza_sabor_ingredientes', 'pizza_complementos',
        'pizza_complemento_precos', 'pizza_produto_categorias', 'pizza_combos', 'pizza_combo_itens'
    ] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, PUBLIC', t);
        EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM authenticated', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);

        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
               USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()))',
            t || '_select', t);

        -- Cadastros: só administradores (Operador e Garçom só vendem)
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
               WITH CHECK (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                           AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))',
            t || '_insert', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
               USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                      AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))
               WITH CHECK (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                           AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))',
            t || '_update', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete', t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
               USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                      AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))',
            t || '_delete', t);

        -- Trava do módulo (restritiva: vale junto com as de cima)
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_modulo', t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
               USING (public.fn_modulo_ativo(estabelecimento_id, ''pizzaria''))
               WITH CHECK (public.fn_modulo_ativo(estabelecimento_id, ''pizzaria''))',
            t || '_modulo', t);
    END LOOP;
END $$;

-- ------------------------------------------------------------ preço
-- Confere a montagem e devolve o item pronto (cópia para a venda).
-- Entrada: {produto_id, tamanho_id, sabores:[uuid], borda_id?, adicionais:[{id, quantidade}],
--           removidos:[ingrediente uuid], observacoes?, quantidade}
-- Base: maior preço dos sabores ou a média arredondada ao centavo (metade para cima).
-- Custo: soma das frações dos sabores + borda + adicionais; vazio se algum faltar.
CREATE OR REPLACE FUNCTION public.pizza_precificar(p_estabelecimento_id uuid, p_item jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_produto RECORD;
    v_tamanho RECORD;
    v_regra VARCHAR(10);
    v_sabor_ids UUID[];
    v_n INTEGER;
    v_sabores JSONB := '[]'::jsonb;
    v_soma NUMERIC := 0;
    v_maior NUMERIC := 0;
    v_custo_sabores NUMERIC := 0;
    v_custo_ok BOOLEAN := true;
    v_base NUMERIC;
    v_borda JSONB := NULL;
    v_preco_borda NUMERIC := 0;
    v_custo_borda NUMERIC := 0;
    v_adicionais JSONB := '[]'::jsonb;
    v_preco_adic NUMERIC := 0;
    v_custo_adic NUMERIC := 0;
    v_removidos JSONB := '[]'::jsonb;
    v_qtd INTEGER;
    v_obs TEXT;
    v_unit NUMERIC;
    v_custo NUMERIC;
    r RECORD;
    v_id UUID;
    v_q INTEGER;
    v_restringe BOOLEAN;
BEGIN
    -- Quem chama: o servidor do catálogo (service_role) ou um usuário da própria loja
    IF coalesce(auth.role(), '') <> 'service_role'
       AND NOT (p_estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())) THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    IF NOT public.fn_modulo_ativo(p_estabelecimento_id, 'pizzaria') THEN
        RAISE EXCEPTION 'O módulo Pizzaria não está ativo para esta loja';
    END IF;
    IF jsonb_typeof(p_item) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Pizza inválida';
    END IF;

    -- Produto (linha de pizza)
    SELECT id, nome INTO v_produto FROM public.produtos
     WHERE id = (p_item ->> 'produto_id')::uuid AND estabelecimento_id = p_estabelecimento_id
       AND tipo = 'pizza' AND ativo;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pizza não encontrada ou indisponível'; END IF;

    -- Tamanho
    SELECT id, nome, max_sabores INTO v_tamanho FROM public.pizza_tamanhos
     WHERE id = (p_item ->> 'tamanho_id')::uuid AND estabelecimento_id = p_estabelecimento_id AND ativo;
    IF NOT FOUND THEN RAISE EXCEPTION 'Escolha um tamanho disponível'; END IF;

    v_regra := coalesce((SELECT regra_preco FROM public.pizza_config WHERE estabelecimento_id = p_estabelecimento_id), 'maior');

    -- Sabores
    IF jsonb_typeof(p_item -> 'sabores') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Escolha ao menos um sabor';
    END IF;
    SELECT array_agg(x::uuid) INTO v_sabor_ids FROM jsonb_array_elements_text(p_item -> 'sabores') x;
    v_n := coalesce(array_length(v_sabor_ids, 1), 0);
    IF v_n = 0 THEN RAISE EXCEPTION 'Escolha ao menos um sabor'; END IF;
    IF v_n > v_tamanho.max_sabores THEN
        RAISE EXCEPTION 'O tamanho % aceita no máximo % sabor(es)', v_tamanho.nome, v_tamanho.max_sabores;
    END IF;
    IF (SELECT count(DISTINCT x) FROM unnest(v_sabor_ids) x) <> v_n THEN
        RAISE EXCEPTION 'Sabor repetido na mesma pizza';
    END IF;

    v_restringe := EXISTS (SELECT 1 FROM public.pizza_produto_categorias WHERE produto_id = v_produto.id);

    FOR r IN
        SELECT s.id, s.nome, s.categoria_id, sp.preco, sp.custo, sp.disponivel, u.ord
          FROM unnest(v_sabor_ids) WITH ORDINALITY u(id, ord)
          LEFT JOIN public.pizza_sabores s
                 ON s.id = u.id AND s.estabelecimento_id = p_estabelecimento_id AND s.ativo
          LEFT JOIN public.pizza_sabor_precos sp
                 ON sp.sabor_id = s.id AND sp.tamanho_id = v_tamanho.id
         ORDER BY u.ord
    LOOP
        IF r.id IS NULL THEN RAISE EXCEPTION 'Sabor não encontrado ou indisponível'; END IF;
        IF r.preco IS NULL OR NOT r.disponivel THEN
            RAISE EXCEPTION 'O sabor % não está disponível no tamanho %', r.nome, v_tamanho.nome;
        END IF;
        IF v_restringe AND NOT EXISTS (
            SELECT 1 FROM public.pizza_produto_categorias
             WHERE produto_id = v_produto.id AND categoria_id = r.categoria_id) THEN
            RAISE EXCEPTION 'O sabor % não faz parte de %', r.nome, v_produto.nome;
        END IF;
        v_soma := v_soma + r.preco;
        v_maior := greatest(v_maior, r.preco);
        IF r.custo IS NULL THEN v_custo_ok := false; ELSE v_custo_sabores := v_custo_sabores + r.custo; END IF;
        v_sabores := v_sabores || jsonb_build_object(
            'id', r.id, 'nome', r.nome, 'fracao', '1/' || v_n, 'preco', r.preco);
    END LOOP;

    v_base := CASE WHEN v_regra = 'media' THEN round(v_soma / v_n, 2) ELSE v_maior END;

    -- Borda
    IF nullif(p_item ->> 'borda_id', '') IS NOT NULL THEN
        SELECT c.id, c.nome, cp.preco, cp.custo, cp.disponivel INTO r
          FROM public.pizza_complementos c
          LEFT JOIN public.pizza_complemento_precos cp ON cp.complemento_id = c.id AND cp.tamanho_id = v_tamanho.id
         WHERE c.id = (p_item ->> 'borda_id')::uuid AND c.estabelecimento_id = p_estabelecimento_id
           AND c.tipo = 'borda' AND c.ativo;
        IF NOT FOUND THEN RAISE EXCEPTION 'Borda não encontrada ou indisponível'; END IF;
        IF r.preco IS NULL OR NOT r.disponivel THEN
            RAISE EXCEPTION 'A borda % não está disponível no tamanho %', r.nome, v_tamanho.nome;
        END IF;
        v_preco_borda := r.preco;
        IF r.custo IS NULL THEN v_custo_ok := false; ELSE v_custo_borda := r.custo; END IF;
        v_borda := jsonb_build_object('id', r.id, 'nome', r.nome, 'preco', r.preco);
    END IF;

    -- Adicionais
    IF p_item ? 'adicionais' AND jsonb_typeof(p_item -> 'adicionais') <> 'array' THEN
        RAISE EXCEPTION 'Adicionais inválidos';
    END IF;
    IF (SELECT count(*) <> count(DISTINCT a ->> 'id') FROM jsonb_array_elements(coalesce(p_item -> 'adicionais', '[]')) a) THEN
        RAISE EXCEPTION 'Adicional repetido: informe a quantidade';
    END IF;
    FOR v_id, v_q IN
        SELECT (a ->> 'id')::uuid, coalesce((a ->> 'quantidade')::int, 1)
          FROM jsonb_array_elements(coalesce(p_item -> 'adicionais', '[]')) a
    LOOP
        SELECT c.id, c.nome, c.max_quantidade, cp.preco, cp.custo, cp.disponivel INTO r
          FROM public.pizza_complementos c
          LEFT JOIN public.pizza_complemento_precos cp ON cp.complemento_id = c.id AND cp.tamanho_id = v_tamanho.id
         WHERE c.id = v_id AND c.estabelecimento_id = p_estabelecimento_id AND c.tipo = 'adicional' AND c.ativo;
        IF NOT FOUND THEN RAISE EXCEPTION 'Adicional não encontrado ou indisponível'; END IF;
        IF r.preco IS NULL OR NOT r.disponivel THEN
            RAISE EXCEPTION 'O adicional % não está disponível no tamanho %', r.nome, v_tamanho.nome;
        END IF;
        IF v_q < 1 OR v_q > r.max_quantidade THEN
            RAISE EXCEPTION 'O adicional % aceita de 1 a %', r.nome, r.max_quantidade;
        END IF;
        v_preco_adic := v_preco_adic + r.preco * v_q;
        IF r.custo IS NULL THEN v_custo_ok := false; ELSE v_custo_adic := v_custo_adic + r.custo * v_q; END IF;
        v_adicionais := v_adicionais || jsonb_build_object('id', r.id, 'nome', r.nome, 'quantidade', v_q, 'preco', r.preco);
    END LOOP;

    -- Ingredientes removidos: só os marcados como removíveis nos sabores escolhidos
    IF p_item ? 'removidos' AND jsonb_typeof(p_item -> 'removidos') <> 'array' THEN
        RAISE EXCEPTION 'Ingredientes removidos inválidos';
    END IF;
    FOR v_id IN SELECT DISTINCT x::uuid FROM jsonb_array_elements_text(coalesce(p_item -> 'removidos', '[]')) x LOOP
        SELECT i.id, i.nome INTO r
          FROM public.pizza_ingredientes i
         WHERE i.id = v_id AND i.estabelecimento_id = p_estabelecimento_id
           AND EXISTS (SELECT 1 FROM public.pizza_sabor_ingredientes si
                        WHERE si.ingrediente_id = i.id AND si.removivel AND si.sabor_id = ANY (v_sabor_ids));
        IF NOT FOUND THEN RAISE EXCEPTION 'Este ingrediente não pode ser removido'; END IF;
        v_removidos := v_removidos || jsonb_build_object('id', r.id, 'nome', r.nome);
    END LOOP;

    v_qtd := coalesce((p_item ->> 'quantidade')::int, 1);
    IF v_qtd < 1 OR v_qtd > 99 THEN RAISE EXCEPTION 'Quantidade inválida'; END IF;
    v_obs := nullif(btrim(coalesce(p_item ->> 'observacoes', '')), '');
    IF length(v_obs) > 500 THEN RAISE EXCEPTION 'Observação com mais de 500 caracteres'; END IF;

    v_unit := v_base + v_preco_borda + v_preco_adic;
    v_custo := CASE WHEN v_custo_ok THEN round(v_custo_sabores / v_n + v_custo_borda + v_custo_adic, 2) END;

    RETURN jsonb_build_object(
        'versao', 1,
        'produto', jsonb_build_object('id', v_produto.id, 'nome', v_produto.nome),
        'tamanho', jsonb_build_object('id', v_tamanho.id, 'nome', v_tamanho.nome),
        'regra_preco', v_regra,
        'sabores', v_sabores,
        'borda', v_borda,
        'adicionais', v_adicionais,
        'removidos', v_removidos,
        'observacoes', v_obs,
        'quantidade', v_qtd,
        'preco_base', v_base,
        'preco_unitario', v_unit,
        'custo_unitario', v_custo,
        'total', v_unit * v_qtd
    );
END;
$$;

REVOKE ALL ON FUNCTION public.pizza_precificar(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pizza_precificar(uuid, jsonb) TO authenticated, service_role;
