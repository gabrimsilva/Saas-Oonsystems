-- ============================================================================
-- OONSYSTEMS SAAS: FINANCEIRO DA LOJA E CAIXA DO PDV
-- ============================================================================
-- * fornecedores: cadastro da loja, usado nas contas a pagar.
-- * contas_pagar: despesas da loja (vem com o módulo "metricas").
-- * contas_receber: valores a receber lançados à mão (módulo NOVO e opcional
--   "contas_receber": fica desligado para todos; a plataforma liga por cliente
--   ou pelo plano). As parcelas das vendas A Prazo (sale_installments)
--   aparecem junto, sem tabela nova.
-- * caixa_sessoes / caixa_movimentos: abertura, suprimento, sangria e
--   fechamento do caixa (vem com o módulo "pdv"). Gravação só pelas funções.
--
-- Contas recorrentes (mensal/anual) geram a próxima ao serem pagas/recebidas,
-- como nas contas da plataforma. Nada existente é alterado ou apagado.
-- Desfazer: supabase/rollbacks/20261208120000_financeiro_caixa_desfazer.sql
-- ============================================================================

-- ------------------------------------------------------------ módulo novo
INSERT INTO public.modulos (codigo, nome, descricao, ordem, sistema, modalidades)
SELECT 'contas_receber', 'Contas a receber',
       'Valores a receber da loja (clientes, convênios, vendas a prazo), com vencimentos e recebimentos',
       coalesce((SELECT max(ordem) FROM public.modulos), 0) + 1, true, ARRAY['convencional', 'food']
WHERE NOT EXISTS (SELECT 1 FROM public.modulos WHERE codigo = 'contas_receber');

-- Cliente novo não recebe o módulo opcional (igual a pizzaria/delivery...)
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
    WHERE ((m.sistema AND m.codigo NOT IN ('pizzaria', 'delivery', 'entregadores', 'complementos', 'contas_receber'))
           OR m.codigo IN ('produto', 'usuarios'))
      AND NEW.modalidade = ANY (m.modalidades);
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------ acesso
-- Administrador da loja com o módulo ligado
CREATE OR REPLACE FUNCTION public.fn_financeiro_admin(p_estabelecimento_id UUID, p_modulo TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT p_estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
       AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento())
       AND public.fn_modulo_ativo(p_estabelecimento_id, p_modulo);
$$;
REVOKE ALL ON FUNCTION public.fn_financeiro_admin(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_financeiro_admin(UUID, TEXT) TO authenticated;

-- Nome de quem fez (para o histórico do caixa)
CREATE OR REPLACE FUNCTION public.fn_nome_do_usuario()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT coalesce(
        (SELECT ue.nome FROM public.usuarios_estabelecimento ue WHERE ue.user_id = auth.uid() AND ue.ativo LIMIT 1),
        (SELECT f.nome FROM public.funcionarios f WHERE f.user_id = auth.uid() LIMIT 1),
        (SELECT u.email FROM auth.users u WHERE u.id = auth.uid()),
        'Usuário');
$$;
REVOKE ALL ON FUNCTION public.fn_nome_do_usuario() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_nome_do_usuario() TO authenticated;

CREATE OR REPLACE FUNCTION public.fn_financeiro_atualizado()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    NEW.atualizado_em := now();
    RETURN NEW;
END;
$$;

-- ============================================================================
-- FORNECEDORES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.fornecedores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    nome VARCHAR(120) NOT NULL CHECK (length(btrim(nome)) > 0),
    documento VARCHAR(14) CHECK (documento IS NULL OR documento ~ '^([0-9]{11}|[0-9]{14})$'),
    contato VARCHAR(120),
    telefone VARCHAR(20),
    email VARCHAR(160),
    categoria_padrao VARCHAR(20),
    prazo_pagamento_dias INTEGER CHECK (prazo_pagamento_dias IS NULL OR prazo_pagamento_dias BETWEEN 0 AND 365),
    observacoes VARCHAR(500),
    ativo BOOLEAN NOT NULL DEFAULT true,
    criado_por UUID DEFAULT auth.uid(),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id, estabelecimento_id)
);
CREATE INDEX IF NOT EXISTS fornecedores_estab_idx ON public.fornecedores (estabelecimento_id, ativo, nome);
CREATE UNIQUE INDEX IF NOT EXISTS fornecedores_documento_unico ON public.fornecedores (estabelecimento_id, documento)
    WHERE documento IS NOT NULL;
