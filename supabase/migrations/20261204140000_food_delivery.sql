-- OonSystems Food, Fase 2: delivery e checkout.
-- * Módulo "delivery" (só Food, opcional, fora dos módulos de cliente novo).
-- * delivery_config (uma linha por loja) e delivery_bairros (taxa por bairro).
-- * pedidos/historico_geral.cliente_referencia (ponto de referência), também
--   copiado pelo arquivamento automático.
-- * fn_loja_aberta: horário de funcionamento no fuso de Brasília, inclusive
--   horários que passam da meia-noite (ex.: 18:00 às 02:00).
-- * catalogo_delivery: configuração pública para o checkout (sem dados pessoais).
-- Sem o módulo, o checkout continua exatamente como hoje (só retirada).
-- Desfazer: supabase/rollbacks/20261204140000_food_delivery_desfazer.sql

-- ------------------------------------------------------------ módulo
INSERT INTO public.modulos (codigo, nome, descricao, ordem, sistema, modalidades)
SELECT 'delivery', 'Delivery',
       'Entrega e retirada no cardápio: endereço, taxa fixa ou por bairro, pedido mínimo, troco, previsão e horário',
       coalesce((SELECT max(ordem) FROM public.modulos), 0) + 1, true, ARRAY['food']
WHERE NOT EXISTS (SELECT 1 FROM public.modulos WHERE codigo = 'delivery');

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
    WHERE ((m.sistema AND m.codigo NOT IN ('pizzaria', 'delivery')) OR m.codigo IN ('produto', 'usuarios'))
      AND NEW.modalidade = ANY (m.modalidades);
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------ configuração por loja
CREATE TABLE IF NOT EXISTS public.delivery_config (
    estabelecimento_id UUID PRIMARY KEY REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    aceita_entrega BOOLEAN NOT NULL DEFAULT true,
    aceita_retirada BOOLEAN NOT NULL DEFAULT true,
    tipo_taxa VARCHAR(10) NOT NULL DEFAULT 'fixa' CHECK (tipo_taxa IN ('fixa', 'bairro')),
    taxa_fixa NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (taxa_fixa >= 0),
    pedido_minimo_entrega NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (pedido_minimo_entrega >= 0),
    previsao_entrega_min INTEGER CHECK (previsao_entrega_min BETWEEN 1 AND 600),
    previsao_retirada_min INTEGER CHECK (previsao_retirada_min BETWEEN 1 AND 600),
    bloquear_fora_horario BOOLEAN NOT NULL DEFAULT false,
    -- Pausa temporária (ex.: cozinha lotada)
    pausado BOOLEAN NOT NULL DEFAULT false,
    mensagem_pausa VARCHAR(200),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Nunca deixar o checkout sem forma de atendimento
    CONSTRAINT delivery_config_atendimento CHECK (aceita_entrega OR aceita_retirada)
);

CREATE TABLE IF NOT EXISTS public.delivery_bairros (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estabelecimento_id UUID NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
    nome VARCHAR(80) NOT NULL CHECK (length(btrim(nome)) > 0),
    taxa NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (taxa >= 0),
    ativo BOOLEAN NOT NULL DEFAULT true,
    ordem INTEGER NOT NULL DEFAULT 0,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS delivery_bairros_nome_uk ON public.delivery_bairros (estabelecimento_id, lower(btrim(nome)));

DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['delivery_config', 'delivery_bairros'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, PUBLIC', t);
        EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM authenticated', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
            USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario()))', t || '_select', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
            WITH CHECK (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                        AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))', t || '_insert', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
            USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                   AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))
            WITH CHECK (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                        AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))', t || '_update', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
            USING (estabelecimento_id IN (SELECT public.fn_estabelecimentos_do_usuario())
                   AND (public.fn_is_admin_geral() OR public.fn_is_admin_estabelecimento()))', t || '_delete', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_modulo', t);
        EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
            USING (public.fn_modulo_ativo(estabelecimento_id, ''delivery''))
            WITH CHECK (public.fn_modulo_ativo(estabelecimento_id, ''delivery''))', t || '_modulo', t);
    END LOOP;
END $$;

