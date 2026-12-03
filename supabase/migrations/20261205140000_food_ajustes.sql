-- OonSystems Food: ajustes depois das 5 fases.
-- 1) Reserva de estoque dos pedidos em aberto passa a contar os produtos de
--    dentro dos combos (lista "estoque" gravada por combo_precificar). Antes o
--    combo reservava pelo id do combo, que não é produto, e não segurava nada.
-- 2) historico_geral guarda o id do pedido (pedido_uuid), a situação do
--    pagamento e o tipo de venda ao arquivar, para a página de acompanhamento
--    do cliente continuar achando o pedido depois do arquivamento.
-- Desfazer: supabase/rollbacks/20261205140000_food_ajustes_desfazer.sql

-- ------------------------------------------------------------ 1) reserva com combos
CREATE OR REPLACE FUNCTION public.catalogo_estoque_reservado(p_estabelecimento_id uuid, p_produto_ids uuid[] DEFAULT NULL)
RETURNS TABLE (produto_id uuid, variante_id uuid, quantidade numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH abertos AS (
        SELECT i
          FROM public.pedidos p
         CROSS JOIN LATERAL jsonb_array_elements(
                 CASE WHEN jsonb_typeof(p.itens) = 'array' THEN p.itens ELSE '[]'::jsonb END
               ) AS i
         WHERE p.estabelecimento_id = p_estabelecimento_id
           AND NOT coalesce(p.cancelado, false)
           AND p.status NOT IN ('Finalizado', 'Entregue', 'Retirado', 'Cancelado')
           AND coalesce(p.mercado_pago_status, '') NOT IN ('rejected', 'cancelled', 'refunded', 'charged_back', 'valor_divergente')
    ),
    brutos AS (
        -- Itens comuns (e pizzas, que não têm estoque)
        SELECT coalesce(a.i->>'produto_id', a.i->'produto'->>'id') AS produto_txt,
               coalesce(a.i->>'variantId', a.i->>'variante_id') AS variante_txt,
               a.i->>'quantidade' AS qtd_txt,
               NULL::text AS mult_txt
          FROM abertos a
         WHERE jsonb_typeof(a.i->'combo') IS DISTINCT FROM 'object'
        UNION ALL
        -- Combo: cada produto de dentro x quantidade de combos
        SELECT c->>'produto_id', NULL, c->>'quantidade', a.i->>'quantidade'
          FROM abertos a
         CROSS JOIN LATERAL jsonb_array_elements(
                 CASE WHEN jsonb_typeof(a.i->'combo'->'estoque') = 'array' THEN a.i->'combo'->'estoque' ELSE '[]'::jsonb END
               ) AS c
         WHERE jsonb_typeof(a.i->'combo') = 'object'
    ),
    -- Conversões dentro de CASE: o filtro do WHERE não garante a ordem de avaliação
    itens AS (
        SELECT CASE WHEN b.produto_txt ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    THEN b.produto_txt::uuid END AS pid,
               CASE WHEN b.variante_txt ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    THEN b.variante_txt::uuid END AS vid,
               CASE WHEN b.qtd_txt ~ '^[0-9]+(\.[0-9]+)?$' THEN b.qtd_txt::numeric END
                 * CASE WHEN b.mult_txt IS NULL THEN 1
                        WHEN b.mult_txt ~ '^[0-9]+(\.[0-9]+)?$' THEN b.mult_txt::numeric END AS qtd
          FROM brutos b
    )
    SELECT it.pid, it.vid, sum(it.qtd)
      FROM itens it
     WHERE it.pid IS NOT NULL
       AND it.qtd > 0
       AND (p_produto_ids IS NULL OR it.pid = ANY (p_produto_ids))
     GROUP BY it.pid, it.vid;
$$;
REVOKE ALL ON FUNCTION public.catalogo_estoque_reservado(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalogo_estoque_reservado(uuid, uuid[]) TO service_role;

-- ------------------------------------------------------------ 2) acompanhamento depois do arquivamento
ALTER TABLE public.historico_geral ADD COLUMN IF NOT EXISTS pedido_uuid UUID;
ALTER TABLE public.historico_geral ADD COLUMN IF NOT EXISTS mercado_pago_status VARCHAR(50);
ALTER TABLE public.historico_geral ADD COLUMN IF NOT EXISTS tipo_venda VARCHAR(20);
CREATE INDEX IF NOT EXISTS historico_geral_pedido_uuid_idx ON public.historico_geral (pedido_uuid) WHERE pedido_uuid IS NOT NULL;

-- Arquivamento (mesma regra de 20261204140000) agora copia também o id do
-- pedido, a situação do pagamento e o tipo de venda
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
            estabelecimento_id, pedido_uuid, mercado_pago_status, tipo_venda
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
            a.estabelecimento_id, a.id, a.mercado_pago_status, a.tipo_venda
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