COMMENT ON TABLE public.fornecedores IS 'Fornecedores da loja (usados nas contas a pagar)';

DROP TRIGGER IF EXISTS trg_fornecedores_atualizado ON public.fornecedores;
CREATE TRIGGER trg_fornecedores_atualizado BEFORE UPDATE ON public.fornecedores
    FOR EACH ROW EXECUTE FUNCTION public.fn_financeiro_atualizado();

ALTER TABLE public.fornecedores ENABLE ROW LEVEL SECURITY;
CREATE POLICY fornecedores_admin ON public.fornecedores FOR ALL TO authenticated
    USING (public.fn_financeiro_admin(estabelecimento_id, 'metricas'))
    WITH CHECK (public.fn_financeiro_admin(estabelecimento_id, 'metricas'));
REVOKE ALL ON public.fornecedores FROM anon;

-- ============================================================================
-- CONTAS A PAGAR
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.contas_pagar (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    fornecedor_id UUID,
    descricao VARCHAR(120) NOT NULL CHECK (length(btrim(descricao)) > 0),
    categoria VARCHAR(20) NOT NULL DEFAULT 'outros' CHECK (categoria IN
        ('mercadorias', 'aluguel', 'contas_consumo', 'pessoal', 'impostos', 'servicos', 'manutencao', 'marketing', 'taxas', 'outros')),
    documento_numero VARCHAR(60),
    valor NUMERIC(12,2) NOT NULL CHECK (valor >= 0),
    vencimento DATE NOT NULL,
    recorrencia VARCHAR(10) NOT NULL DEFAULT 'unica' CHECK (recorrencia IN ('unica', 'mensal', 'anual')),
    pago_em DATE,
    valor_pago NUMERIC(12,2) CHECK (valor_pago >= 0),
    forma VARCHAR(20) CHECK (forma IS NULL OR forma IN ('pix', 'boleto', 'cartao', 'transferencia', 'dinheiro', 'outro')),
    observacao VARCHAR(300),
    conta_anterior_id UUID REFERENCES public.contas_pagar(id) ON DELETE SET NULL,
    criado_por UUID DEFAULT auth.uid(),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT contas_pagar_pagamento CHECK ((pago_em IS NULL) = (valor_pago IS NULL)),
    -- Fornecedor da mesma loja; fornecedor com contas não pode ser excluído (só inativado)
    CONSTRAINT contas_pagar_fornecedor FOREIGN KEY (fornecedor_id, estabelecimento_id)
        REFERENCES public.fornecedores (id, estabelecimento_id)
);
CREATE INDEX IF NOT EXISTS contas_pagar_estab_venc_idx ON public.contas_pagar (estabelecimento_id, vencimento);
CREATE INDEX IF NOT EXISTS contas_pagar_estab_pago_idx ON public.contas_pagar (estabelecimento_id, pago_em);
CREATE INDEX IF NOT EXISTS contas_pagar_fornecedor_idx ON public.contas_pagar (fornecedor_id);
CREATE UNIQUE INDEX IF NOT EXISTS contas_pagar_proxima_unica ON public.contas_pagar (conta_anterior_id)
    WHERE conta_anterior_id IS NOT NULL;
COMMENT ON TABLE public.contas_pagar IS 'Despesas da loja; pago_em preenchido = paga. Vem com o módulo metricas';

DROP TRIGGER IF EXISTS trg_contas_pagar_atualizado ON public.contas_pagar;
CREATE TRIGGER trg_contas_pagar_atualizado BEFORE UPDATE ON public.contas_pagar
    FOR EACH ROW EXECUTE FUNCTION public.fn_financeiro_atualizado();

ALTER TABLE public.contas_pagar ENABLE ROW LEVEL SECURITY;
CREATE POLICY contas_pagar_admin ON public.contas_pagar FOR ALL TO authenticated
    USING (public.fn_financeiro_admin(estabelecimento_id, 'metricas'))
    WITH CHECK (public.fn_financeiro_admin(estabelecimento_id, 'metricas'));