-- ------------------------------------------------------------ ponto de referência
ALTER TABLE public.pedidos ADD COLUMN IF NOT EXISTS cliente_referencia VARCHAR(200);
ALTER TABLE public.historico_geral ADD COLUMN IF NOT EXISTS cliente_referencia VARCHAR(200);

CREATE OR REPLACE FUNCTION public.fn_arquivar_pedidos_finalizados()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    -- Início de hoje em Brasília
    v_corte TIMESTAMPTZ := date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
    v_movidos INTEGER;
BEGIN
    WITH alvo AS (
        SELECT p.*
          FROM public.pedidos p
         WHERE p.status = 'Finalizado'
           AND NOT coalesce(p.cancelado, false)
           AND coalesce(p.atualizado_em, p.criado_em) < v_corte
         FOR UPDATE SKIP LOCKED
    ), copiados AS (
        INSERT INTO public.historico_geral (
            pedido_id, codigo_pedido, cliente_nome, cliente_sobrenome, cliente_telefone, cliente_email,
            cliente_cep, cliente_endereco, cliente_numero, cliente_complemento, cliente_bairro, cliente_cidade,
            cliente_estado, cliente_referencia, entrega_domicilio, forma_pagamento, precisa_troco, valor_troco, subtotal,
            taxa_entrega, total, itens, status, previsao_entrega, observacoes, cliente_id, cliente_cpf,
            criado_em, atualizado_em, movido_em, taxa_extra_km, desconto, tipo_desconto,
            forma_pagamento_dividido, pagamento_1_tipo, pagamento_1_valor, pagamento_2_tipo, pagamento_2_valor,
            estabelecimento_id
        )
        SELECT
            a.pedido_id, a.codigo_pedido, a.cliente_nome, a.cliente_sobrenome, a.cliente_telefone, a.cliente_email,
            a.cliente_cep, a.cliente_endereco, a.cliente_numero, a.cliente_complemento, a.cliente_bairro, a.cliente_cidade,
            a.cliente_estado, a.cliente_referencia, a.entrega_domicilio, a.forma_pagamento, a.precisa_troco, a.valor_troco, a.subtotal,
            a.taxa_entrega, a.total, a.itens, 'Finalizado', a.previsao_entrega, a.observacoes, a.cliente_id, a.cliente_cpf,
            a.criado_em, a.atualizado_em,
            -- Ordem do histórico pela entrega (não pelo dia em que foi arquivado)
            coalesce(a.atualizado_em, now()),
            coalesce(a.taxa_extra_km, 0), coalesce(a.desconto, 0), coalesce(a.tipo_desconto, 'valor'),
            coalesce(a.forma_pagamento_dividido, false), a.pagamento_1_tipo, a.pagamento_1_valor, a.pagamento_2_tipo, a.pagamento_2_valor,
            a.estabelecimento_id
          FROM alvo a
         WHERE NOT EXISTS (
            SELECT 1 FROM public.historico_geral h
             WHERE h.pedido_id = a.pedido_id AND h.estabelecimento_id = a.estabelecimento_id
         )
        RETURNING 1
    )
    DELETE FROM public.pedidos p
     USING alvo a
     WHERE p.id = a.id;

    GET DIAGNOSTICS v_movidos = ROW_COUNT;
    RETURN v_movidos;
END;
$$;

-- ------------------------------------------------------------ horário
-- Horários em configuracoes.horario_funcionamento: 7 dias (segunda..domingo)
-- {aberto, abertura "HH:MM", fechamento "HH:MM"}; fechamento 00:00 = meia-noite.
-- Sem horário cadastrado = aberta (mesmo comportamento da tela atual).
CREATE OR REPLACE FUNCTION public.fn_loja_aberta(p_estabelecimento_id uuid, p_momento timestamptz DEFAULT now())
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
    v_horarios JSONB;
    v_local TIMESTAMP := p_momento AT TIME ZONE 'America/Sao_Paulo';
    v_dia INTEGER := extract(isodow FROM v_local)::int - 1;        -- 0 = segunda
    v_ontem INTEGER := (extract(isodow FROM v_local)::int + 5) % 7; -- dia anterior
    v_min INTEGER := extract(hour FROM v_local)::int * 60 + extract(minute FROM v_local)::int;
    d JSONB;
    a INTEGER;
    f INTEGER;
