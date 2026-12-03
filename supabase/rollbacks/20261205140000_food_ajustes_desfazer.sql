-- Desfaz 20261205140000_food_ajustes.sql (voltar a função catalogo-pedidos antes).
-- As colunas novas do histórico ficam (só leitura, sem efeito); apagar só se quiser.
BEGIN;
-- O arquivamento novo continua válido (as colunas do histórico ficam), não precisa voltar.
-- Reserva volta a ignorar os produtos de dentro dos combos
CREATE OR REPLACE FUNCTION public.catalogo_estoque_reservado(p_estabelecimento_id uuid, p_produto_ids uuid[] DEFAULT NULL)
RETURNS TABLE (produto_id uuid, variante_id uuid, quantidade numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH brutos AS (
        SELECT coalesce(i->>'produto_id', i->'produto'->>'id') AS produto_txt,
               coalesce(i->>'variantId', i->>'variante_id') AS variante_txt,
               i->>'quantidade' AS qtd_txt
          FROM public.pedidos p
         CROSS JOIN LATERAL jsonb_array_elements(
                 CASE WHEN jsonb_typeof(p.itens) = 'array' THEN p.itens ELSE '[]'::jsonb END
               ) AS i
         WHERE p.estabelecimento_id = p_estabelecimento_id
           AND NOT coalesce(p.cancelado, false)
           AND p.status NOT IN ('Finalizado', 'Entregue', 'Retirado', 'Cancelado')
           AND coalesce(p.mercado_pago_status, '') NOT IN ('rejected', 'cancelled', 'refunded', 'charged_back', 'valor_divergente')
    ),
    itens AS (
        SELECT CASE WHEN b.produto_txt ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    THEN b.produto_txt::uuid END AS pid,
               CASE WHEN b.variante_txt ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    THEN b.variante_txt::uuid END AS vid,
               CASE WHEN b.qtd_txt ~ '^[0-9]+(\.[0-9]+)?$' THEN b.qtd_txt::numeric END AS qtd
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
COMMIT;