REVOKE ALL ON public.contas_pagar FROM anon;

-- ============================================================================
-- CONTAS A RECEBER (lançamentos manuais)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.contas_receber (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    descricao VARCHAR(120) NOT NULL CHECK (length(btrim(descricao)) > 0),
    cliente_nome VARCHAR(120),
    cliente_telefone VARCHAR(20),
    categoria VARCHAR(20) NOT NULL DEFAULT 'outros' CHECK (categoria IN
        ('vendas', 'servicos', 'convenio', 'aluguel', 'reembolso', 'outros')),
    documento_numero VARCHAR(60),
    valor NUMERIC(12,2) NOT NULL CHECK (valor >= 0),
    vencimento DATE NOT NULL,
    recorrencia VARCHAR(10) NOT NULL DEFAULT 'unica' CHECK (recorrencia IN ('unica', 'mensal', 'anual')),
    recebido_em DATE,
    valor_recebido NUMERIC(12,2) CHECK (valor_recebido >= 0),
    forma VARCHAR(20) CHECK (forma IS NULL OR forma IN ('pix', 'boleto', 'cartao', 'transferencia', 'dinheiro', 'outro')),
    observacao VARCHAR(300),
    conta_anterior_id UUID REFERENCES public.contas_receber(id) ON DELETE SET NULL,
    criado_por UUID DEFAULT auth.uid(),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT contas_receber_recebimento CHECK ((recebido_em IS NULL) = (valor_recebido IS NULL))
);
CREATE INDEX IF NOT EXISTS contas_receber_estab_venc_idx ON public.contas_receber (estabelecimento_id, vencimento);
CREATE INDEX IF NOT EXISTS contas_receber_estab_receb_idx ON public.contas_receber (estabelecimento_id, recebido_em);
CREATE UNIQUE INDEX IF NOT EXISTS contas_receber_proxima_unica ON public.contas_receber (conta_anterior_id)
    WHERE conta_anterior_id IS NOT NULL;
COMMENT ON TABLE public.contas_receber IS 'Valores a receber da loja; recebido_em preenchido = recebida. Módulo contas_receber';

DROP TRIGGER IF EXISTS trg_contas_receber_atualizado ON public.contas_receber;
CREATE TRIGGER trg_contas_receber_atualizado BEFORE UPDATE ON public.contas_receber
    FOR EACH ROW EXECUTE FUNCTION public.fn_financeiro_atualizado();

ALTER TABLE public.contas_receber ENABLE ROW LEVEL SECURITY;
CREATE POLICY contas_receber_admin ON public.contas_receber FOR ALL TO authenticated
    USING (public.fn_financeiro_admin(estabelecimento_id, 'contas_receber'))
    WITH CHECK (public.fn_financeiro_admin(estabelecimento_id, 'contas_receber'));
REVOKE ALL ON public.contas_receber FROM anon;

-- ------------------------------------------------------------ pagar / receber
-- SECURITY INVOKER: valem as políticas acima (administrador + módulo).
CREATE OR REPLACE FUNCTION public.conta_pagar_quitar(p_id UUID, p_pago_em DATE, p_valor NUMERIC, p_forma VARCHAR)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v public.contas_pagar%ROWTYPE;
    v_proxima UUID;
BEGIN
    IF p_pago_em IS NULL OR p_valor IS NULL OR p_valor < 0 THEN
        RAISE EXCEPTION 'Informe a data e o valor pago';
    END IF;
    SELECT * INTO v FROM public.contas_pagar WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada'; END IF;
    IF v.pago_em IS NOT NULL THEN RAISE EXCEPTION 'Esta conta já foi paga'; END IF;

    UPDATE public.contas_pagar SET pago_em = p_pago_em, valor_pago = round(p_valor, 2), forma = p_forma WHERE id = p_id;

    IF v.recorrencia <> 'unica' THEN
        INSERT INTO public.contas_pagar
            (estabelecimento_id, fornecedor_id, descricao, categoria, valor, vencimento, recorrencia, observacao, conta_anterior_id)
        VALUES
            (v.estabelecimento_id, v.fornecedor_id, v.descricao, v.categoria, v.valor,
             (v.vencimento + CASE WHEN v.recorrencia = 'anual' THEN interval '1 year' ELSE interval '1 month' END)::date,
             v.recorrencia, v.observacao, v.id)
        ON CONFLICT (conta_anterior_id) WHERE conta_anterior_id IS NOT NULL DO NOTHING
        RETURNING id INTO v_proxima;
    END IF;
    RETURN v_proxima;