BEGIN
    BEGIN
        SELECT c.valor::jsonb INTO v_horarios
          FROM public.configuracoes c
         WHERE c.chave = 'horario_funcionamento' AND c.estabelecimento_id = p_estabelecimento_id
         ORDER BY c.atualizado_em DESC NULLS LAST
         LIMIT 1;
    EXCEPTION WHEN others THEN
        RETURN true; -- horário ilegível: não bloqueia
    END;
    IF v_horarios IS NULL OR jsonb_typeof(v_horarios) <> 'array' OR jsonb_array_length(v_horarios) < 7 THEN
        RETURN true;
    END IF;

    -- Hoje
    d := v_horarios -> v_dia;
    IF coalesce((d ->> 'aberto')::boolean, false) THEN
        a := split_part(d ->> 'abertura', ':', 1)::int * 60 + split_part(d ->> 'abertura', ':', 2)::int;
        f := split_part(d ->> 'fechamento', ':', 1)::int * 60 + split_part(d ->> 'fechamento', ':', 2)::int;
        IF f = 0 THEN f := 1440; END IF;
        IF f > a AND v_min >= a AND v_min < f THEN RETURN true; END IF;
        IF f <= a AND v_min >= a THEN RETURN true; END IF; -- passa da meia-noite: parte de hoje
    END IF;

    -- Ontem, se o horário passou da meia-noite (ex.: 18:00 às 02:00)
    d := v_horarios -> v_ontem;
    IF coalesce((d ->> 'aberto')::boolean, false) THEN
        a := split_part(d ->> 'abertura', ':', 1)::int * 60 + split_part(d ->> 'abertura', ':', 2)::int;
        f := split_part(d ->> 'fechamento', ':', 1)::int * 60 + split_part(d ->> 'fechamento', ':', 2)::int;
        IF f <> 0 AND f <= a AND v_min < f THEN RETURN true; END IF;
    END IF;

    RETURN false;
EXCEPTION WHEN others THEN
    RETURN true; -- formato inesperado: não bloqueia pedidos
END;
$$;
REVOKE ALL ON FUNCTION public.fn_loja_aberta(uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_loja_aberta(uuid, timestamptz) TO anon, authenticated, service_role;

-- ------------------------------------------------------------ configuração pública
-- null = loja sem o módulo Delivery (checkout segue como hoje)
CREATE OR REPLACE FUNCTION public.catalogo_delivery(p_estabelecimento_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT CASE WHEN public.fn_estabelecimento_ativo(p_estabelecimento_id)
                 AND public.fn_modulo_ativo(p_estabelecimento_id, 'delivery') THEN
        jsonb_build_object(
            'aceita_entrega', coalesce(c.aceita_entrega, true),
            'aceita_retirada', coalesce(c.aceita_retirada, true),
            'tipo_taxa', coalesce(c.tipo_taxa, 'fixa'),
            'taxa_fixa', coalesce(c.taxa_fixa, 0),
            'pedido_minimo_entrega', coalesce(c.pedido_minimo_entrega, 0),
            'previsao_entrega_min', c.previsao_entrega_min,
            'previsao_retirada_min', c.previsao_retirada_min,
            'bloquear_fora_horario', coalesce(c.bloquear_fora_horario, false),
            'pausado', coalesce(c.pausado, false),
            'mensagem_pausa', c.mensagem_pausa,
            'aberto_agora', public.fn_loja_aberta(p_estabelecimento_id),
            'bairros', CASE WHEN coalesce(c.tipo_taxa, 'fixa') = 'bairro' THEN (
                SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'nome', b.nome, 'taxa', b.taxa) ORDER BY b.ordem, b.nome), '[]'::jsonb)
                  FROM public.delivery_bairros b
                 WHERE b.estabelecimento_id = p_estabelecimento_id AND b.ativo) ELSE '[]'::jsonb END
        )
    END
    FROM (SELECT 1) x
    LEFT JOIN public.delivery_config c ON c.estabelecimento_id = p_estabelecimento_id;
$$;
REVOKE ALL ON FUNCTION public.catalogo_delivery(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalogo_delivery(uuid) TO anon, authenticated, service_role;