END;
$$;

CREATE OR REPLACE FUNCTION public.conta_pagar_desfazer(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.contas_pagar WHERE conta_anterior_id = p_id AND pago_em IS NOT NULL) THEN
        RAISE EXCEPTION 'A próxima conta desta recorrência já foi paga; desfaça aquela primeiro';
    END IF;
    DELETE FROM public.contas_pagar WHERE conta_anterior_id = p_id AND pago_em IS NULL;
    UPDATE public.contas_pagar SET pago_em = NULL, valor_pago = NULL, forma = NULL WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.conta_receber_quitar(p_id UUID, p_recebido_em DATE, p_valor NUMERIC, p_forma VARCHAR)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v public.contas_receber%ROWTYPE;
    v_proxima UUID;
BEGIN
    IF p_recebido_em IS NULL OR p_valor IS NULL OR p_valor < 0 THEN
        RAISE EXCEPTION 'Informe a data e o valor recebido';
    END IF;
    SELECT * INTO v FROM public.contas_receber WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada'; END IF;
    IF v.recebido_em IS NOT NULL THEN RAISE EXCEPTION 'Esta conta já foi recebida'; END IF;

    UPDATE public.contas_receber SET recebido_em = p_recebido_em, valor_recebido = round(p_valor, 2), forma = p_forma WHERE id = p_id;

    IF v.recorrencia <> 'unica' THEN
        INSERT INTO public.contas_receber
            (estabelecimento_id, descricao, cliente_nome, cliente_telefone, categoria, valor, vencimento, recorrencia, observacao, conta_anterior_id)
        VALUES
            (v.estabelecimento_id, v.descricao, v.cliente_nome, v.cliente_telefone, v.categoria, v.valor,
             (v.vencimento + CASE WHEN v.recorrencia = 'anual' THEN interval '1 year' ELSE interval '1 month' END)::date,
             v.recorrencia, v.observacao, v.id)
        ON CONFLICT (conta_anterior_id) WHERE conta_anterior_id IS NOT NULL DO NOTHING
        RETURNING id INTO v_proxima;
    END IF;
    RETURN v_proxima;
END;
$$;

CREATE OR REPLACE FUNCTION public.conta_receber_desfazer(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.contas_receber WHERE conta_anterior_id = p_id AND recebido_em IS NOT NULL) THEN
        RAISE EXCEPTION 'A próxima conta desta recorrência já foi recebida; desfaça aquela primeiro';
    END IF;
    DELETE FROM public.contas_receber WHERE conta_anterior_id = p_id AND recebido_em IS NULL;
    UPDATE public.contas_receber SET recebido_em = NULL, valor_recebido = NULL, forma = NULL WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.conta_pagar_quitar(UUID, DATE, NUMERIC, VARCHAR) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.conta_pagar_desfazer(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.conta_receber_quitar(UUID, DATE, NUMERIC, VARCHAR) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.conta_receber_desfazer(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.conta_pagar_quitar(UUID, DATE, NUMERIC, VARCHAR) TO authenticated;
GRANT EXECUTE ON FUNCTION public.conta_pagar_desfazer(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.conta_receber_quitar(UUID, DATE, NUMERIC, VARCHAR) TO authenticated;
GRANT EXECUTE ON FUNCTION public.conta_receber_desfazer(UUID) TO authenticated;

-- ============================================================================
-- CAIXA DO PDV
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.caixa_config (
    estabelecimento_id UUID PRIMARY KEY REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    -- Desligado = o PDV vende mesmo sem caixa aberto (como sempre funcionou)
    exigir_caixa_aberto BOOLEAN NOT NULL DEFAULT false,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.caixa_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY caixa_config_select ON public.caixa_config FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()));
CREATE POLICY caixa_config_admin ON public.caixa_config FOR ALL TO authenticated
    USING (public.fn_financeiro_admin(estabelecimento_id, 'pdv'))
    WITH CHECK (public.fn_financeiro_admin(estabelecimento_id, 'pdv'));
REVOKE ALL ON public.caixa_config FROM anon;

CREATE TABLE IF NOT EXISTS public.caixa_sessoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    status VARCHAR(10) NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'fechado')),
    aberto_por UUID DEFAULT auth.uid(),
    aberto_por_nome VARCHAR(160),
    aberto_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    valor_abertura NUMERIC(12,2) NOT NULL CHECK (valor_abertura >= 0),
    observacao_abertura VARCHAR(300),
    fechado_por UUID,
    fechado_por_nome VARCHAR(160),
    fechado_em TIMESTAMPTZ,
    valor_contado NUMERIC(12,2) CHECK (valor_contado >= 0),
    valor_esperado NUMERIC(12,2),
    diferenca NUMERIC(12,2),
    resumo JSONB,
    observacao_fechamento VARCHAR(300),
    CONSTRAINT caixa_sessoes_fechamento CHECK ((status = 'fechado') = (fechado_em IS NOT NULL))
);
-- Um caixa aberto por loja
CREATE UNIQUE INDEX IF NOT EXISTS caixa_sessoes_um_aberto ON public.caixa_sessoes (estabelecimento_id) WHERE status = 'aberto';
CREATE INDEX IF NOT EXISTS caixa_sessoes_estab_idx ON public.caixa_sessoes (estabelecimento_id, aberto_em DESC);
COMMENT ON TABLE public.caixa_sessoes IS 'Aberturas e fechamentos do caixa do PDV (gravação só pelas funções caixa_*)';

CREATE TABLE IF NOT EXISTS public.caixa_movimentos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sessao_id UUID NOT NULL REFERENCES public.caixa_sessoes(id) ON DELETE CASCADE,
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    tipo VARCHAR(12) NOT NULL CHECK (tipo IN ('suprimento', 'sangria')),
    valor NUMERIC(12,2) NOT NULL CHECK (valor > 0),
    motivo VARCHAR(200),
    criado_por UUID DEFAULT auth.uid(),
    criado_por_nome VARCHAR(160),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS caixa_movimentos_sessao_idx ON public.caixa_movimentos (sessao_id, criado_em);

ALTER TABLE public.caixa_sessoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caixa_movimentos ENABLE ROW LEVEL SECURITY;
CREATE POLICY caixa_sessoes_select ON public.caixa_sessoes FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()));
CREATE POLICY caixa_movimentos_select ON public.caixa_movimentos FOR SELECT TO authenticated
    USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()));
REVOKE ALL ON public.caixa_sessoes FROM anon;
REVOKE ALL ON public.caixa_movimentos FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.caixa_sessoes FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.caixa_movimentos FROM authenticated;

-- Quem opera o PDV da loja
CREATE OR REPLACE FUNCTION public.fn_pode_operar_caixa(p_estabelecimento_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT p_estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
       AND public.fn_modulo_ativo(p_estabelecimento_id, 'pdv');
$$;
REVOKE ALL ON FUNCTION public.fn_pode_operar_caixa(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_pode_operar_caixa(UUID) TO authenticated;

-- Forma de pagamento normalizada (vendas usam CASH...; comandas antigas, dinheiro...)
CREATE OR REPLACE FUNCTION public.fn_forma_normalizada(p TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
SET search_path TO ''
AS $$
    SELECT CASE lower(coalesce(p, ''))
        WHEN 'cash' THEN 'CASH' WHEN 'dinheiro' THEN 'CASH'
        WHEN 'pix' THEN 'PIX'
        WHEN 'debit' THEN 'DEBIT' WHEN 'cartaodebito' THEN 'DEBIT' WHEN 'cartao_debito' THEN 'DEBIT'
        WHEN 'credit' THEN 'CREDIT' WHEN 'cartaocredito' THEN 'CREDIT' WHEN 'cartao_credito' THEN 'CREDIT'
        ELSE 'OUTROS' END;
$$;

-- Resumo do caixa: abertura + vendas por forma + suprimentos - sangrias
CREATE OR REPLACE FUNCTION public.caixa_resumo(p_sessao_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    s public.caixa_sessoes%ROWTYPE;
    v_fim TIMESTAMPTZ;
    v_formas JSONB;
    v_canais JSONB;
    v_qtd INTEGER;
    v_total NUMERIC;
    v_dinheiro NUMERIC;
    v_sup NUMERIC;
    v_san NUMERIC;
BEGIN
    SELECT * INTO s FROM public.caixa_sessoes WHERE id = p_sessao_id;
    IF NOT FOUND OR NOT (s.estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())) THEN
        RAISE EXCEPTION 'Caixa não encontrado' USING ERRCODE = '42501';
    END IF;
    v_fim := coalesce(s.fechado_em, now());

    WITH partes AS (
        -- Vendas (PDV, delivery convertido em venda...): uma parte ou duas (dividido)
        SELECT 'venda' AS origem, v.id, coalesce(v.sale_type, 'PDV') AS canal,
               public.fn_forma_normalizada(x.metodo) AS forma, x.valor
          FROM public.sales v
          CROSS JOIN LATERAL (
              SELECT v.pagamento_1_tipo AS metodo, v.pagamento_1_valor AS valor WHERE v.forma_pagamento_dividido
              UNION ALL SELECT v.pagamento_2_tipo, v.pagamento_2_valor WHERE v.forma_pagamento_dividido
              UNION ALL SELECT v.payment_method, v.total_amount WHERE NOT coalesce(v.forma_pagamento_dividido, false)
          ) x
         WHERE v.estabelecimento_id = s.estabelecimento_id
           AND v.created_at >= s.aberto_em AND v.created_at <= v_fim
           AND v.payment_method NOT IN ('A_PRAZO', 'INTERNAL_CONSUMPTION')
        UNION ALL
        -- Comandas fechadas
        SELECT 'comanda', c.id, 'COMANDA', public.fn_forma_normalizada(x.metodo), x.valor
          FROM public.historico_comandas c
          CROSS JOIN LATERAL (
              SELECT c.pagamento_1_tipo AS metodo, c.pagamento_1_valor AS valor WHERE c.forma_pagamento_dividido
              UNION ALL SELECT c.pagamento_2_tipo, c.pagamento_2_valor WHERE c.forma_pagamento_dividido
              UNION ALL SELECT c.forma_pagamento, c.total WHERE NOT c.forma_pagamento_dividido
          ) x
         WHERE c.estabelecimento_id = s.estabelecimento_id
           AND c.finalizado_em >= s.aberto_em AND c.finalizado_em <= v_fim
    )
    SELECT coalesce((SELECT jsonb_object_agg(forma, total) FROM
                (SELECT forma, round(sum(valor), 2) AS total FROM partes GROUP BY forma) f), '{}'::jsonb),
           coalesce((SELECT jsonb_object_agg(canal, total) FROM
                (SELECT canal, round(sum(valor), 2) AS total FROM partes GROUP BY canal) k), '{}'::jsonb),
           (SELECT count(DISTINCT (origem, id)) FROM partes),
           coalesce((SELECT round(sum(valor), 2) FROM partes), 0),
           coalesce((SELECT round(sum(valor), 2) FROM partes WHERE forma = 'CASH'), 0)
      INTO v_formas, v_canais, v_qtd, v_total, v_dinheiro;

    SELECT coalesce(sum(valor) FILTER (WHERE tipo = 'suprimento'), 0),
           coalesce(sum(valor) FILTER (WHERE tipo = 'sangria'), 0)
      INTO v_sup, v_san
      FROM public.caixa_movimentos WHERE sessao_id = p_sessao_id;

    RETURN jsonb_build_object(
        'abertura', s.valor_abertura,
        'formas', v_formas,
        'canais', v_canais,
        'quantidade_vendas', v_qtd,
        'total_vendas', v_total,
        'vendas_dinheiro', v_dinheiro,
        'suprimentos', v_sup,
        'sangrias', v_san,
        'esperado_dinheiro', round(s.valor_abertura + v_dinheiro + v_sup - v_san, 2)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.caixa_abrir(p_estabelecimento_id UUID, p_valor NUMERIC, p_observacao TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_id UUID;
BEGIN
    IF NOT public.fn_pode_operar_caixa(p_estabelecimento_id) THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    IF p_valor IS NULL OR p_valor < 0 THEN
        RAISE EXCEPTION 'Informe o valor em dinheiro do caixa';
    END IF;
    IF EXISTS (SELECT 1 FROM public.caixa_sessoes WHERE estabelecimento_id = p_estabelecimento_id AND status = 'aberto') THEN
        RAISE EXCEPTION 'Já existe um caixa aberto nesta loja';
    END IF;
    INSERT INTO public.caixa_sessoes (estabelecimento_id, aberto_por, aberto_por_nome, valor_abertura, observacao_abertura)
    VALUES (p_estabelecimento_id, auth.uid(), public.fn_nome_do_usuario(), round(p_valor, 2), nullif(btrim(coalesce(p_observacao, '')), ''))
    RETURNING id INTO v_id;
    RETURN v_id;
EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Já existe um caixa aberto nesta loja';
END;
$$;

CREATE OR REPLACE FUNCTION public.caixa_movimentar(p_sessao_id UUID, p_tipo TEXT, p_valor NUMERIC, p_motivo TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    s public.caixa_sessoes%ROWTYPE;
    v_id UUID;
BEGIN
    SELECT * INTO s FROM public.caixa_sessoes WHERE id = p_sessao_id FOR UPDATE;
    IF NOT FOUND OR NOT public.fn_pode_operar_caixa(s.estabelecimento_id) THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    IF s.status <> 'aberto' THEN RAISE EXCEPTION 'Este caixa já foi fechado'; END IF;
    IF p_tipo NOT IN ('suprimento', 'sangria') THEN RAISE EXCEPTION 'Tipo de movimento inválido'; END IF;
    IF p_valor IS NULL OR p_valor <= 0 THEN RAISE EXCEPTION 'Informe um valor maior que zero'; END IF;
    INSERT INTO public.caixa_movimentos (sessao_id, estabelecimento_id, tipo, valor, motivo, criado_por, criado_por_nome)
    VALUES (s.id, s.estabelecimento_id, p_tipo, round(p_valor, 2), nullif(btrim(coalesce(p_motivo, '')), ''), auth.uid(), public.fn_nome_do_usuario())
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.caixa_fechar(p_sessao_id UUID, p_valor_contado NUMERIC, p_observacao TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    s public.caixa_sessoes%ROWTYPE;
    v_resumo JSONB;
    v_esperado NUMERIC;
BEGIN
    SELECT * INTO s FROM public.caixa_sessoes WHERE id = p_sessao_id FOR UPDATE;
    IF NOT FOUND OR NOT public.fn_pode_operar_caixa(s.estabelecimento_id) THEN
        RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
    END IF;
    IF s.status <> 'aberto' THEN RAISE EXCEPTION 'Este caixa já foi fechado'; END IF;
    IF p_valor_contado IS NULL OR p_valor_contado < 0 THEN RAISE EXCEPTION 'Informe o dinheiro contado no caixa'; END IF;

    v_resumo := public.caixa_resumo(p_sessao_id);
    v_esperado := (v_resumo->>'esperado_dinheiro')::numeric;

    UPDATE public.caixa_sessoes
       SET status = 'fechado', fechado_em = now(), fechado_por = auth.uid(), fechado_por_nome = public.fn_nome_do_usuario(),
           valor_contado = round(p_valor_contado, 2), valor_esperado = v_esperado,
           diferenca = round(p_valor_contado - v_esperado, 2), resumo = v_resumo,
           observacao_fechamento = nullif(btrim(coalesce(p_observacao, '')), '')
     WHERE id = p_sessao_id;

    RETURN v_resumo || jsonb_build_object('valor_contado', round(p_valor_contado, 2), 'diferenca', round(p_valor_contado - v_esperado, 2));
END;
$$;

REVOKE ALL ON FUNCTION public.caixa_resumo(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.caixa_abrir(UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.caixa_movimentar(UUID, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.caixa_fechar(UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caixa_resumo(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_abrir(UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_movimentar(UUID, TEXT, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_fechar(UUID, NUMERIC, TEXT) TO authenticated;
